import { promises as fs } from 'node:fs'
import { join } from 'node:path'
import { kanbanFileName, parseKanbanUrl, tokenRefusal, type KanbanProject, type KanbanProjectStatus, type KanbanState } from '../../shared/kanban'
import { GLAB_MISSING, GLAB_TIMED_OUT, GLAB_TIMEOUT_MS, glabFailed, graphqlArgs, tokenCheckArgs, type GlabResult, type GlabRunner } from './glab'
import { BOARD_QUERY, CLOSED_CARDS_QUERY, OPEN_CARDS_QUERY } from './queries'
import { cardsFrom, columnsFrom, renderSnapshot, type KanbanCard } from './snapshot'

export const REFRESH_EVERY_MS = 15 * 60_000
const CLOSED_WINDOW_MS = 30 * 86_400_000
/** Guards against a cursor that never ends: 50 pages of 100 cards. */
const MAX_PAGES = 50
const HEADER_BYTES = 4096
const READ_SCOPES = new Set(['read_api', 'read_user', 'read_repository', 'read_registry'])

export interface KanbanServiceDeps {
  /** The `gitlab` folder inside the feature digest's folder. */
  folder: string
  projects: () => Promise<KanbanProject[]>
  /** The workspace's label; null when the workspace was removed. */
  workspaceLabel: (workspaceId: string) => Promise<string | null>
  run: GlabRunner
  now: () => number
  /** After a refresh starts or ends, and after a project's file is deleted. */
  onChanged?: (state: KanbanState) => void
}

class RefreshFailure extends Error {}

const NOT_JSON = glabFailed('its answer is not JSON')

/** What a failed glab call records. GitLab refusing the token check (no login, an OAuth token) reads as the scope refusal. */
function failureReason(result: Extract<GlabResult, { ok: false }>, host: string, tokenCheck: boolean): string {
  if (result.failure === 'missing') return GLAB_MISSING
  if (result.failure === 'timeout') return GLAB_TIMED_OUT
  if (result.failure === 'refused' && tokenCheck) return tokenRefusal(host)
  return glabFailed(result.error || 'no error output')
}

const iso = (ms: number): string => new Date(ms).toISOString()
const flat = (text: string): string => text.replace(/\s+/g, ' ').trim()

/** The facts a snapshot file's header holds. */
function readHeader(text: string): Pick<KanbanProjectStatus, 'fetchedAt' | 'cards' | 'lastRefreshAt' | 'lastError'> {
  const header = text.slice(0, text.indexOf('\n\n') === -1 ? undefined : text.indexOf('\n\n')).split('\n')
  const value = (key: string): string | undefined => header.find((l) => l.startsWith(`${key}: `))?.slice(key.length + 2)
  const fetched = value('Fetched')
  const cards = value('Cards')
  const refresh = value('Last refresh')?.match(/^(?:ok at (\S+)|failed at (\S+?): (.*))$/)
  return {
    fetchedAt: fetched && fetched !== 'never' ? fetched : null,
    cards: cards ? Number.parseInt(cards, 10) : null,
    lastRefreshAt: refresh ? (refresh[1] ?? refresh[2]) : null,
    lastError: refresh?.[3] ?? null
  }
}

async function writeAtomic(file: string, text: string): Promise<void> {
  await fs.writeFile(`${file}.tmp`, text, 'utf-8')
  await fs.rename(`${file}.tmp`, file)
}

/** The start of a snapshot file, enough for its header: the status is read on every digest write, and a file can hold 1 MB of cards. */
async function readHead(file: string): Promise<string | null> {
  let handle: fs.FileHandle | undefined
  try {
    handle = await fs.open(file, 'r')
    const buffer = Buffer.alloc(HEADER_BYTES)
    const { bytesRead } = await handle.read(buffer, 0, HEADER_BYTES, 0)
    return buffer.subarray(0, bytesRead).toString('utf-8')
  } catch {
    return null
  } finally {
    await handle?.close()
  }
}

async function readText(file: string): Promise<string | null> {
  try {
    return await fs.readFile(file, 'utf-8')
  } catch {
    return null
  }
}

/** Keeps the kanban snapshot: one file per kanban project, fetched through glab, read-only (ADR 0012). */
export function createKanbanService(deps: KanbanServiceDeps) {
  let current: Promise<KanbanState> | null = null
  let timer: NodeJS.Timeout | null = null
  let stopped = false
  let abort = new AbortController()

  const fileOf = (url: string): string => {
    const parsed = parseKanbanUrl(url)
    return join(deps.folder, parsed ? kanbanFileName(parsed.host, parsed.path) : kanbanFileName('invalid', url))
  }

  const state = async (): Promise<KanbanState> => {
    const projects = await deps.projects()
    const statuses = await Promise.all(
      projects.map(async (p): Promise<KanbanProjectStatus> => {
        const file = fileOf(p.url)
        const text = await readHead(file)
        const header = text === null ? { fetchedAt: null, cards: null, lastRefreshAt: null, lastError: null } : readHeader(text)
        return { url: p.url, workspaceId: p.workspaceId, workspaceLabel: await deps.workspaceLabel(p.workspaceId), file, ...header }
      })
    )
    return { projects: statuses, refreshing: current !== null }
  }

  const changed = async (): Promise<void> => {
    if (deps.onChanged) deps.onChanged(await state())
  }

  /** One glab call, stopped after 60 seconds whatever the runner does. */
  const call = (args: string[]): Promise<GlabResult> => {
    let timeout: NodeJS.Timeout | undefined
    const late = new Promise<GlabResult>((done) => {
      timeout = setTimeout(() => done({ ok: false, failure: 'timeout', error: '' }), GLAB_TIMEOUT_MS)
    })
    return Promise.race([deps.run(args, abort.signal), late]).finally(() => clearTimeout(timeout))
  }

  /** Null when the token can only read; else why nothing may be fetched from this host. */
  const tokenProblem = async (host: string): Promise<string | null> => {
    const result = await call(tokenCheckArgs(host))
    if (!result.ok) return failureReason(result, host, true)
    let scopes: unknown
    try {
      scopes = (JSON.parse(result.stdout) as { scopes?: unknown } | null)?.scopes
    } catch {
      return NOT_JSON
    }
    const readOnly = Array.isArray(scopes) && scopes.length > 0 && scopes.every((s) => typeof s === 'string' && READ_SCOPES.has(s))
    return readOnly ? null : tokenRefusal(host)
  }

  const graphql = async (host: string, path: string, query: string, variables: Record<string, string>): Promise<unknown> => {
    const result = await call(graphqlArgs(host, query, variables))
    if (!result.ok) throw new RefreshFailure(failureReason(result, host, false))
    let json: { data?: { project?: unknown }; errors?: { message?: unknown }[] }
    try {
      json = JSON.parse(result.stdout) as typeof json
    } catch {
      throw new RefreshFailure(NOT_JSON)
    }
    const error = json.errors?.find((e) => typeof e?.message === 'string')?.message
    if (error) throw new RefreshFailure(`GitLab answered: ${flat(String(error))}`)
    if (!json.data?.project) throw new RefreshFailure(`GitLab has no project ${path} that this login can see`)
    return json.data.project
  }

  const cardPages = async (host: string, path: string, query: string, extra: Record<string, string>): Promise<KanbanCard[]> => {
    const cards: KanbanCard[] = []
    let after: string | null = null
    for (let i = 0; i < MAX_PAGES; i++) {
      const project = (await graphql(host, path, query, { fullPath: path, ...extra, ...(after ? { after } : {}) })) as {
        workItems?: { nodes?: unknown[]; pageInfo?: { hasNextPage?: unknown; endCursor?: unknown } }
      }
      cards.push(...cardsFrom(project.workItems?.nodes ?? []))
      const info = project.workItems?.pageInfo
      if (info?.hasNextPage !== true || typeof info.endCursor !== 'string' || info.endCursor === '') break
      after = info.endCursor
    }
    return cards
  }

  const fetchProject = async (host: string, path: string, now: number): Promise<{ cards: KanbanCard[]; columns: string[] }> => {
    const columns = columnsFrom(await graphql(host, path, BOARD_QUERY, { fullPath: path }))
    const since = now - CLOSED_WINDOW_MS
    const open = await cardPages(host, path, OPEN_CARDS_QUERY, {})
    const closed = (await cardPages(host, path, CLOSED_CARDS_QUERY, { closedAfter: iso(since) })).filter(
      (c) => c.closedAt === null || Date.parse(c.closedAt) >= since
    )
    return { cards: [...open, ...closed], columns }
  }

  const recordFailure = async (file: string, project: KanbanProject, label: string | null, at: number, reason: string): Promise<void> => {
    const line = `Last refresh: failed at ${iso(at)}: ${flat(reason)}`
    const text = await readText(file)
    if (text !== null && /^Last refresh: .*$/m.test(text)) await writeAtomic(file, text.replace(/^Last refresh: .*$/m, () => line))
    else await writeAtomic(file, renderSnapshot({ url: project.url, workspaceLabel: label, fetchedAt: null, lastRefresh: line, cards: null, columns: [] }))
  }

  const sweep = async (keep: readonly string[]): Promise<void> => {
    const names = new Set(keep.map((f) => f.slice(deps.folder.length + 1).toLowerCase()))
    for (const name of await fs.readdir(deps.folder).catch(() => [] as string[])) {
      if (!names.has(name.toLowerCase())) await fs.rm(join(deps.folder, name), { force: true }).catch(() => undefined)
    }
  }

  /** A project removed during the run keeps no file. */
  const listed = async (url: string): Promise<boolean> => (await deps.projects()).some((p) => p.url === url)

  /** One project's refresh; returns early once the refresh is stopped or the project is no longer listed. */
  const refreshOne = async (project: KanbanProject, file: string, problems: Map<string, string | null>): Promise<void> => {
    const label = await deps.workspaceLabel(project.workspaceId)
    const parsed = parseKanbanUrl(project.url)
    if (!parsed) return recordFailure(file, project, label, deps.now(), 'the URL names no GitLab project')
    if (!problems.has(parsed.host)) problems.set(parsed.host, await tokenProblem(parsed.host))
    if (stopped || !(await listed(project.url))) return
    const problem = problems.get(parsed.host)
    if (problem) return recordFailure(file, project, label, deps.now(), problem)
    const now = deps.now()
    let fetched: { cards: KanbanCard[]; columns: string[] }
    try {
      fetched = await fetchProject(parsed.host, parsed.path, now)
    } catch (err) {
      if (stopped || !(await listed(project.url))) return
      return recordFailure(file, project, label, deps.now(), err instanceof Error ? err.message : String(err))
    }
    if (stopped || !(await listed(project.url))) return
    await writeAtomic(file, renderSnapshot({ url: project.url, workspaceLabel: label, fetchedAt: iso(now), lastRefresh: `Last refresh: ok at ${iso(now)}`, ...fetched }))
  }

  const run = async (): Promise<KanbanState> => {
    const projects = await deps.projects()
    if (projects.length === 0) {
      await sweep([])
      return state()
    }
    await fs.mkdir(deps.folder, { recursive: true })
    await sweep(projects.map((p) => fileOf(p.url)))
    const problems = new Map<string, string | null>()
    for (const project of projects) {
      if (stopped) break
      const file = fileOf(project.url)
      try {
        await refreshOne(project, file, problems)
      } catch (err) {
        console.error('[kanban] could not write the snapshot of', project.url, err)
        if (!stopped && (await listed(project.url))) {
          const reason = `the snapshot file could not be written: ${err instanceof Error ? err.message : String(err)}`
          await recordFailure(file, project, await deps.workspaceLabel(project.workspaceId), deps.now(), reason).catch(() => undefined)
        }
      }
    }
    // A Remove between a project's last listed check and its write would leave its file behind.
    await sweep((await deps.projects()).map((p) => fileOf(p.url)))
    return state()
  }

  /** Refreshes every kanban project one after another; a call during a run waits for that run and starts none. */
  const refresh = (): Promise<KanbanState> => {
    if (current) return current
    const running = run()
      .catch(async (err) => {
        console.error('[kanban] refresh failed', err)
        return state()
      })
      .finally(() => {
        current = null
        if (!stopped) void changed()
      })
    current = running.then(async (s) => ({ ...s, refreshing: false }))
    void changed()
    return current
  }

  return {
    refresh,
    state,
    /** Deletes the snapshot file of a project no longer listed. */
    forget: async (url: string): Promise<void> => {
      await fs.rm(fileOf(url), { force: true })
      await changed()
    },
    /** One refresh now, then one every 15 minutes until `stop`. */
    start: (): void => {
      if (stopped || timer) return
      void refresh()
      timer = setInterval(() => void refresh(), REFRESH_EVERY_MS)
    },
    /** Clears the timer and stops a running glab call; nothing is written after this. */
    stop: (): void => {
      stopped = true
      if (timer) clearInterval(timer)
      timer = null
      abort.abort()
      abort = new AbortController()
    }
  }
}

export type KanbanService = ReturnType<typeof createKanbanService>
