import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

const ENTRY = join(__dirname, 'fake-agy.mjs')
const FIXTURES = join(__dirname, '..', '..', 'src', 'main', 'agy', 'fixtures')

type Msg = Record<string, any>

class FakeAgy {
  readonly messages: Msg[] = []
  private buf = ''
  private waiters: Array<{ match: (m: Msg) => boolean; resolve: (m: Msg) => void }> = []
  private readonly child: ChildProcess
  readonly logFile: string
  readonly cwd: string
  private nextId = 1
  exited: Promise<number | null>

  constructor(dir: string, args: string[], env: Record<string, string>) {
    this.cwd = dir
    this.logFile = join(dir, 'fake-agy.log')
    this.child = spawn(process.execPath, [ENTRY, ...args], {
      cwd: dir,
      env: { ...process.env, FAKE_AGY_LOG: this.logFile, ...env },
      stdio: ['pipe', 'pipe', 'pipe']
    })
    this.exited = new Promise((resolve) => this.child.on('exit', resolve))
    this.child.stdout!.setEncoding('utf-8')
    this.child.stdout!.on('data', (chunk: string) => {
      this.buf += chunk
      let idx: number
      while ((idx = this.buf.indexOf('\n')) !== -1) {
        const text = this.buf.slice(0, idx).trim()
        this.buf = this.buf.slice(idx + 1)
        if (text) this.push(JSON.parse(text))
      }
    })
  }

  private push(msg: Msg): void {
    this.messages.push(msg)
    for (const w of [...this.waiters]) {
      if (w.match(msg)) {
        this.waiters.splice(this.waiters.indexOf(w), 1)
        w.resolve(msg)
      }
    }
  }

  next(match: (m: Msg) => boolean, from = 0): Promise<Msg> {
    const seen = this.messages.slice(from).find(match)
    if (seen) return Promise.resolve(seen)
    return new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error('timed out; got ' + JSON.stringify(this.messages.slice(from)))),
        5000
      )
      this.waiters.push({ match, resolve: (m) => (clearTimeout(timer), resolve(m)) })
    })
  }

  send(msg: Msg): void {
    this.child.stdin!.write(JSON.stringify({ jsonrpc: '2.0', ...msg }) + '\n')
  }

  request(method: string, params: Msg = {}): { id: number; response: Promise<Msg> } {
    const id = this.nextId++
    const from = this.messages.length
    this.send({ id, method, params })
    return { id, response: this.next((m) => m.id === id && ('result' in m || 'error' in m), from) }
  }

  notify(method: string, params: Msg = {}): void {
    this.send({ method, params })
  }

  reply(id: string | number, result: Msg): void {
    this.send({ id, result })
  }

  log(): Msg[] {
    return readFileSync(this.logFile, 'utf-8')
      .split('\n')
      .filter(Boolean)
      .map((l) => JSON.parse(l))
  }

  closeInput(): void {
    this.child.stdin!.end()
  }

  kill(): void {
    this.child.kill()
  }
}

let dirs: string[] = []
let fakes: FakeAgy[] = []

function startAcp(
  script?: unknown,
  args: string[] = ['acp'],
  extraEnv: Record<string, string> = {}
): FakeAgy {
  const dir = mkdtempSync(join(tmpdir(), 'fake-agy-'))
  dirs.push(dir)
  const env: Record<string, string> = { ...extraEnv }
  if (script !== undefined) {
    env.FAKE_AGY_SCRIPT = join(dir, 'script.json')
    writeFileSync(env.FAKE_AGY_SCRIPT, JSON.stringify(script))
  }
  const fake = new FakeAgy(dir, args, env)
  fakes.push(fake)
  return fake
}

function runCli(args: string[], script?: unknown, extraEnv: Record<string, string> = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'fake-agy-cli-'))
  dirs.push(dir)
  const env: NodeJS.ProcessEnv = { ...process.env, ...extraEnv }
  if (script !== undefined) {
    env.FAKE_AGY_SCRIPT = join(dir, 'script.json')
    writeFileSync(env.FAKE_AGY_SCRIPT, JSON.stringify(script))
  }
  return spawnSync(process.execPath, [ENTRY, ...args], { cwd: dir, env, encoding: 'utf-8' })
}

async function initAndNewSession(fake: FakeAgy, extraParams: Msg = {}): Promise<{ init: Msg; session: Msg }> {
  const init = await fake.request('initialize', {
    protocolVersion: 1,
    clientCapabilities: { fs: { readTextFile: false, writeTextFile: false } }
  }).response
  const session = await fake.request('session/new', {
    cwd: fake.cwd,
    mcpServers: [],
    ...extraParams
  }).response
  return { init, session }
}

afterEach(() => {
  for (const f of fakes) f.kill()
  fakes = []
  for (const d of dirs) {
    try {
      rmSync(d, { recursive: true, force: true })
    } catch {}
  }
  dirs = []
})

describe('fake-agy', () => {
  it('initializes, creates a session, streams a default text turn, and logs received requests', async () => {
    const fake = startAcp()
    const { init, session } = await initAndNewSession(fake, {
      _meta: { antigravity: { systemPrompt: { append: 'End with PINEAPPLE' } } }
    })

    expect(init.result.agentInfo.name).toBe('Antigravity ACP Server')
    expect(init.result.agentCapabilities._meta.antigravity.systemPrompt.append).toBe(true)
    expect(session.result.sessionId).toBeTruthy()
    expect(session.result.models.availableModels.length).toBeGreaterThan(0)
    expect(session.result.modes.availableModes.map((m: Msg) => m.id)).toEqual([
      'default',
      'accept-edits',
      'auto',
      'plan'
    ])

    const promptRes = await fake.request('session/prompt', {
      sessionId: session.result.sessionId,
      prompt: [{ type: 'text', text: 'hello' }]
    }).response

    expect(promptRes.result.stopReason).toBe('end_turn')
    const chunks = fake.messages
      .filter((m) => m.method === 'session/update' && m.params.update.sessionUpdate === 'agent_message_chunk')
      .map((m) => m.params.update.content.text)
      .join('')
    expect(chunks).toBe('Hello from the fake agy.')

    fake.closeInput()
    await fake.exited
    const entries = fake.log()
    expect(entries[0].kind).toBe('argv')
    const sessionNewLog = entries.find((e) => e.kind === 'received' && e.line?.method === 'session/new')
    expect(sessionNewLog?.line.params._meta.antigravity.systemPrompt.append).toBe('End with PINEAPPLE')
  })

  it('runs a full turn with a command permission request when allowed', async () => {
    const fake = startAcp({
      turns: [
        {
          match: 'echo hi',
          events: [
            { type: 'thought', text: 'I should run echo hi.' },
            {
              type: 'tool_call',
              name: 'run_command',
              args: { CommandLine: 'echo hi', WaitMsBeforeAsync: 5000, toolSummary: 'Echo hi' },
              title: 'echo hi',
              output: 'Command exited with code 0.\n\nCommand output:\nhi\r\n',
              exitCode: 0
            },
            { type: 'text', text: 'ok' }
          ]
        }
      ]
    })
    const { session } = await initAndNewSession(fake)
    const sessionId = session.result.sessionId

    const promptReq = fake.request('session/prompt', {
      sessionId,
      prompt: [{ type: 'text', text: 'Run echo hi' }]
    })

    const perm = await fake.next((m) => m.method === 'session/request_permission')
    expect(perm.params.sessionId).toBe(sessionId)
    expect(perm.params.toolCall.name).toBe('run_command')
    expect(perm.params.toolCall.status).toBe('pending')
    const allowOpt = perm.params.options.find((o: Msg) => o.kind === 'allow_once')
    expect(allowOpt).toBeDefined()

    fake.reply(perm.id, { outcome: { outcome: 'selected', optionId: allowOpt.optionId } })

    const res = await promptReq.response
    expect(res.result.stopReason).toBe('end_turn')

    const updates = fake.messages
      .filter((m) => m.method === 'session/update')
      .map((m) => m.params.update)

    expect(updates.some((u) => u.sessionUpdate === 'agent_thought_chunk')).toBe(true)
    const completed = updates.find(
      (u) => u.sessionUpdate === 'tool_call_update' && u.status === 'completed' && u.name === 'run_command'
    )
    expect(completed).toBeDefined()
    expect(completed.rawOutput.exit_code).toBe(0)
    expect(completed.content[0].content.text).toContain('hi')

    const text = updates
      .filter((u) => u.sessionUpdate === 'agent_message_chunk')
      .map((u) => u.content.text)
      .join('')
    expect(text).toBe('ok')

    const sentLog = fake.log().find((e) => e.kind === 'sent' && e.line?.method === 'session/request_permission')
    expect(sentLog).toBeDefined()
  })

  it('handles a denied command permission request and runs onDeny events', async () => {
    const fake = startAcp({
      turns: [
        {
          match: 'echo nope',
          events: [
            {
              type: 'tool_call',
              name: 'run_command',
              args: { CommandLine: 'echo nope', WaitMsBeforeAsync: 5000, toolSummary: 'Echo nope' },
              title: 'echo nope',
              onDeny: [{ type: 'text', text: 'Understood, skipping it.' }]
            },
            { type: 'text', text: 'This should not run after deny.' }
          ]
        }
      ]
    })
    const { session } = await initAndNewSession(fake)
    const promptReq = fake.request('session/prompt', {
      sessionId: session.result.sessionId,
      prompt: [{ type: 'text', text: 'Run echo nope' }]
    })

    const perm = await fake.next((m) => m.method === 'session/request_permission')
    const denyOpt = perm.params.options.find((o: Msg) => o.kind === 'reject_once')
    expect(denyOpt).toBeDefined()
    fake.reply(perm.id, { outcome: { outcome: 'selected', optionId: denyOpt.optionId } })

    const res = await promptReq.response
    expect(res.result.stopReason).toBe('end_turn')

    const updates = fake.messages
      .filter((m) => m.method === 'session/update')
      .map((m) => m.params.update)
    const failed = updates.find((u) => u.sessionUpdate === 'tool_call_update' && u.status === 'failed')
    expect(failed).toBeDefined()
    expect(failed.content[0].content.text).toContain('user denied permission')

    const text = updates
      .filter((u) => u.sessionUpdate === 'agent_message_chunk')
      .map((u) => u.content.text)
      .join('')
    expect(text).toBe('Understood, skipping it.')
  })

  it('runs write_file without asking by default and emits a diff update with cwd substitution', async () => {
    const fake = startAcp({
      turns: [
        {
          match: 'create',
          events: [
            {
              type: 'tool_call',
              name: 'write_file',
              args: { Path: '{cwd}{sep}hello.txt', Content: 'hi', Overwrite: true },
              diff: { path: '{cwd}{sep}hello.txt', newText: 'hi' }
            },
            { type: 'text', text: 'Created.' }
          ]
        }
      ]
    })
    const { session } = await initAndNewSession(fake)
    const res = await fake.request('session/prompt', {
      sessionId: session.result.sessionId,
      prompt: [{ type: 'text', text: 'create hello.txt' }]
    }).response

    expect(res.result.stopReason).toBe('end_turn')
    expect(fake.messages.some((m) => m.method === 'session/request_permission')).toBe(false)
    const completed = fake.messages
      .filter((m) => m.method === 'session/update')
      .map((m) => m.params.update)
      .find((u) => u.sessionUpdate === 'tool_call_update' && u.status === 'completed')
    expect(completed.content[0].type).toBe('diff')
    expect(completed.content[0].path).toContain('hello.txt')
    expect(completed.content[0].newText).toBe('hi')
  })

  it('cancels a slow turn via session/cancel and allows a follow-up turn', async () => {
    const fake = startAcp({
      turns: [
        {
          match: 'slow',
          events: [
            { type: 'thought', text: 'Starting long essay.' },
            { type: 'wait', ms: 5000 },
            { type: 'text', text: 'Should never arrive.' }
          ]
        },
        {
          match: 'next',
          events: [{ type: 'text', text: 'Still alive.' }]
        }
      ]
    })
    const { session } = await initAndNewSession(fake)
    const sessionId = session.result.sessionId

    const slowReq = fake.request('session/prompt', {
      sessionId,
      prompt: [{ type: 'text', text: 'slow essay' }]
    })
    await fake.next((m) => m.method === 'session/update' && m.params.update.sessionUpdate === 'agent_thought_chunk')
    fake.notify('session/cancel', { sessionId })

    const cancelled = await slowReq.response
    expect(cancelled.result.stopReason).toBe('cancelled')

    const nextFrom = fake.messages.length
    const followUp = await fake.request('session/prompt', {
      sessionId,
      prompt: [{ type: 'text', text: 'next prompt' }]
    }).response
    expect(followUp.result.stopReason).toBe('end_turn')
    const replyText = fake.messages
      .slice(nextFrom)
      .filter((m) => m.method === 'session/update' && m.params.update.sessionUpdate === 'agent_message_chunk')
      .map((m) => m.params.update.content.text)
      .join('')
    expect(replyText).toBe('Still alive.')
  })

  it('cancels a pending permission request cleanly via session/cancel', async () => {
    const fake = startAcp({
      turns: [
        {
          match: 'cancel-perm',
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
    const { session } = await initAndNewSession(fake)
    const sessionId = session.result.sessionId

    const req = fake.request('session/prompt', {
      sessionId,
      prompt: [{ type: 'text', text: 'cancel-perm' }]
    })
    await fake.next((m) => m.method === 'session/request_permission')
    fake.notify('session/cancel', { sessionId })

    const res = await req.response
    expect(res.result.stopReason).toBe('cancelled')
    const failed = fake.messages
      .filter((m) => m.method === 'session/update')
      .map((m) => m.params.update)
      .find((u) => u.sessionUpdate === 'tool_call_update' && u.status === 'failed')
    expect(failed).toBeDefined()
  })

  it('supports session/resume and returns the recorded error for missing sessions', async () => {
    const fake = startAcp({ failResumeIds: ['missing-session-id'] })
    await fake.request('initialize', { protocolVersion: 1, clientCapabilities: {} }).response

    const bad = await fake.request('session/resume', {
      sessionId: 'missing-session-id',
      cwd: fake.cwd,
      mcpServers: []
    }).response
    expect(bad.error.code).toBe(-32603)
    expect(bad.error.message).toContain('Failed to read session')

    const good = await fake.request('session/resume', {
      sessionId: '11111111-1111-4111-8111-111111111111',
      cwd: fake.cwd,
      mcpServers: []
    }).response
    expect(good.result.sessionId).toBe('11111111-1111-4111-8111-111111111111')
    expect(good.result.configOptions.length).toBeGreaterThan(0)
  })

  it('handles set_config_option, set_mode, set_model, and returns -32602 for unknown models', async () => {
    const fake = startAcp()
    const { session } = await initAndNewSession(fake)
    const sessionId = session.result.sessionId

    const setModelCfg = await fake.request('session/set_config_option', {
      sessionId,
      configId: 'model',
      value: 'gemini-4-carbon'
    }).response
    const modelOpt = setModelCfg.result.configOptions.find((c: Msg) => c.id === 'model')
    const thoughtOpt = setModelCfg.result.configOptions.find((c: Msg) => c.id === 'thought_level')
    expect(modelOpt.currentValue).toBe('gemini-4-carbon')
    expect(thoughtOpt.options.map((o: Msg) => o.value)).toEqual(['low', 'medium', 'high'])

    const setMode = await fake.request('session/set_mode', {
      sessionId,
      modeId: 'accept-edits'
    }).response
    expect(setMode.result).toEqual({})

    const badModel = await fake.request('session/set_model', {
      sessionId,
      modelId: 'no-such-model'
    }).response
    expect(badModel.error.code).toBe(-32602)
    expect(badModel.error.message).toBe('Unknown model ID: no-such-model')
  })

  it('answers usage --json and login --status, and respects FAKE_AGY_SIGNED_OUT', async () => {
    const usage = runCli(['usage', '--json'])
    expect(usage.status).toBe(0)
    const parsed = JSON.parse(usage.stdout)
    expect(parsed.command.name).toBe('usage')
    expect(parsed.command.data.groups.map((g: Msg) => g.name)).toEqual([
      'Gemini Models',
      'Claude and GPT models'
    ])

    const loginOk = runCli(['login', '--status'])
    expect(loginOk.status).toBe(0)
    expect(loginOk.stdout).toContain('Signed in as someone@example.com')

    const loginOut = runCli(['login', '--status'], undefined, { FAKE_AGY_SIGNED_OUT: '1' })
    expect(loginOut.status).toBe(1)

    const usageOut = runCli(['usage', '--json'], undefined, { FAKE_AGY_SIGNED_OUT: '1' })
    expect(usageOut.status).toBe(1)

    const fakeOut = startAcp(undefined, ['acp'], { FAKE_AGY_SIGNED_OUT: '1' })
    const { session } = await initAndNewSession(fakeOut)
    expect(session.error).toBeDefined()
    expect(session.error.message.toLowerCase()).toContain('signed in')

    const loginRunOk = runCli(['login'])
    expect(loginRunOk.status).toBe(0)

    const loginRunFail = runCli(['login'], undefined, { FAKE_AGY_LOGIN_FAIL: 'browser closed' })
    expect(loginRunFail.status).toBe(1)
    expect(loginRunFail.stderr).toContain('browser closed')
  })

  it('plays the ready approval.json and basic.json scripts', async () => {
    const basic = startAcp(undefined, ['acp'], {
      FAKE_AGY_SCRIPT: join(__dirname, 'scripts', 'basic.json')
    })
    const { session: s1 } = await initAndNewSession(basic)
    const r1 = await basic.request('session/prompt', {
      sessionId: s1.result.sessionId,
      prompt: [{ type: 'text', text: 'think about this' }]
    }).response
    expect(r1.result.stopReason).toBe('end_turn')
    expect(
      basic.messages.some(
        (m) => m.method === 'session/update' && m.params.update.sessionUpdate === 'agent_thought_chunk'
      )
    ).toBe(true)

    const approval = startAcp(undefined, ['acp'], {
      FAKE_AGY_SCRIPT: join(__dirname, 'scripts', 'approval.json')
    })
    const { session: s2 } = await initAndNewSession(approval)
    const req = approval.request('session/prompt', {
      sessionId: s2.result.sessionId,
      prompt: [{ type: 'text', text: 'run it' }]
    })
    const perm = await approval.next((m) => m.method === 'session/request_permission')
    approval.reply(perm.id, { outcome: { outcome: 'selected', optionId: 'allow' } })
    const r2 = await req.response
    expect(r2.result.stopReason).toBe('end_turn')
  })

  it('keeps recordings free of real email addresses, personal paths, or tokens', () => {
    const files = readdirSync(FIXTURES)
    expect(files.length).toBeGreaterThanOrEqual(10)
    for (const file of files) {
      const text = readFileSync(join(FIXTURES, file), 'utf-8')
      expect(text, file).not.toMatch(/remmold|andreas|gmail\.com|ya29\.|Bearer\s+[A-Za-z0-9._-]{10,}/i)
      const emails = text.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) ?? []
      for (const email of emails) {
        expect(email, file).toBe('someone@example.com')
      }
    }
  })
})
