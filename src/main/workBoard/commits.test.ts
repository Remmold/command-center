import { describe, expect, it } from 'vitest'
import { parseGitLog, recentCommits } from './commits'

const line = (sha: string, seconds: number, subject: string): string => [sha, String(seconds), subject].join('\x1f')

describe('parseGitLog', () => {
  it('reads sha, time in ms and subject per line, CRLF or LF', () => {
    const text = `${line('a1b2c3d4e5', 1_800_000_000, 'Fix the card date')}\r\n${line('ffffffff00', 1_799_999_000, 'Merge: a | b')}\n`
    expect(parseGitLog(text)).toEqual([
      { sha: 'a1b2c3d4e5', at: 1_800_000_000_000, subject: 'Fix the card date' },
      { sha: 'ffffffff00', at: 1_799_999_000_000, subject: 'Merge: a | b' }
    ])
  })

  it('skips empty and malformed lines', () => {
    expect(parseGitLog(['', 'fatal: not a git repository', line('nothex!', 1, 's'), line('abcdef1', Number.NaN, 's'), 'abcdef1\x1f5'].join('\n'))).toEqual([])
  })
})

describe('recentCommits', () => {
  it('tags each commit with its workspace and skips folders whose git log fails', async () => {
    const log = async (cwd: string): Promise<string> => {
      if (cwd === 'C:/not-git') throw new Error('not a git repository')
      return line('abcdef12', 100, `in ${cwd}`)
    }
    const commits = await recentCommits(
      [
        { id: 'a', path: 'C:/a' },
        { id: 'x', path: 'C:/not-git' }
      ],
      log
    )
    expect(commits).toEqual([{ workspaceId: 'a', sha: 'abcdef12', at: 100_000, subject: 'in C:/a' }])
  })
})
