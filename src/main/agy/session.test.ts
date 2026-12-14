import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { claudeManager } from '../claude/manager'
import { SessionStatusTracker } from '../sessions/tracker'

const FAKE_AGY = join(__dirname, '..', '..', '..', 'tools', 'fake-agy', 'fake-agy.mjs')
const FAKE_CLAUDE = join(__dirname, '..', '..', '..', 'tools', 'fake-claude', 'fake-claude.mjs')

type AnyEvent = Record<string, any>

describe('Google session through ClaudeManager', () => {
  let dir: string
  const savedEnv = { ...process.env }

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'cc-google-sess-'))
    process.env.CC_AGY_BIN = FAKE_AGY
    process.env.CC_CLAUDE_BIN = FAKE_CLAUDE
    delete process.env.FAKE_AGY_SCRIPT
    delete process.env.FAKE_AGY_SIGNED_OUT
    delete process.env.FAKE_CLAUDE_SCRIPT
  })

  afterEach(async () => {
    await claudeManager.stopAll()
    process.env = { ...savedEnv }
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  })

  function writeScript(script: unknown): string {
    const p = join(dir, 'agy-script.json')
    writeFileSync(p, JSON.stringify(script))
    process.env.FAKE_AGY_SCRIPT = p
    return p
  }

  it('streams thought and text reply as Claude events and moves status Running then Your turn', async () => {
    writeScript({
      turns: [
        {
          match: 'hello',
          events: [
            { type: 'thought', text: 'Thinking it through.' },
            { type: 'text', text: 'Hello from Google!' }
          ]
        }
      ]
    })

    const events: AnyEvent[] = []
    const statuses: string[] = []
    const tracker = new SessionStatusTracker()
    const unsubs = [
      claudeManager.onSpawn((paneId, cwd) => tracker.spawned(paneId, cwd)),
      claudeManager.onSend((paneId) => tracker.apply(paneId, { kind: 'user-message' })),
      claudeManager.onEvent((paneId, event) => {
        if (paneId === 'g1') events.push(event as AnyEvent)
        tracker.apply(paneId, { kind: 'claude-event', event })
      }),
      claudeManager.onExit((paneId) => tracker.apply(paneId, { kind: 'exit' })),
      tracker.onChange((entry) => {
        if (entry.paneId === 'g1') statuses.push(entry.status)
      })
    ]

    try {
      const started = claudeManager.start({ paneId: 'g1', cwd: dir, provider: 'google' })
      expect(started).toEqual({ ok: true })
      expect(claudeManager.providerOf('g1')).toBe('google')

      claudeManager.send('g1', [{ type: 'text', text: 'hello' }], 'u1')

      await expect
        .poll(() => events.some((e) => e.type === 'result'), { timeout: 5000 })
        .toBe(true)

      const initEvent = events.find((e) => e.type === 'system' && e.subtype === 'init')
      expect(initEvent?.session_id).toBeTruthy()

      const thinkingDeltas = events
        .filter((e) => e.type === 'stream_event' && e.event?.delta?.type === 'thinking_delta')
        .map((e) => e.event.delta.thinking)
        .join('')
      expect(thinkingDeltas).toBe('Thinking it through.')

      const textDeltas = events
        .filter((e) => e.type === 'stream_event' && e.event?.delta?.type === 'text_delta')
        .map((e) => e.event.delta.text)
        .join('')
      expect(textDeltas).toBe('Hello from Google!')

      const assistant = events.find((e) => e.type === 'assistant')
      expect(assistant?.message?.content).toEqual([
        { type: 'thinking', thinking: 'Thinking it through.' },
        { type: 'text', text: 'Hello from Google!' }
      ])

      const result = events.find((e) => e.type === 'result')
      expect(result?.is_error).toBe(false)
      expect(statuses).toEqual(['idle', 'running', 'your-turn'])
    } finally {
      for (const u of unsubs) u()
    }
  })

  it('cancels a slow turn on interrupt and lets the next prompt succeed', async () => {
    writeScript({
      turns: [
        {
          match: 'slow',
          events: [
            { type: 'thought', text: 'Starting slow reply.' },
            { type: 'wait', ms: 5000 },
            { type: 'text', text: 'Never sent.' }
          ]
        },
        {
          match: 'after',
          events: [{ type: 'text', text: 'Next turn works.' }]
        }
      ]
    })

    const events: AnyEvent[] = []
    const unsub = claudeManager.onEvent((paneId, ev) => {
      if (paneId === 'g2') events.push(ev as AnyEvent)
    })

    try {
      expect(claudeManager.start({ paneId: 'g2', cwd: dir, provider: 'google' })).toEqual({ ok: true })
      claudeManager.send('g2', [{ type: 'text', text: 'slow' }], 'u1')

      await expect
        .poll(() => events.some((e) => e.type === 'stream_event' && e.event?.delta?.type === 'thinking_delta'), {
          timeout: 5000
        })
        .toBe(true)

      claudeManager.interrupt('g2')

      await expect
        .poll(() => events.filter((e) => e.type === 'result').length, { timeout: 5000 })
        .toBe(1)

      const beforeNext = events.length
      claudeManager.send('g2', [{ type: 'text', text: 'after' }], 'u2')

      await expect
        .poll(() => events.slice(beforeNext).some((e) => e.type === 'result' && e.is_error === false), {
          timeout: 5000
        })
        .toBe(true)

      const reply = events
        .slice(beforeNext)
        .filter((e) => e.type === 'stream_event' && e.event?.delta?.type === 'text_delta')
        .map((e) => e.event.delta.text)
        .join('')
      expect(reply).toBe('Next turn works.')
    } finally {
      unsub()
    }
  })

  it('reports agy missing in plain words while Claude sessions still start', async () => {
    delete process.env.CC_AGY_BIN
    process.env.LOCALAPPDATA = join(dir, 'no-agy')
    process.env.PATH = ''

    const googleRes = claudeManager.start({ paneId: 'g-missing', cwd: dir, provider: 'google' })
    expect(googleRes.ok).toBe(false)
    expect(googleRes.error).toMatch(/not installed/i)

    const claudeEvents: AnyEvent[] = []
    const unsub = claudeManager.onEvent((paneId, ev) => {
      if (paneId === 'c-ok') claudeEvents.push(ev as AnyEvent)
    })
    try {
      const claudeRes = claudeManager.start({ paneId: 'c-ok', cwd: dir, provider: 'claude' })
      expect(claudeRes).toEqual({ ok: true })
      claudeManager.send('c-ok', [{ type: 'text', text: 'hi' }], 'u1')
      await expect.poll(() => claudeEvents.some((e) => e.type === 'result'), { timeout: 5000 }).toBe(true)
    } finally {
      unsub()
    }
  })

  it('reports signed-out agy in plain words while Claude sessions still start', async () => {
    process.env.FAKE_AGY_SIGNED_OUT = '1'
    const googleEvents: AnyEvent[] = []
    const exits: string[] = []
    const unsubs = [
      claudeManager.onEvent((paneId, ev) => {
        if (paneId === 'g-out') googleEvents.push(ev as AnyEvent)
      }),
      claudeManager.onExit((paneId) => exits.push(paneId))
    ]
    try {
      expect(claudeManager.start({ paneId: 'g-out', cwd: dir, provider: 'google' })).toEqual({ ok: true })
      await expect
        .poll(() => googleEvents.some((e) => e.type === 'result' && e.is_error === true), { timeout: 5000 })
        .toBe(true)
      const errResult = googleEvents.find((e) => e.type === 'result' && e.is_error === true)
      expect(errResult?.result).toMatch(/signed in|agy login/i)
      await expect.poll(() => exits.includes('g-out'), { timeout: 5000 }).toBe(true)

      const claudeRes = claudeManager.start({ paneId: 'c-still-ok', cwd: dir })
      expect(claudeRes).toEqual({ ok: true })
    } finally {
      for (const u of unsubs) u()
    }
  })

  it('kills the agy process cleanly on stop and stopAll', async () => {
    const exits: string[] = []
    const unsub = claudeManager.onExit((paneId) => exits.push(paneId))
    try {
      expect(claudeManager.start({ paneId: 'g-kill', cwd: dir, provider: 'google' })).toEqual({ ok: true })
      expect(claudeManager.isAlive('g-kill')).toBe(true)
      await claudeManager.stopAll()
      expect(claudeManager.isAlive('g-kill')).toBe(false)
      await expect.poll(() => exits.includes('g-kill'), { timeout: 5000 }).toBe(true)
    } finally {
      unsub()
    }
  })

  it.runIf(process.platform === 'win32')('kills the whole agy process tree on stop', async () => {
    const childPidFile = join(dir, 'child.pid')
    const spawner = join(dir, 'spawn-child-agy.mjs')
    writeFileSync(
      spawner,
      `
import { spawn } from 'node:child_process'
import { writeFileSync } from 'node:fs'
const child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { stdio: 'ignore' })
writeFileSync(${JSON.stringify(childPidFile)}, String(child.pid))
process.stdin.resume()
`
    )
    process.env.CC_AGY_BIN = spawner
    const alive = (pid: number): boolean => {
      try {
        process.kill(pid, 0)
        return true
      } catch {
        return false
      }
    }
    let childPid: number | undefined
    try {
      expect(claudeManager.start({ paneId: 'g-tree', cwd: dir, provider: 'google' })).toEqual({ ok: true })
      await expect.poll(() => existsSync(childPidFile), { timeout: 5000 }).toBe(true)
      childPid = Number(readFileSync(childPidFile, 'utf-8').trim())
      expect(alive(childPid)).toBe(true)

      claudeManager.stop('g-tree')
      await claudeManager.stopAll()
      await expect.poll(() => alive(childPid!), { timeout: 3000 }).toBe(false)
    } finally {
      if (childPid && alive(childPid)) {
        try {
          execFileSync('taskkill', ['/PID', String(childPid), '/T', '/F'], { stdio: 'ignore' })
        } catch {}
      }
    }
  })
})
