import { spawn } from 'node:child_process'
import type { GoogleAuthStatus, GoogleSignInResult } from '../../shared/types'
import { childEnv } from '../util/childEnv'
import { killTree } from '../util/killTree'
import { locateAgy, type AgyLaunch } from './locator'

const STATUS_TIMEOUT_MS = 10_000
const LOGIN_TIMEOUT_MS = 5 * 60_000

interface RunResult {
  code: number | null
  stdout: string
  stderr: string
  notFound?: boolean
  error?: string
}

function runAgyCommand(launch: AgyLaunch, subArgs: readonly string[], timeoutMs: number): Promise<RunResult> {
  return new Promise((resolve) => {
    let stdout = ''
    let stderr = ''
    let settled = false
    const done = (result: RunResult): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve(result)
    }

    const child = spawn(launch.command, [...launch.args, ...subArgs], {
      stdio: ['ignore', 'pipe', 'pipe'],
      env: childEnv(process.env, launch.env),
      shell: false,
      windowsHide: true
    })

    const timer = setTimeout(() => {
      if (child.pid) void killTree(child.pid)
      else child.kill()
      done({ code: null, stdout, stderr, error: 'Timed out waiting for Google sign-in.' })
    }, timeoutMs)

    child.stdout?.setEncoding('utf-8')
    child.stdout?.on('data', (chunk: string) => {
      stdout += chunk
    })
    child.stderr?.setEncoding('utf-8')
    child.stderr?.on('data', (chunk: string) => {
      stderr += chunk
    })
    child.on('error', (err: NodeJS.ErrnoException) => {
      done({
        code: null,
        stdout,
        stderr,
        notFound: err.code === 'ENOENT',
        error: err.message
      })
    })
    child.on('close', (code) => {
      done({ code, stdout, stderr })
    })
  })
}

function firstLine(text: string): string | undefined {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line.length > 0)
}

/** Checks whether `agy` is installed and signed in (`agy login --status`). Stores no credentials. */
export async function getGoogleAuthStatus(locate: () => AgyLaunch = locateAgy): Promise<GoogleAuthStatus> {
  let launch: AgyLaunch
  try {
    launch = locate()
  } catch {
    return { state: 'not-installed' }
  }

  const res = await runAgyCommand(launch, ['login', '--status'], STATUS_TIMEOUT_MS)
  if (res.notFound) return { state: 'not-installed' }
  if (res.code === 0) {
    const detail = firstLine(res.stdout)
    return detail ? { state: 'signed-in', detail } : { state: 'signed-in' }
  }
  return { state: 'signed-out' }
}

/** Runs `agy login` so the user can sign in through their browser, then refreshes status. */
export async function signInGoogle(locate: () => AgyLaunch = locateAgy): Promise<GoogleSignInResult> {
  let launch: AgyLaunch
  try {
    launch = locate()
  } catch {
    return {
      ok: false,
      error: 'Google CLI (agy) is not installed.',
      status: { state: 'not-installed' }
    }
  }

  const res = await runAgyCommand(launch, ['login'], LOGIN_TIMEOUT_MS)
  if (res.notFound) {
    return {
      ok: false,
      error: 'Google CLI (agy) is not installed.',
      status: { state: 'not-installed' }
    }
  }

  const status = await getGoogleAuthStatus(locate)
  if (res.code === 0 && !res.error) {
    const detail = firstLine(res.stdout)
    const nextStatus: GoogleAuthStatus =
      status.state === 'signed-in' ? status : detail ? { state: 'signed-in', detail } : { state: 'signed-in' }
    return { ok: true, status: nextStatus }
  }

  const error = firstLine(res.stderr) ?? res.error ?? firstLine(res.stdout) ?? 'Google sign-in failed.'
  return { ok: false, error, status }
}
