import { execFile } from 'node:child_process'
import type { RecentCommit } from '../../shared/workBoard'

const SEP = '\x1f'
const FORMAT = ['%H', '%ct', '%s'].join('%x1f')
const LIMIT = 50
const TIMEOUT_MS = 10_000

export interface LoggedCommit {
  sha: string
  at: number
  subject: string
}

/** `git log --format=%H%x1f%ct%x1f%s` output read back; a line that does not fit is skipped. */
export function parseGitLog(text: string): LoggedCommit[] {
  return text.split(/\r?\n/).flatMap((line) => {
    const [sha, seconds, ...rest] = line.split(SEP)
    const at = Number(seconds) * 1000
    if (!/^[0-9a-f]{7,64}$/i.test(sha ?? '') || !Number.isFinite(at) || at <= 0 || rest.length === 0) return []
    return [{ sha, at, subject: rest.join(SEP).trim() }]
  })
}

export type GitLog = (cwd: string) => Promise<string>

/** The last 6 hours' commits on the folder's checked-out branch. */
export const gitLog: GitLog = (cwd) =>
  new Promise((resolve, reject) => {
    execFile('git', ['log', '--since=6.hours', `--format=${FORMAT}`, '-n', String(LIMIT)], { cwd, windowsHide: true, timeout: TIMEOUT_MS }, (err, stdout) =>
      err ? reject(err) : resolve(stdout)
    )
  })

/** Recent commits of each workspace; a folder that is gone or not a git repo gives none. */
export async function recentCommits(workspaces: readonly { id: string; path: string }[], log: GitLog = gitLog): Promise<RecentCommit[]> {
  const each = await Promise.all(
    workspaces.map(async (w) => {
      try {
        return parseGitLog(await log(w.path)).map((c) => ({ workspaceId: w.id, ...c }))
      } catch {
        return []
      }
    })
  )
  return each.flat()
}
