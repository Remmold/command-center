import { execFile } from 'node:child_process'
import { resolve } from 'node:path'

/** How long one glab call may take before it is stopped. */
export const GLAB_TIMEOUT_MS = 60_000

const MAX_BUFFER = 64 * 1024 * 1024

export type GlabResult = { ok: true; stdout: string } | { ok: false; error: string }

/** Runs glab with exactly these arguments; never through a shell. */
export type GlabRunner = (args: readonly string[], signal?: AbortSignal) => Promise<GlabResult>

const FAKE_GLAB_VAR = 'CC_GLAB_BIN'

function firstLine(text: string): string {
  const line = text.split(/\r?\n/).map((l) => l.trim()).find(Boolean) ?? ''
  return line.length > 300 ? `${line.slice(0, 300)}…` : line
}

/** The real runner: glab from PATH, or the script `CC_GLAB_BIN` names (tests), run by this process's own Node. */
export function createGlabRunner(env: NodeJS.ProcessEnv = process.env): GlabRunner {
  const fake = env[FAKE_GLAB_VAR]
  const command = fake ? process.execPath : 'glab'
  const lead = fake ? [resolve(fake)] : []
  const childEnv = fake ? { ...env, ELECTRON_RUN_AS_NODE: '1' } : env
  return (args, signal) =>
    new Promise((done) => {
      try {
        execFile(command, [...lead, ...args], { timeout: GLAB_TIMEOUT_MS, maxBuffer: MAX_BUFFER, windowsHide: true, env: childEnv, signal }, (err, stdout, stderr) => {
          if (!err) return done({ ok: true, stdout: stdout.toString() })
          const e = err as NodeJS.ErrnoException & { killed?: boolean }
          if (e.code === 'ENOENT') return done({ ok: false, error: 'glab was not found on PATH; install it with winget install GLab.GLab' })
          if (e.name === 'AbortError') return done({ ok: false, error: 'the refresh was stopped' })
          if (e.killed) return done({ ok: false, error: 'glab did not answer within 60 seconds' })
          done({ ok: false, error: firstLine(stderr.toString()) || firstLine(stdout.toString()) || e.message })
        })
      } catch (err) {
        done({ ok: false, error: err instanceof Error ? err.message : String(err) })
      }
    })
}

const HOST = /^[a-z0-9.-]+(:\d+)?$/i

function checkedHost(host: string): string {
  if (!HOST.test(host)) throw new Error(`not a GitLab host: ${host}`)
  return host
}

/** The token check, the first of the only two glab call shapes: reads the personal access token's own record. */
export function tokenCheckArgs(host: string): string[] {
  return ['api', '--hostname', checkedHost(host), '--method', 'GET', 'personal_access_tokens/self']
}

/**
 * The card and board queries, the second call shape: fixed query text with its variables as raw string fields, so no value
 * is read as a file (`-F` would read `@name`). Query text containing `mutation` is refused before glab runs.
 */
export function graphqlArgs(host: string, query: string, variables: Readonly<Record<string, string>>): string[] {
  if (/mutation/i.test(query)) throw new Error('a query containing mutation is refused')
  const fields = Object.entries(variables).flatMap(([name, value]) => {
    if (!/^[A-Za-z][A-Za-z0-9]*$/.test(name)) throw new Error(`not a GraphQL variable name: ${name}`)
    return ['-f', `${name}=${value}`]
  })
  return ['api', '--hostname', checkedHost(host), 'graphql', '-f', `query=${query}`, ...fields]
}
