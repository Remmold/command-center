import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ApprovalBroker } from '../claude/approvals'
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
    delete process.env.FAKE_AGY_LOG
    delete process.env.FAKE_AGY_SIGNED_OUT
    delete process.env.FAKE_CLAUDE_SCRIPT
  })

  afterEach(async () => {
    claudeManager.setIncomingHandlerFactory(null)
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

  it('reports a prompt sent mid-turn as started only after the running turn ends, so it leaves the queue above its own reply', async () => {
    writeScript({
      turns: [
        { match: 'first', events: [{ type: 'wait', ms: 200 }, { type: 'text', text: 'First reply' }] },
        { match: 'second', events: [{ type: 'text', text: 'Second reply' }] }
      ]
    })
    const seen: string[] = []
    const unsub = claudeManager.onEvent((paneId, raw) => {
      const event = raw as AnyEvent
      if (paneId !== 'g-queue') return
      if (event.type === 'command_lifecycle') seen.push(`${event.command_uuid} ${event.state}`)
      if (event.type === 'result') seen.push(event.result)
    })
    try {
      claudeManager.start({ paneId: 'g-queue', cwd: dir, provider: 'google' })
      claudeManager.send('g-queue', [{ type: 'text', text: 'first' }], 'u1')
      claudeManager.send('g-queue', [{ type: 'text', text: 'second' }], 'u2')
      await expect.poll(() => seen.at(-1), { timeout: 5000 }).toBe('u2 completed')
      expect(seen).toEqual(['u1 started', 'First reply', 'u1 completed', 'u2 started', 'Second reply', 'u2 completed'])
    } finally {
      unsub()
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

  it('routes command permission requests through ApprovalBroker, sets Needs approval, and emits Bash output and Write diffs', async () => {
    const logFile = join(dir, 'agy.log')
    process.env.FAKE_AGY_LOG = logFile
    writeScript({
      turns: [
        {
          match: 'run',
          events: [
            {
              type: 'tool_call',
              name: 'run_command',
              args: { CommandLine: 'echo hi', WaitMsBeforeAsync: 5000, toolSummary: 'Echo hi' },
              title: 'echo hi',
              output: 'Command exited with code 0.\n\nCommand output:\nhi\r\n',
              exitCode: 0
            },
            {
              type: 'tool_call',
              name: 'write_file',
              args: { Path: '{cwd}{sep}hello.txt', Content: 'hi', Overwrite: true },
              diff: { path: '{cwd}{sep}hello.txt', oldText: 'old\n', newText: 'hi\n' }
            },
            { type: 'text', text: 'Done!' }
          ]
        }
      ]
    })

    const broker = new ApprovalBroker()
    const tracker = new SessionStatusTracker()
    const events: AnyEvent[] = []
    const statuses: string[] = []
    claudeManager.setIncomingHandlerFactory((paneId) => broker.handlerFor(paneId))
    const unsubs = [
      claudeManager.onSpawn((paneId, cwd) => tracker.spawned(paneId, cwd)),
      claudeManager.onSend((paneId) => tracker.apply(paneId, { kind: 'user-message' })),
      claudeManager.onEvent((paneId, ev) => {
        if (paneId === 'g-allow') events.push(ev as AnyEvent)
        tracker.apply(paneId, { kind: 'claude-event', event: ev })
      }),
      claudeManager.onExit((paneId) => tracker.apply(paneId, { kind: 'exit' })),
      broker.onRaised((req) => tracker.apply(req.paneId, { kind: 'permission-raised', requestId: req.requestId })),
      broker.onSettled((s) => tracker.apply(s.paneId, { kind: 'permission-resolved', requestId: s.requestId })),
      tracker.onChange((entry) => {
        if (entry.paneId === 'g-allow') statuses.push(entry.status)
      })
    ]

    try {
      expect(claudeManager.start({ paneId: 'g-allow', cwd: dir, provider: 'google' })).toEqual({ ok: true })
      claudeManager.send('g-allow', [{ type: 'text', text: 'run' }], 'u1')

      await expect.poll(() => broker.list().length, { timeout: 5000 }).toBe(1)
      const [req] = broker.list()
      expect(req.toolName).toBe('Bash')
      expect(req.input).toEqual({ command: 'echo hi', description: 'Echo hi' })
      expect(statuses).toContain('needs-approval')

      broker.respond(req.requestId, { behavior: 'allow', updatedInput: req.input, updatedPermissions: [] })
      await expect.poll(() => events.some((e) => e.type === 'result'), { timeout: 5000 }).toBe(true)

      const toolUses = events
        .filter((e) => e.type === 'assistant')
        .flatMap((e) => e.message.content)
        .filter((b: AnyEvent) => b.type === 'tool_use')
      expect(toolUses.map((b: AnyEvent) => b.name)).toEqual(['Bash', 'Write'])

      const toolResults = events
        .filter((e) => e.type === 'user')
        .flatMap((e) => e.message.content)
        .filter((b: AnyEvent) => b.type === 'tool_result')
      expect(toolResults[0].content).toContain('hi')
      expect(toolResults[1].content).toContain('-old')
      expect(toolResults[1].content).toContain('+hi')
      expect(statuses).toEqual(['idle', 'running', 'needs-approval', 'running', 'your-turn'])
    } finally {
      for (const u of unsubs) u()
    }
  })

  it('answers a denied command with reject_once and never auto-allows when no handler is installed', async () => {
    const logFile = join(dir, 'agy-deny.log')
    process.env.FAKE_AGY_LOG = logFile
    writeScript({
      turns: [
        {
          match: 'nope',
          repeat: true,
          events: [
            {
              type: 'tool_call',
              name: 'run_command',
              args: { CommandLine: 'echo nope' },
              title: 'echo nope',
              onDeny: [{ type: 'text', text: 'Okay, skipped.' }]
            }
          ]
        }
      ]
    })

    const broker = new ApprovalBroker()
    const events: AnyEvent[] = []
    claudeManager.setIncomingHandlerFactory((paneId) => broker.handlerFor(paneId))
    const unsub = claudeManager.onEvent((paneId, ev) => {
      if (paneId === 'g-deny' || paneId === 'g-no-handler') events.push({ paneId, ...(ev as AnyEvent) })
    })

    try {
      expect(claudeManager.start({ paneId: 'g-deny', cwd: dir, provider: 'google' })).toEqual({ ok: true })
      claudeManager.send('g-deny', [{ type: 'text', text: 'nope' }], 'u1')

      await expect.poll(() => broker.list().length, { timeout: 5000 }).toBe(1)
      broker.respond(broker.list()[0].requestId, { behavior: 'deny', message: 'no', interrupt: false })

      await expect
        .poll(() => events.some((e) => e.paneId === 'g-deny' && e.type === 'result'), { timeout: 5000 })
        .toBe(true)

      const logged = readFileSync(logFile, 'utf-8')
        .split('\n')
        .filter(Boolean)
        .map((l) => JSON.parse(l))
      const permReply = logged.find((e) => e.kind === 'received' && e.line?.result?.outcome?.outcome === 'selected')
      expect(permReply?.line.result.outcome.optionId).toBe('deny')

      // Without any incoming handler, nothing is auto-allowed: the session rejects it safely.
      claudeManager.setIncomingHandlerFactory(null)
      expect(claudeManager.start({ paneId: 'g-no-handler', cwd: dir, provider: 'google' })).toEqual({ ok: true })
      claudeManager.send('g-no-handler', [{ type: 'text', text: 'nope' }], 'u2')
      await expect
        .poll(() => events.some((e) => e.paneId === 'g-no-handler' && e.type === 'result'), { timeout: 5000 })
        .toBe(true)
      const noHandlerToolResult = events
        .filter((e) => e.paneId === 'g-no-handler' && e.type === 'user')
        .flatMap((e) => e.message.content)
        .find((b: AnyEvent) => b.type === 'tool_result')
      expect(noHandlerToolResult?.is_error).toBe(true)
    } finally {
      unsub()
    }
  })

  it('cancels an open approval and removes it from the inbox on Stop (interrupt)', async () => {
    writeScript({
      turns: [
        {
          match: 'wait-perm',
          events: [
            {
              type: 'tool_call',
              name: 'run_command',
              args: { CommandLine: 'echo wait' },
              title: 'echo wait'
            }
          ]
        }
      ]
    })

    const broker = new ApprovalBroker()
    const events: AnyEvent[] = []
    claudeManager.setIncomingHandlerFactory((paneId) => broker.handlerFor(paneId))
    const unsub = claudeManager.onEvent((paneId, ev) => {
      if (paneId === 'g-cancel-perm') events.push(ev as AnyEvent)
    })
    try {
      expect(claudeManager.start({ paneId: 'g-cancel-perm', cwd: dir, provider: 'google' })).toEqual({ ok: true })
      claudeManager.send('g-cancel-perm', [{ type: 'text', text: 'wait-perm' }], 'u1')

      await expect.poll(() => broker.list().length, { timeout: 5000 }).toBe(1)
      claudeManager.interrupt('g-cancel-perm')

      await expect.poll(() => broker.list().length, { timeout: 5000 }).toBe(0)
      await expect.poll(() => events.some((e) => e.type === 'result'), { timeout: 5000 }).toBe(true)
    } finally {
      unsub()
    }
  })

  it('applies model, thinking level, and permission mode at start and mid-session, refuses bypass, and rejects unsupported controls', async () => {
    const logFile = join(dir, 'agy-ctrl.log')
    process.env.FAKE_AGY_LOG = logFile

    expect(
      claudeManager.start({
        paneId: 'g-ctrl',
        cwd: dir,
        provider: 'google',
        model: 'gemini-4-carbon',
        effort: 'medium',
        permissionMode: 'acceptEdits'
      })
    ).toEqual({ ok: true })

    await expect.poll(() => claudeManager.initOf('g-ctrl'), { timeout: 5000 }).not.toBeNull()
    const init = claudeManager.initOf('g-ctrl')!
    expect(init.models.map((m) => m.value)).toContain('gemini-4-neon')
    expect(init.models.map((m) => m.value)).toContain('claude-opus-5-5')

    const initialSettings = await claudeManager.control('g-ctrl', 'get_settings')
    expect(initialSettings).toEqual({
      ok: true,
      response: { applied: { model: 'gemini-4-carbon', effort: 'medium' } }
    })

    const switched = await claudeManager.control('g-ctrl', 'apply_flag_settings', {
      settings: { model: 'claude-opus-5-5', effortLevel: 'low' }
    })
    expect(switched).toEqual({
      ok: true,
      response: { applied: { model: 'claude-opus-5-5', effort: 'low' } }
    })

    const modePlan = await claudeManager.control('g-ctrl', 'set_permission_mode', { mode: 'plan' })
    expect(modePlan).toEqual({ ok: true, response: { mode: 'plan' } })

    const modeAuto = await claudeManager.control('g-ctrl', 'set_permission_mode', { mode: 'auto' })
    expect(modeAuto).toEqual({ ok: true, response: { mode: 'auto' } })

    const bypass = await claudeManager.control('g-ctrl', 'set_permission_mode', { mode: 'bypassPermissions' })
    expect(bypass.ok).toBe(false)
    if (!bypass.ok) expect(bypass.error).toMatch(/bypass|not supported/i)

    const unsupported = await claudeManager.control('g-ctrl', 'remote_control', { enabled: true })
    expect(unsupported.ok).toBe(false)
    if (!unsupported.ok) expect(unsupported.error).toMatch(/not supported/i)
  })

  it('resumes a Google session via session/resume with systemPrompt.append without replaying old turns, and sends pasted images as ACP image blocks', async () => {
    const logFile = join(dir, 'agy-resume-img.log')
    process.env.FAKE_AGY_LOG = logFile
    writeScript({
      turns: [
        {
          match: 'describe this',
          events: [{ type: 'text', text: 'I see the image.' }]
        }
      ]
    })

    const events: AnyEvent[] = []
    const unsub = claudeManager.onEvent((paneId, ev) => {
      if (paneId === 'g-resume') events.push(ev as AnyEvent)
    })
    try {
      expect(
        claudeManager.start({
          paneId: 'g-resume',
          cwd: dir,
          provider: 'google',
          resumeSessionId: 'resumed-acp-id-123',
          systemPromptAppend: 'USER_RULE\nWORKSPACE_RULE'
        })
      ).toEqual({ ok: true })

      await expect
        .poll(() => events.some((e) => e.type === 'system' && e.subtype === 'init'), { timeout: 5000 })
        .toBe(true)

      // No old messages replayed before the user sends a prompt.
      expect(events.filter((e) => e.type === 'assistant')).toEqual([])
      const initEv = events.find((e) => e.type === 'system' && e.subtype === 'init')
      expect(initEv?.session_id).toBe('resumed-acp-id-123')

      claudeManager.send(
        'g-resume',
        [
          { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'iVBORw0KGgo=' } },
          { type: 'text', text: 'describe this' }
        ],
        'u-img'
      )

      await expect.poll(() => events.some((e) => e.type === 'result'), { timeout: 5000 }).toBe(true)

      const logged = readFileSync(logFile, 'utf-8')
        .split('\n')
        .filter(Boolean)
        .map((l) => JSON.parse(l))

      const resumeReq = logged.find((e) => e.kind === 'received' && e.line?.method === 'session/resume')
      expect(resumeReq?.line.params.sessionId).toBe('resumed-acp-id-123')
      expect(resumeReq?.line.params._meta).toEqual({
        antigravity: { systemPrompt: { append: 'USER_RULE\nWORKSPACE_RULE' } }
      })
      expect(logged.some((e) => e.kind === 'received' && e.line?.method === 'session/new')).toBe(false)

      const promptReq = logged.find((e) => e.kind === 'received' && e.line?.method === 'session/prompt')
      expect(promptReq?.line.params.prompt).toEqual([
        { type: 'image', data: 'iVBORw0KGgo=', mimeType: 'image/png' },
        { type: 'text', text: 'describe this' }
      ])
    } finally {
      unsub()
    }
  })

  it('reports a failed resume with resume_failed so the UI can offer a fresh session', async () => {
    writeScript({ failResumeIds: ['missing-session-id'] })
    const events: AnyEvent[] = []
    const unsub = claudeManager.onEvent((paneId, ev) => {
      if (paneId === 'g-bad-resume') events.push(ev as AnyEvent)
    })
    try {
      expect(
        claudeManager.start({
          paneId: 'g-bad-resume',
          cwd: dir,
          provider: 'google',
          resumeSessionId: 'missing-session-id'
        })
      ).toEqual({ ok: true })

      await expect
        .poll(() => events.some((e) => e.type === 'result' && e.is_error === true), { timeout: 5000 })
        .toBe(true)
      const err = events.find((e) => e.type === 'result' && e.is_error === true)
      expect(err?.subtype).toBe('resume_failed')
      expect(String(err?.result)).toMatch(/resume/i)
      expect(String(err?.result)).toMatch(/fresh/i)
    } finally {
      unsub()
    }
  })
})
