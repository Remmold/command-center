import { promises as fs } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { countMemoryFiles, exposedMemory, exposedMemoryPaths, type ExposedMemoryFacts } from './exposedMemory'

const PERSONAL = 'C:\\Users\\a\\.claude'
const WORK = 'C:\\Users\\a\\.claude-work'
const configDirs: Record<string, string> = { default: PERSONAL, work: WORK }
const configDir = async (profileId: string): Promise<string> => configDirs[profileId] ?? PERSONAL

const FACTS: ExposedMemoryFacts = {
  workspaces: [
    { id: 'df', path: 'C:\\darkfall64', profileId: 'default' },
    { id: 'co', path: 'C:\\projects\\work\\continuum', profileId: 'work' },
    { id: 'wt', path: 'C:\\projects\\work\\continuum-worktrees\\login', profileId: 'work' }
  ],
  features: [{ worktreePath: 'C:\\projects\\work\\continuum-worktrees\\login', workspaceId: 'wt', sourceWorkspaceId: 'co' }],
  mainChat: { path: 'C:\\Users\\a\\AppData\\Roaming\\command-center\\main-chat', profileId: 'default' }
}

const memoryOf = (account: string, sanitized: string): string => join(account, 'projects', sanitized, 'memory')

describe('the exposed memory set', () => {
  it('finds each workspace, feature worktree and the main chat folder under its own account, with its file count', async () => {
    const counts = new Map([
      [memoryOf(PERSONAL, 'C--darkfall64'), 408],
      [memoryOf(WORK, 'C--projects-work-continuum'), 205],
      [memoryOf(WORK, 'C--projects-work-continuum-worktrees-login'), 2],
      [memoryOf(PERSONAL, 'C--Users-a-AppData-Roaming-command-center-main-chat'), 0]
    ])
    const set = await exposedMemory(FACTS, { configDir, countFiles: async (p) => counts.get(p) ?? null })
    expect(set).toEqual([
      { path: memoryOf(PERSONAL, 'C--darkfall64'), files: 408 },
      { path: memoryOf(WORK, 'C--projects-work-continuum'), files: 205 },
      { path: memoryOf(WORK, 'C--projects-work-continuum-worktrees-login'), files: 2 },
      { path: memoryOf(PERSONAL, 'C--Users-a-AppData-Roaming-command-center-main-chat'), files: 0 }
    ])
  })

  it("resolves a feature worktree under the account of the workspace it was started in, not its own record's", async () => {
    const facts: ExposedMemoryFacts = {
      workspaces: [{ id: 'co', path: 'C:\\projects\\work\\continuum', profileId: 'work' }],
      features: [{ worktreePath: 'C:\\wt\\billing', workspaceId: 'gone', sourceWorkspaceId: 'co' }],
      mainChat: FACTS.mainChat
    }
    const set = await exposedMemory(facts, { configDir, countFiles: async () => 1 })
    expect(set.map((m) => m.path)).toContain(memoryOf(WORK, 'C--wt-billing'))
    expect(set.map((m) => m.path)).not.toContain(memoryOf(PERSONAL, 'C--wt-billing'))
  })

  it('leaves out a folder that does not exist', async () => {
    const set = await exposedMemory(FACTS, { configDir, countFiles: async (p) => (p === memoryOf(PERSONAL, 'C--darkfall64') ? 3 : null) })
    expect(set).toEqual([{ path: memoryOf(PERSONAL, 'C--darkfall64'), files: 3 }])
    const paths = await exposedMemoryPaths(FACTS, { configDir, isFolder: async (p) => p === memoryOf(WORK, 'C--projects-work-continuum') })
    expect(paths).toEqual([memoryOf(WORK, 'C--projects-work-continuum')])
  })
})

describe('counting a memory folder', () => {
  const made: string[] = []
  afterEach(async () => {
    for (const dir of made.splice(0)) await fs.rm(dir, { recursive: true, force: true })
  })

  it('counts the files in it and below it, and says null for a folder that is missing or is a file', async () => {
    const dir = await fs.mkdtemp(join(tmpdir(), 'cc-memory-'))
    made.push(dir)
    await fs.mkdir(join(dir, 'memory', 'old'), { recursive: true })
    await fs.writeFile(join(dir, 'memory', 'MEMORY.md'), '- [a](a.md)')
    await fs.writeFile(join(dir, 'memory', 'a.md'), 'a')
    await fs.writeFile(join(dir, 'memory', 'old', 'b.md'), 'b')
    expect(await countMemoryFiles(join(dir, 'memory'))).toBe(3)
    expect(await countMemoryFiles(join(dir, 'missing'))).toBeNull()
    expect(await countMemoryFiles(join(dir, 'memory', 'a.md'))).toBeNull()
  })
})
