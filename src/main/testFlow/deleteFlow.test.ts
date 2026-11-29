import { promises as fs } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { deleteTestFlow } from './deleteFlow'

let root: string
let folder: string

beforeEach(async () => {
  root = await fs.mkdtemp(join(tmpdir(), 'cc-test-flow-delete-'))
  folder = join(root, 'test-flows')
  await fs.mkdir(join(folder, 'command-center'), { recursive: true })
})

afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true })
})

const exists = (path: string) => fs.stat(path).then(() => true, () => false)

describe('deleting a passed test flow', () => {
  it('removes the markdown, its HTML twin and its results, and nothing else in the folder', async () => {
    const repo = join(folder, 'command-center')
    for (const name of ['board.md', 'board.html', 'board.results.txt', 'other.md', 'command-center-commands.md']) await fs.writeFile(join(repo, name), 'x')
    expect(await deleteTestFlow(folder, join(repo, 'board.md'))).toEqual({ deleted: ['board.md', 'board.html', 'board.results.txt'] })
    expect(await exists(join(repo, 'board.md'))).toBe(false)
    expect(await exists(join(repo, 'board.html'))).toBe(false)
    expect(await exists(join(repo, 'other.md'))).toBe(true)
    expect(await exists(join(repo, 'command-center-commands.md'))).toBe(true)
  })

  it('takes an HTML-only flow given as its page', async () => {
    await fs.writeFile(join(folder, 'explainer.html'), 'x')
    expect(await deleteTestFlow(folder, join(folder, 'explainer.html'))).toEqual({ deleted: ['explainer.html'] })
  })

  it('refuses a standing command list, a file outside the folder, two folders down, or not a flow', async () => {
    await fs.writeFile(join(folder, 'command-center-commands.md'), 'x')
    await fs.writeFile(join(root, 'outside.md'), 'x')
    await fs.mkdir(join(folder, 'a', 'b'), { recursive: true })
    await fs.writeFile(join(folder, 'a', 'b', 'deep.md'), 'x')
    await fs.writeFile(join(folder, 'notes.txt'), 'x')
    for (const path of [join(folder, 'command-center-commands.md'), join(root, 'outside.md'), join(folder, 'a', 'b', 'deep.md'), join(folder, 'notes.txt')]) {
      expect(await deleteTestFlow(folder, path)).toHaveProperty('refused')
    }
    expect(await exists(join(folder, 'command-center-commands.md'))).toBe(true)
    expect(await exists(join(root, 'outside.md'))).toBe(true)
    expect(await exists(join(folder, 'a', 'b', 'deep.md'))).toBe(true)
  })

  it('refuses when nothing of the flow is left to delete', async () => {
    expect(await deleteTestFlow(folder, join(folder, 'gone.md'))).toEqual({ refused: 'The test flow is already gone.' })
  })
})
