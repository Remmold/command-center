import { promises as fs } from 'node:fs'
import { dirname } from 'node:path'
import { kanbanFileName, parseKanbanUrl, type KanbanProject } from '../../shared/kanban'

const isProject = (v: unknown): v is KanbanProject => {
  const p = v as Record<string, unknown> | null
  return !!p && typeof p.url === 'string' && typeof p.workspaceId === 'string'
}

const sameFile = (a: string, b: string): boolean => {
  const pa = parseKanbanUrl(a)
  const pb = parseKanbanUrl(b)
  return !!pa && !!pb && kanbanFileName(pa.host, pa.path).toLowerCase() === kanbanFileName(pb.host, pb.path).toLowerCase()
}

/** The kanban projects listed in Settings, kept main-side in a JSON file in the app's data folder; the list starts empty. */
export function createKanbanSettings(file: string, isWorkspace: (workspaceId: string) => Promise<boolean> = async () => true) {
  let cached: KanbanProject[] | null = null
  let queue: Promise<unknown> = Promise.resolve()

  const list = async (): Promise<KanbanProject[]> => {
    if (cached) return [...cached]
    try {
      const projects = (JSON.parse(await fs.readFile(file, 'utf-8')) as { projects?: unknown } | null)?.projects
      cached = Array.isArray(projects) ? projects.filter(isProject).map((p) => ({ url: p.url, workspaceId: p.workspaceId })) : []
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT' && !(err instanceof SyntaxError)) throw err
      cached = []
    }
    return [...cached]
  }

  const save = async (projects: KanbanProject[]): Promise<void> => {
    await fs.mkdir(dirname(file), { recursive: true })
    await fs.writeFile(`${file}.tmp`, JSON.stringify({ projects }, null, 2), 'utf-8')
    await fs.rename(`${file}.tmp`, file)
    cached = projects
  }

  /** Changes run one after another, so two quick edits cannot drop each other. */
  const serial = <T>(change: () => Promise<T>): Promise<T> => {
    const next = queue.then(change)
    queue = next.catch(() => undefined)
    return next
  }

  return {
    list,
    /** Adds a project by its web URL, stored as `https://<host>/<path>` alone; refuses a workspace not listed, a URL that names no project, or one already listed. */
    add: (url: string, workspaceId: string): Promise<{ ok: true; project: KanbanProject } | { ok: false; error: string }> =>
      serial(async () => {
        if (!(await isWorkspace(workspaceId))) return { ok: false, error: 'Choose a workspace for the project.' }
        const named = parseKanbanUrl(url)
        if (!named) return { ok: false, error: 'Give the project’s web address, such as https://gitlab.example.com/group/project.' }
        const clean = `https://${named.host}/${named.path}`
        const projects = await list()
        if (projects.some((p) => sameFile(p.url, clean))) return { ok: false, error: 'That project is already listed.' }
        const project = { url: clean, workspaceId }
        await save([...projects, project])
        return { ok: true, project }
      }),
    /** Removes the project with this URL; true when one was listed. */
    remove: (url: string): Promise<boolean> =>
      serial(async () => {
        const projects = await list()
        const kept = projects.filter((p) => p.url !== url)
        if (kept.length === projects.length) return false
        await save(kept)
        return true
      })
  }
}

export type KanbanSettings = ReturnType<typeof createKanbanSettings>
