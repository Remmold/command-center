import { promises as fs } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { writeWorkStatus } from '../../shared/workStatus'
import { createWorkBoardStore, workStatusOf } from './store'

let root: string
let file: string

beforeEach(async () => {
  root = await fs.mkdtemp(join(tmpdir(), 'cc-work-board-'))
  file = join(root, 'work-board.json')
})

afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true })
})

const status = writeWorkStatus({ stream: 'Card', state: 'fixing', now: 'a', asks: [{ kind: 'test', text: 'retest' }] })
const assistant = (text: string, extra: Record<string, unknown> = {}) => ({
  type: 'assistant',
  session_id: 'sess-1',
  parent_tool_use_id: null,
  message: { content: [{ type: 'text', text }] },
  ...extra
})

const open = () => createWorkBoardStore({ file, now: () => 1000, debounceMs: 1, repoNameOf: async () => 'command-center' })

describe('work board store', () => {
  it('reads blocks only from a main-thread assistant message', () => {
    expect(workStatusOf(assistant(`Done.\n${status}`)).blocks.map((b) => b.stream)).toEqual(['Card'])
    expect(workStatusOf(assistant(status, { parent_tool_use_id: 'toolu_1' })).blocks).toEqual([])
    expect(workStatusOf({ type: 'result', session_id: 'sess-1' })).toEqual({ sessionId: 'sess-1', blocks: [] })
    expect(workStatusOf(null).blocks).toEqual([])
  })

  it('starts empty with no file, and with a corrupt one', async () => {
    const store = open()
    await store.load()
    expect(store.list()).toEqual({ streams: [], changes: [] })
    await fs.writeFile(file, '{"streams": [tr', 'utf-8')
    const corrupt = open()
    await corrupt.load()
    expect(corrupt.list().streams).toEqual([])
  })

  it('records the writer and survives a restart', async () => {
    const store = open()
    await store.load()
    const seen: number[] = []
    store.onChange((view) => seen.push(view.streams.length))
    store.spawned('p1', 'C:\\work\\cc-wt')
    await Promise.resolve()
    store.event('p1', assistant(status))
    expect(seen).toEqual([1])
    expect(store.list().streams[0]).toMatchObject({ key: 'card', updatedBy: { paneId: 'p1', sessionId: 'sess-1', cwd: 'C:\\work\\cc-wt', repoName: 'command-center' } })
    await store.flush()
    const again = open()
    await again.load()
    expect(again.list()).toEqual(store.list())
  })

  it('saves a dismissed ask as gone', async () => {
    const store = open()
    await store.load()
    store.event('p1', assistant(status))
    store.dismiss('card', 'retest')
    expect(store.list().streams[0].asks).toEqual([])
    await store.flush()
    const again = open()
    await again.load()
    expect(again.list().streams[0].asks).toEqual([])
  })

  it('does not write when nothing changed', async () => {
    const store = open()
    await store.load()
    store.event('p1', assistant('no block here'))
    await store.flush()
    await expect(fs.access(file)).rejects.toThrow()
  })
})
