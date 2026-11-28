import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { tokenRefusal, type KanbanProject } from '../../shared/kanban'
import { GLAB_MISSING, GLAB_TIMED_OUT, type GlabResult, type GlabRunner } from './glab'
import { createKanbanService } from './service'
import tokenReadApi from './fixtures/token-read-api.json'
import board from './fixtures/board.json'
import openCards from './fixtures/open-cards.json'
import closedCards from './fixtures/closed-cards.json'

const URL_ = 'https://git.toxicrainstudios.com/junior/kanban-board'
const HOST = 'git.toxicrainstudios.com'
const FILE = 'git-toxicrainstudios-com-junior-kanban-board.md'
const NOW = Date.parse('2026-11-28T12:00:00Z')

let folder: string
beforeEach(() => {
  folder = join(mkdtempSync(join(tmpdir(), 'cc-kanban-')), 'gitlab')
})
afterEach(() => {
  vi.useRealTimers()
  rmSync(join(folder, '..'), { recursive: true, force: true })
})

const herald = openCards.data.project.workItems.nodes[0]
type Card = Omit<typeof herald, 'closedAt' | 'widgets'> & { closedAt: string | null; widgets: unknown[] }

const card = (n: number, over: Partial<Card> = {}): Card => ({
  ...herald,
  title: `Card ${n}`,
  reference: `#${n}`,
  webUrl: `https://git.toxicrainstudios.com/junior/kanban-board/-/work_items/${n}`,
  updatedAt: new Date(NOW - n * 60_000).toISOString(),
  widgets: [{ labels: { nodes: [] } }, { description: `Card ${n} text` }],
  ...over
})

const page = (nodes: unknown[], endCursor: string | null = null) => ({
  data: { project: { workItems: { nodes, pageInfo: { hasNextPage: endCursor !== null, endCursor } } } }
})

interface Answers {
  token?: unknown
  board?: unknown
  /** Open card pages keyed by the `after` cursor ('' for the first page). */
  open?: Record<string, unknown>
  closed?: Record<string, unknown>
  /** Replaces every answer: a failed glab call. */
  fail?: GlabResult
}

const ok = (json: unknown): GlabResult => ({ ok: true, stdout: JSON.stringify(json) })

function fakeGlab(answers: Answers = {}) {
  const calls: string[][] = []
  const run: GlabRunner = async (args) => {
    calls.push([...args])
    if (answers.fail) return answers.fail
    if (args.includes('personal_access_tokens/self')) return ok(answers.token ?? tokenReadApi)
    const query = args.find((a) => a.startsWith('query='))?.slice(6) ?? ''
    const after = args.find((a) => a.startsWith('after='))?.slice(6) ?? ''
    if (query.includes('KanbanBoard')) return ok(answers.board ?? board)
    if (query.includes('KanbanOpenCards')) return ok((answers.open ?? { '': openCards })[after])
    if (query.includes('KanbanClosedCards')) return ok((answers.closed ?? { '': closedCards })[after])
    return { ok: false, failure: 'failed', error: 'unexpected call' }
  }
  return { run, calls }
}

function service(run: GlabRunner, projects: KanbanProject[] = [{ url: URL_, workspaceId: 'w1' }], now = () => NOW) {
  return createKanbanService({
    folder,
    projects: async () => projects,
    workspaceLabel: async (id) => (id === 'w1' ? 'darkfall64' : null),
    run,
    now
  })
}

const snapshot = (): string => readFileSync(join(folder, FILE), 'utf-8')

describe('a kanban refresh', () => {
  it('with a read_api token, writes the snapshot file with each card under its board column', async () => {
    const { run } = fakeGlab()
    const state = await service(run).refresh()
    const text = snapshot()
    expect(text.split('\n').slice(0, 4)).toEqual([
      `# Kanban snapshot: ${URL_}`,
      'Workspace: darkfall64',
      'Fetched: 2026-11-28T12:00:00.000Z',
      'Last refresh: ok at 2026-11-28T12:00:00.000Z'
    ])
    expect(text).toContain('## In Progress\n')
    expect(text).toContain('### #49 Boss: Void Herald\n')
    expect(text).toContain('- Labels: In Progress, Boss\n')
    expect(text).toContain('- Assignees: AndreasJ\n')
    expect(text).toContain('- Parent: #8 Void Miniexpansion\n')
    expect(text).toContain('- Merge requests: none\n')
    expect(text).toContain('- [x] Loot table\n- [ ] Phase transition effects')
    expect((text.match(/- \[x\]/g) ?? []).length).toBe(5)
    expect((text.match(/- \[ \]/g) ?? []).length).toBe(4)
    expect(state.projects).toEqual([
      {
        url: URL_,
        workspaceId: 'w1',
        workspaceLabel: 'darkfall64',
        file: join(folder, FILE),
        fetchedAt: '2026-11-28T12:00:00.000Z',
        cards: 1,
        lastRefreshAt: '2026-11-28T12:00:00.000Z',
        lastError: null
      }
    ])
    expect(state.refreshing).toBe(false)
  })

  it.each([
    ['the api scope', { token: { ...tokenReadApi, scopes: ['read_api', 'api'] } }],
    ['the write_repository scope', { token: { ...tokenReadApi, scopes: ['write_repository'] } }],
    ['no scopes at all', { token: { ...tokenReadApi, scopes: [] } }]
  ])('with %s, fetches nothing and records the refusal', async (_name, answers) => {
    const { run, calls } = fakeGlab(answers)
    const state = await service(run).refresh()
    expect(calls).toHaveLength(1)
    expect(state.projects[0].lastError).toBe(tokenRefusal(HOST))
    expect(snapshot()).toContain(`Last refresh: failed at 2026-11-28T12:00:00.000Z: ${tokenRefusal(HOST)}`)
    expect(state.projects[0].cards).toBeNull()
  })

  it('fetches nothing when GitLab refuses the token check, as for an OAuth login or no login', async () => {
    const { run, calls } = fakeGlab({ fail: { ok: false, failure: 'refused', error: 'glab: 404 Not Found (HTTP 404)' } })
    const state = await service(run).refresh()
    expect(calls).toHaveLength(1)
    expect(state.projects[0].lastError).toBe(tokenRefusal(HOST))
  })

  it('fetches nothing when the token check answers with something that is not a token', async () => {
    const { run, calls } = fakeGlab({ token: { message: '401 Unauthorized' } })
    expect((await service(run).refresh()).projects[0].lastError).toBe(tokenRefusal(HOST))
    expect(calls).toHaveLength(1)
  })

  it('checks a host once per refresh and fetches its projects one after another', async () => {
    const { run, calls } = fakeGlab()
    let running = 0
    let most = 0
    const counted: GlabRunner = async (args) => {
      running++
      most = Math.max(most, running)
      await new Promise((r) => setTimeout(r, 1))
      running--
      return run(args)
    }
    await service(counted, [
      { url: URL_, workspaceId: 'w1' },
      { url: 'https://git.toxicrainstudios.com/junior/other', workspaceId: 'w1' }
    ]).refresh()
    expect(calls.filter((c) => c.includes('personal_access_tokens/self'))).toHaveLength(1)
    expect(most).toBe(1)
    expect(readdirSync(folder).sort()).toEqual([FILE, 'git-toxicrainstudios-com-junior-other.md'])
  })

  it('makes no glab call at all when no project is listed', async () => {
    const { run, calls } = fakeGlab()
    const state = await service(run, []).refresh()
    expect(calls).toEqual([])
    expect(state.projects).toEqual([])
  })

  it('follows the page cursor until the last page', async () => {
    const { run, calls } = fakeGlab({
      open: { '': page([card(1), card(2)], 'c1'), c1: page([card(3)], 'c2'), c2: page([card(4)]) }
    })
    const state = await service(run).refresh()
    expect(state.projects[0].cards).toBe(4)
    expect(calls.filter((c) => c.some((a) => a.includes('KanbanOpenCards'))).map((c) => c.find((a) => a.startsWith('after=')) ?? 'first')).toEqual([
      'first',
      'after=c1',
      'after=c2'
    ])
  })

  it('keeps the 300 most recently updated cards and says how many were left out', async () => {
    const cards = Array.from({ length: 305 }, (_, i) => card(i + 1))
    const { run } = fakeGlab({ open: { '': page(cards) } })
    const state = await service(run).refresh()
    const text = snapshot()
    expect(state.projects[0].cards).toBe(300)
    expect(text).toContain('5 cards left out: only the 300 most recently updated are listed.')
    expect(text).toContain('### #300 Card 300\n')
    expect(text).not.toContain('### #301 Card 301\n')
    expect(text.indexOf('### #1 Card 1\n')).toBeLessThan(text.indexOf('### #2 Card 2\n'))
  })

  it('cuts a description at 4,000 characters with a note saying so', async () => {
    const long = card(1, { widgets: [{ description: `${'a'.repeat(4000)}TAIL` }] })
    const { run } = fakeGlab({ open: { '': page([long]) } })
    await service(run).refresh()
    const text = snapshot()
    expect(text).toContain(`${'a'.repeat(4000)}\n${'`'.repeat(4)}\n\n(Description cut at 4,000 characters.)`)
    expect(text).not.toContain('TAIL')
  })

  it('names the column from the first board list whose label the card carries, else Open or Closed', async () => {
    const both = card(1, { widgets: [{ labels: { nodes: [{ title: 'Review' }, { title: 'To Do' }] } }] })
    const none = card(2)
    const closed = card(3, { state: 'CLOSED', closedAt: new Date(NOW - 86_400_000).toISOString() })
    const { run } = fakeGlab({ open: { '': page([both, none]) }, closed: { '': page([closed]) } })
    await service(run).refresh()
    const text = snapshot()
    const headings = text.split('\n').filter((l) => /^##? |^### /.test(l) && !l.startsWith('# '))
    expect(headings).toEqual(['## To Do', '### #1 Card 1', '## Open', '### #2 Card 2', '## Closed', '### #3 Card 3'])
  })

  it('asks only for cards closed in the last 30 days, and leaves out an older one GitLab sends anyway', async () => {
    const recent = card(1, { state: 'CLOSED', closedAt: new Date(NOW - 29 * 86_400_000).toISOString() })
    const old = card(2, { state: 'CLOSED', closedAt: new Date(NOW - 31 * 86_400_000).toISOString() })
    const { run, calls } = fakeGlab({ open: { '': page([]) }, closed: { '': page([recent, old]) } })
    const state = await service(run).refresh()
    const closedCall = calls.find((c) => c.some((a) => a.includes('KanbanClosedCards')))
    expect(closedCall).toContain('closedAfter=2026-10-29T12:00:00.000Z')
    expect(state.projects[0].cards).toBe(1)
    expect(snapshot()).not.toContain('Card 2')
  })

  it('on a failure, keeps the cards and rewrites only the Last refresh line', async () => {
    let now = NOW
    const good = fakeGlab()
    await service(good.run, undefined, () => now).refresh()
    const before = snapshot()
    now = NOW + 15 * 60_000
    const fail: GlabResult = { ok: false, failure: 'failed', error: 'dial tcp: lookup git.toxicrainstudios.com: no such host' }
    const state = await service(fakeGlab({ fail }).run, undefined, () => now).refresh()
    const after = snapshot()
    const changed = after.split('\n').filter((l, i) => l !== before.split('\n')[i])
    const reason = 'glab failed: dial tcp: lookup git.toxicrainstudios.com: no such host'
    expect(changed).toEqual([`Last refresh: failed at 2026-11-28T12:15:00.000Z: ${reason}`])
    expect(state.projects[0]).toMatchObject({ fetchedAt: '2026-11-28T12:00:00.000Z', cards: 1, lastError: reason })
  })

  it.each<[string, GlabResult, string]>([
    ['glab can’t be started', { ok: false, failure: 'missing', error: 'spawn glab ENOENT' }, GLAB_MISSING],
    ['the token check times out', { ok: false, failure: 'timeout', error: '' }, GLAB_TIMED_OUT],
    ['glab exits with an error', { ok: false, failure: 'failed', error: 'error connecting to git.toxicrainstudios.com' }, 'glab failed: error connecting to git.toxicrainstudios.com'],
    ['the token check answers with something that is not JSON', { ok: true, stdout: '<html>proxy login</html>' }, 'glab failed: its answer is not JSON'],
    ['GitLab refuses the token check', { ok: false, failure: 'refused', error: 'glab: 401 Unauthorized (HTTP 401)' }, tokenRefusal(HOST)]
  ])('when %s, records what happened, fetches nothing and keeps the cards', async (_name, fail, reason) => {
    let now = NOW
    await service(fakeGlab().run, undefined, () => now).refresh()
    now = NOW + 60_000
    const { run, calls } = fakeGlab({ fail })
    const state = await service(run, undefined, () => now).refresh()
    expect(calls).toHaveLength(1)
    expect(state.projects[0]).toMatchObject({ cards: 1, fetchedAt: '2026-11-28T12:00:00.000Z', lastError: reason })
    expect(snapshot()).toContain(`Last refresh: failed at 2026-11-28T12:01:00.000Z: ${reason}`)
    expect(snapshot()).toContain('### #49 Boss: Void Herald')
  })

  it('on a failed card query after a good token check, records glab’s reason and keeps the cards', async () => {
    let now = NOW
    await service(fakeGlab().run, undefined, () => now).refresh()
    now = NOW + 60_000
    const { run } = fakeGlab()
    const failing: GlabRunner = async (args) => (args.includes('graphql') ? { ok: false, failure: 'timeout', error: '' } : run(args))
    const state = await service(failing, undefined, () => now).refresh()
    expect(state.projects[0]).toMatchObject({ cards: 1, lastError: GLAB_TIMED_OUT })
    expect(snapshot()).toContain('### #49 Boss: Void Herald')
  })

  it('names a card query whose answer is not JSON as a glab failure', async () => {
    const { run } = fakeGlab()
    const garbled: GlabRunner = async (args) => (args.includes('graphql') ? { ok: true, stdout: 'garbled' } : run(args))
    expect((await service(garbled).refresh()).projects[0].lastError).toBe('glab failed: its answer is not JSON')
  })

  it('records a GraphQL error and a missing project as failures', async () => {
    const errors = await service(fakeGlab({ board: { errors: [{ message: "Field 'workItems' doesn't exist" }] } }).run).refresh()
    expect(errors.projects[0].lastError).toBe("GitLab answered: Field 'workItems' doesn't exist")
    const missing = await service(fakeGlab({ board: { data: { project: null } } }).run).refresh()
    expect(missing.projects[0].lastError).toBe('GitLab has no project junior/kanban-board that this login can see')
  })

  it('stops a glab call that takes 60 seconds and records the timeout', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    let called = false
    const hanging: GlabRunner = () => {
      called = true
      return new Promise(() => {})
    }
    const refresh = service(hanging).refresh()
    while (!called) await new Promise((r) => setImmediate(r))
    await vi.advanceTimersByTimeAsync(59_999)
    let settled = false
    void refresh.then(() => (settled = true))
    await Promise.resolve()
    expect(settled).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    vi.useRealTimers()
    const state = await refresh
    expect(state.projects[0].lastError).toBe(GLAB_TIMED_OUT)
  })

  it('runs one refresh at a time: a second call during a run waits for it and starts none', async () => {
    const { run, calls } = fakeGlab()
    let release: () => void = () => {}
    const gate = new Promise<void>((r) => (release = r))
    const slow: GlabRunner = async (args) => {
      await gate
      return run(args)
    }
    const s = service(slow)
    const first = s.refresh()
    const second = s.refresh()
    expect((await s.state()).refreshing).toBe(true)
    release()
    const [a, b] = await Promise.all([first, second])
    expect(b).toEqual(a)
    expect(calls.filter((c) => c.includes('personal_access_tokens/self'))).toHaveLength(1)
    expect((await s.state()).refreshing).toBe(false)
  })

  it('deletes the file of a project removed from Settings', async () => {
    const projects: KanbanProject[] = [{ url: URL_, workspaceId: 'w1' }]
    const s = service(fakeGlab().run, projects)
    await s.refresh()
    expect(existsSync(join(folder, FILE))).toBe(true)
    projects.length = 0
    await s.forget(URL_)
    expect(existsSync(join(folder, FILE))).toBe(false)
  })

  it('keeps no file of a project removed just after its last listed check, before its snapshot is written', async () => {
    const projects: KanbanProject[] = [{ url: URL_, workspaceId: 'w1' }]
    let asked = 0
    const s = createKanbanService({
      folder,
      projects: async () => {
        const now = [...projects]
        if (++asked === 3) projects.length = 0
        return now
      },
      workspaceLabel: async () => 'darkfall64',
      run: fakeGlab().run,
      now: () => NOW
    })
    const state = await s.refresh()
    expect(state.projects).toEqual([])
    expect(readdirSync(folder)).toEqual([])
  })

  it('goes on to the next project when one project’s file cannot be written', async () => {
    const other = 'https://git.toxicrainstudios.com/junior/other'
    mkdirSync(join(folder, `${FILE}.tmp`), { recursive: true })
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const state = await service(fakeGlab().run, [
      { url: URL_, workspaceId: 'w1' },
      { url: other, workspaceId: 'w1' }
    ]).refresh()
    errors.mockRestore()
    expect(state.projects.find((p) => p.url === other)).toMatchObject({ cards: 1, lastError: null })
    expect(existsSync(join(folder, 'git-toxicrainstudios-com-junior-other.md'))).toBe(true)
  })

  it('at a refresh, deletes a snapshot file no listed project owns', async () => {
    const s = service(fakeGlab().run)
    await s.refresh()
    writeFileSync(join(folder, 'git-example-com-gone-project.md'), 'old')
    await s.refresh()
    expect(readdirSync(folder)).toEqual([FILE])
  })

  it('shows a project whose workspace was removed with no label, and writes "workspace removed"', async () => {
    const state = await service(fakeGlab().run, [{ url: URL_, workspaceId: 'gone' }]).refresh()
    expect(state.projects[0].workspaceLabel).toBeNull()
    expect(snapshot()).toContain('Workspace: workspace removed\n')
  })

  it('reads the status back from the files, as after a restart', async () => {
    await service(fakeGlab().run).refresh()
    const state = await service(fakeGlab().run).state()
    expect(state.projects[0]).toMatchObject({ fetchedAt: '2026-11-28T12:00:00.000Z', cards: 1, lastError: null })
  })

  it('refreshes at start and every 15 minutes, and no more after stop', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
    const { run, calls } = fakeGlab()
    const s = service(run)
    const checks = () => calls.filter((c) => c.includes('personal_access_tokens/self')).length
    s.start()
    await vi.waitFor(() => expect(checks()).toBe(1))
    // The start's refresh must end first: a tick during a run joins that run instead of starting one.
    await s.refresh()
    await vi.advanceTimersByTimeAsync(15 * 60_000)
    await vi.waitFor(() => expect(checks()).toBe(2))
    s.stop()
    await vi.advanceTimersByTimeAsync(60 * 60_000)
    expect(checks()).toBe(2)
  })
})
