import { spawn } from 'node:child_process'
import type { UsageGroupReading, UsageWindowReading } from '../../shared/types'
import { AgyNotFoundError, locateAgy } from '../agy/locator'
import { isRecord } from '../claude/controlChannel'
import { childEnv } from '../util/childEnv'
import { killTree } from '../util/killTree'

const PROBE_TIMEOUT_MS = 15_000

export type GoogleProbeResult =
  | { kind: 'ok'; groups: UsageGroupReading[] }
  | { kind: 'unavailable' }

function clampPercentUsed(remainingFraction: number): number {
  const used = (1 - remainingFraction) * 100
  return Math.max(0, Math.min(100, Math.round(used * 100) / 100))
}

function readBucket(raw: unknown): { key: 'fiveHour' | 'sevenDay'; reading: UsageWindowReading } | null {
  if (!isRecord(raw) || typeof raw.remaining_fraction !== 'number' || Number.isNaN(raw.remaining_fraction)) return null
  const key = raw.window === '5h' ? 'fiveHour' : raw.window === 'weekly' ? 'sevenDay' : null
  if (!key) return null
  const at = typeof raw.reset_time === 'string' && raw.reset_time !== '' ? Date.parse(raw.reset_time) : NaN
  return {
    key,
    reading: {
      utilization: clampPercentUsed(raw.remaining_fraction),
      resetsAt: Number.isNaN(at) ? null : at
    }
  }
}

/** Parses `agy usage --json` stdout into quota groups; throws on malformed payloads. */
export function parseGoogleUsage(raw: string): UsageGroupReading[] {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    throw new Error('malformed agy usage reply: invalid JSON')
  }
  const command = isRecord(parsed) && isRecord(parsed.command) ? parsed.command : null
  const data = command && isRecord(command.data) ? command.data : null
  if (!data || !Array.isArray(data.groups)) {
    throw new Error('malformed agy usage reply: missing command.data.groups')
  }

  const groups: UsageGroupReading[] = []
  for (const item of data.groups) {
    if (!isRecord(item) || typeof item.name !== 'string' || item.name.trim() === '') continue
    const group: UsageGroupReading = {
      name: item.name,
      ...(typeof item.description === 'string' && item.description !== '' ? { description: item.description } : {})
    }
    const buckets = Array.isArray(item.buckets) ? item.buckets : []
    for (const bucket of buckets) {
      const parsedBucket = readBucket(bucket)
      if (parsedBucket) group[parsedBucket.key] = parsedBucket.reading
    }
    groups.push(group)
  }
  return groups
}

/** Runs `agy usage --json`. Returns `unavailable` when agy is missing or signed out; throws on malformed output. */
export async function probeGoogleUsage(cwd: string): Promise<GoogleProbeResult> {
  let launch
  try {
    launch = locateAgy()
  } catch (err) {
    if (err instanceof AgyNotFoundError) return { kind: 'unavailable' }
    throw err
  }

  return new Promise((resolve, reject) => {
    const child = spawn(launch.command, [...launch.args, 'usage', '--json'], {
      cwd,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: childEnv(process.env, launch.env ?? {}),
      shell: false,
      windowsHide: true
    })

    let stdout = ''
    let stderr = ''
    let done = false

    const finish = (fn: () => void): void => {
      if (done) return
      done = true
      clearTimeout(timer)
      fn()
    }

    const timer = setTimeout(() => {
      if (child.pid) void killTree(child.pid)
      else {
        try {
          child.kill()
        } catch {
          // ignore
        }
      }
      finish(() => reject(new Error(`agy usage check timed out after ${PROBE_TIMEOUT_MS / 1000} s`)))
    }, PROBE_TIMEOUT_MS)

    child.stdout?.setEncoding('utf-8')
    child.stdout?.on('data', (chunk: string) => {
      stdout += chunk
    })
    child.stderr?.setEncoding('utf-8')
    child.stderr?.on('data', (chunk: string) => {
      stderr = (stderr + chunk).slice(-2000)
    })

    child.on('error', (err: NodeJS.ErrnoException) => {
      finish(() => {
        if (err.code === 'ENOENT') resolve({ kind: 'unavailable' })
        else reject(err)
      })
    })

    child.on('close', (code) => {
      finish(() => {
        if (code !== 0) {
          const detail = (stderr || stdout).trim()
          if (!detail || /not signed in|unauthenticated|login/i.test(detail)) {
            resolve({ kind: 'unavailable' })
            return
          }
          reject(new Error(detail.split(/\r?\n/).pop() || `agy usage exited with code ${code}`))
          return
        }
        try {
          resolve({ kind: 'ok', groups: parseGoogleUsage(stdout) })
        } catch (err) {
          reject(err)
        }
      })
    })
  })
}
