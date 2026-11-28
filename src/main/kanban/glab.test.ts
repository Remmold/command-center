import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createGlabRunner, glabConfigDirs, graphqlArgs, tokenCheckArgs } from './glab'
import { BOARD_QUERY, CLOSED_CARDS_QUERY, OPEN_CARDS_QUERY } from './queries'

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'cc-glab-'))
})
afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

describe('the glab call shapes', () => {
  it('builds the token check as a GET of the token’s own record', () => {
    expect(tokenCheckArgs('git.toxicrainstudios.com')).toEqual(['api', '--hostname', 'git.toxicrainstudios.com', '--method', 'GET', 'personal_access_tokens/self'])
  })

  it('builds a GraphQL query with its variables as raw string fields', () => {
    expect(graphqlArgs('git.toxicrainstudios.com', BOARD_QUERY, { fullPath: 'junior/kanban-board', after: '@cursor' })).toEqual([
      'api',
      '--hostname',
      'git.toxicrainstudios.com',
      'graphql',
      '-f',
      `query=${BOARD_QUERY}`,
      '-f',
      'fullPath=junior/kanban-board',
      '-f',
      'after=@cursor'
    ])
  })

  it('refuses query text containing mutation before any glab argument exists', () => {
    const query = 'mutation { updateIssue(input: {projectPath: "a/b", iid: "1", title: "x"}) { errors } }'
    expect(() => graphqlArgs('git.toxicrainstudios.com', query, {})).toThrow(/mutation is refused/)
    expect(() => graphqlArgs('git.toxicrainstudios.com', 'query { a } MUTATION', {})).toThrow(/mutation is refused/)
  })

  it('sends no query text of its own that contains mutation', () => {
    for (const q of [BOARD_QUERY, OPEN_CARDS_QUERY, CLOSED_CARDS_QUERY]) expect(q).not.toMatch(/mutation/i)
  })

  it('refuses a host or variable name that could become a flag', () => {
    expect(() => tokenCheckArgs('--method=POST')).toThrow()
    expect(() => graphqlArgs('git.example.com', BOARD_QUERY, { '-X': 'POST' })).toThrow()
  })
})

describe('the glab runner', () => {
  it('runs the CC_GLAB_BIN script with the arguments exactly as given, no shell in between', async () => {
    const script = join(dir, 'echo-glab.mjs')
    writeFileSync(script, 'process.stdout.write(JSON.stringify(process.argv.slice(2)))\n')
    const run = createGlabRunner({ ...process.env, CC_GLAB_BIN: script })
    const args = ['api', '-f', 'query=query { a } & echo hacked | "quoted" %PATH%']
    const result = await run(args)
    expect(result).toEqual({ ok: true, stdout: JSON.stringify(args) })
  })

  it('turns glab’s own update check off in its environment, even when the user turned it on', async () => {
    const script = join(dir, 'env-glab.mjs')
    writeFileSync(script, 'process.stdout.write(String(process.env.GLAB_CHECK_UPDATE))\n')
    expect(await createGlabRunner({ ...process.env, CC_GLAB_BIN: script, GLAB_CHECK_UPDATE: 'true' })(['api'])).toEqual({ ok: true, stdout: 'false' })
  })

  it('reports the first line of glab’s error output when it fails', async () => {
    const script = join(dir, 'fail-glab.mjs')
    writeFileSync(script, "process.stderr.write('\\nERROR: could not resolve host\\nmore\\n'); process.exit(1)\n")
    const result = await createGlabRunner({ ...process.env, CC_GLAB_BIN: script })(['api'])
    expect(result).toEqual({ ok: false, failure: 'failed', error: 'ERROR: could not resolve host' })
  })

  it('tells GitLab refusing the call (an HTTP 4xx) apart from other failures', async () => {
    const script = join(dir, 'refused-glab.mjs')
    writeFileSync(script, `process.stdout.write('{"message":"401 Unauthorized"}'); process.stderr.write('glab: 401 Unauthorized (HTTP 401)\\n'); process.exit(1)\n`)
    const result = await createGlabRunner({ ...process.env, CC_GLAB_BIN: script })(['api'])
    expect(result).toEqual({ ok: false, failure: 'refused', error: 'glab: 401 Unauthorized (HTTP 401)' })
  })

  it('says glab is missing when it is not on PATH', async () => {
    const result = await createGlabRunner({ PATH: dir, Path: dir })(['api'])
    expect(result).toMatchObject({ ok: false, failure: 'missing' })
  })
})

describe('the folders glab keeps its login in', () => {
  it('are the legacy ~/.config/glab-cli and %LOCALAPPDATA%/glab-cli, plus GLAB_CONFIG_DIR when set', () => {
    const env = { LOCALAPPDATA: 'C:\\Users\\a\\AppData\\Local' }
    expect(glabConfigDirs(env, 'C:\\Users\\a')).toEqual(['C:\\Users\\a\\.config\\glab-cli', 'C:\\Users\\a\\AppData\\Local\\glab-cli'])
    expect(glabConfigDirs({ ...env, GLAB_CONFIG_DIR: 'D:\\glab' }, 'C:\\Users\\a')).toEqual(['D:\\glab', 'C:\\Users\\a\\.config\\glab-cli', 'C:\\Users\\a\\AppData\\Local\\glab-cli'])
  })
})
