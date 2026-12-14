import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { where } from '../pty/claude-locator'

export interface AgyLaunch {
  command: string
  args: string[]
  env?: Record<string, string>
}

export const FAKE_AGY_VAR = 'CC_AGY_BIN'

export class AgyNotFoundError extends Error {
  constructor(detail?: string) {
    super(
      'Google CLI (agy) is not installed. Install Antigravity CLI from https://antigravity.google/docs/cli and sign in with `agy login`.' +
        (detail ? ` (${detail})` : '')
    )
    this.name = 'AgyNotFoundError'
  }
}

/** CC_AGY_BIN (tests only) wins, then %LOCALAPPDATA%\agy\bin\agy.exe on Windows, then PATH. */
export function locateAgy(
  env: Record<string, string | undefined> = process.env,
  findOnPath: (name: string) => string[] = where
): AgyLaunch {
  const fake = env[FAKE_AGY_VAR]
  if (fake) {
    return { command: process.execPath, args: [resolve(fake)], env: { ELECTRON_RUN_AS_NODE: '1' } }
  }

  if (process.platform === 'win32' && env.LOCALAPPDATA) {
    const installed = join(env.LOCALAPPDATA, 'agy', 'bin', 'agy.exe')
    if (existsSync(installed)) return { command: installed, args: [] }
  }

  const hits = findOnPath('agy')
  const match =
    process.platform === 'win32'
      ? hits.find((p) => p.toLowerCase().endsWith('.exe') && existsSync(p)) ?? hits.find((p) => existsSync(p))
      : hits.find((p) => existsSync(p))
  if (match) return { command: match, args: [] }

  throw new AgyNotFoundError()
}
