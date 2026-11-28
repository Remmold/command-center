/** A GitLab project listed in Settings for the kanban snapshot, tied to one workspace. */
export interface KanbanProject {
  /** The project's web URL, e.g. https://git.toxicrainstudios.com/junior/kanban-board. */
  url: string
  workspaceId: string
}

/** How one kanban project's snapshot stands, read from its file. */
export interface KanbanProjectStatus {
  url: string
  workspaceId: string
  /** The workspace's label; null when the workspace was removed. */
  workspaceLabel: string | null
  /** The snapshot file, whether or not it exists yet. */
  file: string
  /** ISO time of the last good fetch; null before the first. */
  fetchedAt: string | null
  /** Cards in the file; null before the first good fetch. */
  cards: number | null
  /** ISO time of the last refresh, good or failed; null before the first. */
  lastRefreshAt: string | null
  /** Why the last refresh failed; null when it was good or none ran. */
  lastError: string | null
}

export interface KanbanState {
  projects: KanbanProjectStatus[]
  /** A refresh is running; a Refresh press now waits for it. */
  refreshing: boolean
}

export type KanbanAddResult = { ok: true; state: KanbanState } | { ok: false; error: string }

/** The host and project path a kanban project's URL names; null when the URL names no project. */
export function parseKanbanUrl(url: string): { host: string; path: string } | null {
  let parsed: URL
  try {
    parsed = new URL(url.trim())
  } catch {
    return null
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null
  if (!/^[a-z0-9.-]+(:\d+)?$/i.test(parsed.host) || parsed.username || parsed.password) return null
  const path = parsed.pathname.split('/-/')[0].replace(/\.git$/, '').replace(/^\/+|\/+$/g, '')
  const parts = path.split('/')
  if (parts.length < 2 || parts.some((p) => !/^[A-Za-z0-9_.-]+$/.test(p) || p.startsWith('.') || p.startsWith('-'))) return null
  return { host: parsed.host.toLowerCase(), path }
}

/** The snapshot file's name: host and project path with every non-alphanumeric character turned into `-`. */
export function kanbanFileName(host: string, path: string): string {
  return `${`${host}/${path}`.replace(/[^A-Za-z0-9]/g, '-')}.md`
}

/** What a refresh records when glab's token could write or its scopes can't be read. */
export function tokenRefusal(host: string): string {
  return `glab's token for ${host} can write or can't be checked; log glab in with a personal access token that has only the read_api scope.`
}
