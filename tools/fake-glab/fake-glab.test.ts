import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { tokenRefusal } from '../../src/shared/kanban'
import { createGlabRunner, graphqlArgs } from '../../src/main/kanban/glab'
import { createKanbanService } from '../../src/main/kanban/service'

const ENTRY = join(__dirname, 'fake-glab.mjs')
const URL_ = 'https://git.toxicrainstudios.com/junior/kanban-board'

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'cc-fake-glab-'))
})
afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

function setup() {
  const env = { ...process.env, CC_GLAB_BIN: ENTRY, FAKE_GLAB_STATE: join(dir, 'state.json'), FAKE_GLAB_LOG: join(dir, 'glab.log') }
  const run = createGlabRunner(env)
  const service = createKanbanService({
    folder: join(dir, 'gitlab'),
    projects: async () => [{ url: URL_, workspaceId: 'w1' }],
    workspaceLabel: async () => 'darkfall64',
    run,
    now: () => Date.parse('2026-11-28T12:00:00Z')
  })
  const calls = (): string[][] =>
    readFileSync(env.FAKE_GLAB_LOG, 'utf-8')
      .split('\n')
      .filter(Boolean)
      .map((l) => (JSON.parse(l) as { argv: string[] }).argv)
  return { env, run, service, calls }
}

describe('the fake glab', () => {
  it('answers the token check and the card queries from the recorded fixtures, so a refresh writes card #49', async () => {
    const { service, calls } = setup()
    const state = await service.refresh()
    expect(state.projects[0]).toMatchObject({ cards: 1, lastError: null })
    expect(readFileSync(state.projects[0].file, 'utf-8')).toContain('### #49 Boss: Void Herald')
    expect(calls().map((c) => c.find((a) => a.startsWith('query='))?.match(/query (\w+)/)?.[1] ?? c.at(-1))).toEqual([
      'personal_access_tokens/self',
      'KanbanBoard',
      'KanbanOpenCards',
      'KanbanClosedCards'
    ])
  })

  it('reports the scopes its state file names, read afresh on every call', async () => {
    const { env, service } = setup()
    writeFileSync(env.FAKE_GLAB_STATE, JSON.stringify({ scopes: ['read_api', 'api'] }))
    expect((await service.refresh()).projects[0].lastError).toBe(tokenRefusal('git.toxicrainstudios.com'))
    writeFileSync(env.FAKE_GLAB_STATE, JSON.stringify({ scopes: ['read_api'] }))
    expect((await service.refresh()).projects[0]).toMatchObject({ cards: 1, lastError: null })
  })

  it('fails any other command, and a mutation even if one got past the app', async () => {
    const { run } = setup()
    expect(await run(['issue', 'create', '--title', 'x'])).toMatchObject({ ok: false, failure: 'failed' })
    const sneaked = graphqlArgs('git.toxicrainstudios.com', 'query KanbanBoard { a }', {}).map((a) => a.replace('query KanbanBoard', 'mutation KanbanBoard'))
    expect(await run(sneaked)).toMatchObject({ ok: false, error: 'fake glab: a mutation was sent' })
  })

  it('imports nothing that can reach the network', () => {
    const imports = [...readFileSync(ENTRY, 'utf-8').matchAll(/from '([^']+)'/g)].map((m) => m[1])
    expect(imports.sort()).toEqual(['node:fs', 'node:path', 'node:url'])
  })
})
