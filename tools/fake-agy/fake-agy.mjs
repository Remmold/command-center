#!/usr/bin/env node
import { appendFileSync, readFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { dirname, join, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const FIXTURES = join(HERE, '..', '..', 'src', 'main', 'agy', 'fixtures')

const readJson = (path) => JSON.parse(readFileSync(path, 'utf-8'))
const readLines = (path) =>
  readFileSync(path, 'utf-8')
    .split('\n')
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l))
const clone = (value) => structuredClone(value)

const recorded = {
  initialize: readJson(join(FIXTURES, 'initialize-reply.json')).result,
  sessionNew: readJson(join(FIXTURES, 'session-new-reply.json')).result,
  usage: readJson(join(FIXTURES, 'usage-reply.json')),
  loginStatus: readJson(join(FIXTURES, 'login-status-reply.json')),
  badModelError: readJson(join(FIXTURES, 'error-bad-model.json')).error,
  turnText: readLines(join(FIXTURES, 'turn-text.jsonl'))
    .filter((e) => e.direction === 'cli')
    .map((e) => e.line),
  resume: readLines(join(FIXTURES, 'session-resume.jsonl'))
    .filter((e) => e.direction === 'cli')
    .map((e) => e.line),
  cmdAllowed: readLines(join(FIXTURES, 'turn-command-allowed.jsonl'))
    .filter((e) => e.direction === 'cli')
    .map((e) => e.line),
  cmdDenied: readLines(join(FIXTURES, 'turn-command-denied.jsonl'))
    .filter((e) => e.direction === 'cli')
    .map((e) => e.line),
  cancelled: readLines(join(FIXTURES, 'turn-cancelled.jsonl'))
    .filter((e) => e.direction === 'cli')
    .map((e) => e.line),
  writeFile: readLines(join(FIXTURES, 'turn-write-file.jsonl'))
    .filter((e) => e.direction === 'cli')
    .map((e) => e.line),
  controls: readLines(join(FIXTURES, 'control-replies.jsonl'))
    .filter((e) => e.direction === 'cli')
    .map((e) => e.line)
}

function findLine(list, match, label) {
  const hit = list.find(match)
  if (!hit) throw new Error(`fake-agy: fixture line missing (${label})`)
  return clone(hit)
}

const isUpdate = (kind, extra = () => true) => (l) =>
  l.method === 'session/update' && l.params?.update?.sessionUpdate === kind && extra(l.params.update)

const template = {
  availableCommands: findLine(recorded.turnText, isUpdate('available_commands_update'), 'available_commands'),
  usageZero: findLine(recorded.turnText, isUpdate('usage_update', (u) => u.used === 0), 'usage_zero'),
  usageTurn: findLine(recorded.turnText, isUpdate('usage_update', (u) => u.used > 0), 'usage_turn'),
  sessionInfo: findLine(recorded.turnText, isUpdate('session_info_update'), 'session_info'),
  messageChunk: findLine(recorded.turnText, isUpdate('agent_message_chunk'), 'message_chunk'),
  thoughtChunk: findLine(recorded.resume, isUpdate('agent_thought_chunk'), 'thought_chunk'),
  promptEnd: findLine(recorded.turnText, (l) => l.result?.stopReason === 'end_turn', 'prompt_end'),
  promptCancelled: findLine(recorded.cancelled, (l) => l.result?.stopReason === 'cancelled', 'prompt_cancelled'),
  resumeError: findLine(recorded.resume, (l) => Boolean(l.error), 'resume_error').error,
  cmdCall: findLine(recorded.cmdAllowed, isUpdate('tool_call'), 'cmd_call'),
  cmdPending: findLine(recorded.cmdAllowed, isUpdate('tool_call_update', (u) => u.status === 'pending'), 'cmd_pending'),
  cmdPerm: findLine(recorded.cmdAllowed, (l) => l.method === 'session/request_permission', 'cmd_perm'),
  cmdInProgress: findLine(
    recorded.cmdAllowed,
    isUpdate('tool_call_update', (u) => u.status === 'in_progress'),
    'cmd_in_progress'
  ),
  cmdCompleted: findLine(
    recorded.cmdAllowed,
    isUpdate('tool_call_update', (u) => u.status === 'completed'),
    'cmd_completed'
  ),
  cmdDenied: findLine(recorded.cmdDenied, isUpdate('tool_call_update', (u) => u.status === 'failed'), 'cmd_denied'),
  cmdCancelled: findLine(
    recorded.cancelled,
    isUpdate('tool_call_update', (u) => u.status === 'failed'),
    'cmd_cancelled'
  ),
  writeCall: findLine(recorded.writeFile, isUpdate('tool_call'), 'write_call'),
  writeCompleted: findLine(
    recorded.writeFile,
    isUpdate('tool_call_update', (u) => u.status === 'completed'),
    'write_completed'
  ),
  configOptionUpdate: findLine(recorded.controls, isUpdate('config_option_update'), 'config_option_update'),
  currentModeUpdate: findLine(recorded.controls, isUpdate('current_mode_update'), 'current_mode_update')
}

const ALL_THOUGHT_OPTIONS = clone(
  recorded.sessionNew.configOptions.find((c) => c.id === 'thought_level').options
)

const argv = process.argv.slice(2)
const cwd = process.cwd()
const logPath = process.env.FAKE_AGY_LOG
const scriptPath = process.env.FAKE_AGY_SCRIPT
const script = scriptPath ? readJson(scriptPath) : {}
const signedOut = process.env.FAKE_AGY_SIGNED_OUT === '1' || script.signedOut === true
const skipPermissions = argv.includes('--dangerously-skip-permissions')

function log(kind, data) {
  if (!logPath) return
  appendFileSync(logPath, JSON.stringify({ t: new Date().toISOString(), kind, ...data }) + '\n')
}

log('argv', { argv, cwd })

function substitute(value) {
  if (typeof value === 'string') return value.replaceAll('{cwd}', cwd).replaceAll('{sep}', sep)
  if (Array.isArray(value)) return value.map(substitute)
  if (value && typeof value === 'object') {
    const out = {}
    for (const [k, v] of Object.entries(value)) out[k] = substitute(v)
    return out
  }
  return value
}

// --- Non-ACP subcommands: usage and login ---
const subcommand = argv.find((a) => !a.startsWith('-'))

if (subcommand === 'usage') {
  if (signedOut) {
    process.stderr.write('Not signed in. Run `agy login` to authenticate.\n')
    process.exit(1)
  }
  if (script.usageError) {
    process.stderr.write(String(script.usageError) + '\n')
    process.exit(1)
  }
  if (typeof script.usage === 'string') {
    process.stdout.write(script.usage)
    process.exit(0)
  }
  const payload = script.usage ? script.usage : clone(recorded.usage)
  process.stdout.write(JSON.stringify(payload) + '\n')
  process.exit(0)
}

if (subcommand === 'login') {
  if (argv.includes('--status')) {
    if (signedOut) {
      process.stderr.write('Not signed in.\n')
      process.exit(1)
    }
    process.stdout.write(recorded.loginStatus.stdout)
    process.exit(recorded.loginStatus.exitCode)
  }
  const loginFail = process.env.FAKE_AGY_LOGIN_FAIL || script.loginError
  const finishLogin = () => {
    if (loginFail) {
      process.stderr.write(String(loginFail) + '\n')
      process.exit(1)
    }
    process.stdout.write(recorded.loginStatus.stdout)
    process.exit(0)
  }
  if (script.loginDelayMs) setTimeout(finishLogin, script.loginDelayMs)
  else finishLogin()
} else {
  runAcp()
}

// --- ACP JSON-RPC stdio server ---
function runAcp() {
  const sessions = new Map()
  const pendingPerms = new Map()
  const playedTurns = new Set()
  let nextPermId = 1
  let nextCallSeq = 1
  let stepSeq = 1

  const writeLine = (obj) => {
    process.stdout.write(JSON.stringify(obj) + '\n')
  }

  const sendResult = (id, result) => writeLine({ jsonrpc: '2.0', result, id })
  const sendError = (id, code, message) => writeLine({ jsonrpc: '2.0', error: { code, message }, id })
  const sendUpdate = (sessionId, update) =>
    writeLine({ jsonrpc: '2.0', method: 'session/update', params: { sessionId, update } })

  function thoughtOptionsFor(modelValue) {
    const prefix = `${modelValue}-`
    const supported = new Set(
      recorded.sessionNew.models.availableModels
        .filter((m) => m.modelId.startsWith(prefix))
        .map((m) => m.modelId.slice(prefix.length))
    )
    if (supported.size === 0) return clone(ALL_THOUGHT_OPTIONS)
    return ALL_THOUGHT_OPTIONS.filter((o) => supported.has(o.value)).map(clone)
  }

  function buildConfigOptions(state) {
    const opts = clone(recorded.sessionNew.configOptions)
    for (const opt of opts) {
      if (opt.id === 'model') opt.currentValue = state.model
      if (opt.id === 'thought_level') {
        opt.options = thoughtOptionsFor(state.model)
        if (!opt.options.some((o) => o.value === state.thoughtLevel)) {
          state.thoughtLevel = opt.options.find((o) => o.value === 'high')?.value ?? opt.options[0].value
        }
        opt.currentValue = state.thoughtLevel
      }
      if (opt.id === 'mode') opt.currentValue = state.mode
    }
    return opts
  }

  function resolveModelId(state) {
    const combined = `${state.model}-${state.thoughtLevel}`
    if (recorded.sessionNew.models.availableModels.some((m) => m.modelId === combined)) return combined
    return state.model
  }

  function makeSessionState(sessionId) {
    const state = {
      sessionId,
      model: 'gemini-4-neon',
      thoughtLevel: 'high',
      mode: 'default',
      hadTurn: false,
      activeTurn: null
    }
    sessions.set(sessionId, state)
    return state
  }

  function buildSessionReply(state) {
    const reply = clone(recorded.sessionNew)
    reply.sessionId = state.sessionId
    reply.models.currentModelId = resolveModelId(state)
    reply.modes.currentModeId = state.mode
    reply.configOptions = buildConfigOptions(state)
    return reply
  }

  function extractPromptText(promptBlocks) {
    if (!Array.isArray(promptBlocks)) return ''
    return promptBlocks
      .filter((b) => b?.type === 'text' && typeof b.text === 'string')
      .map((b) => b.text)
      .join('\n')
  }

  function pickTurn(promptText) {
    const turns = Array.isArray(script.turns) ? script.turns : []
    for (let i = 0; i < turns.length; i++) {
      const t = turns[i]
      if (!t.repeat && playedTurns.has(i)) continue
      const re = new RegExp(t.match ?? '', t.flags ?? '')
      if (re.test(promptText)) {
        if (!t.repeat) playedTurns.add(i)
        return t
      }
    }
    return {
      events: [{ type: 'text', text: script.defaultReply ?? 'Hello from the fake agy.' }]
    }
  }

  function chunkWords(text) {
    const words = text.split(/(?<=\s)/)
    const chunks = []
    for (let i = 0; i < words.length; i += 3) chunks.push(words.slice(i, i + 3).join(''))
    return chunks.length > 0 ? chunks : ['']
  }

  function cancellableWait(ms, turn) {
    if (!ms || ms <= 0) return Promise.resolve(!turn.cancelled)
    if (turn.cancelled) return Promise.resolve(false)
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        turn.onCancel.delete(cancel)
        resolve(true)
      }, ms)
      const cancel = () => {
        clearTimeout(timer)
        resolve(false)
      }
      turn.onCancel.add(cancel)
    })
  }

  function requestPermission(sessionId, toolCall, turn) {
    const permId = String(nextPermId++)
    const msg = clone(template.cmdPerm)
    msg.id = permId
    msg.params.sessionId = sessionId
    msg.params.toolCall = clone(toolCall)
    log('sent', { line: msg })
    writeLine(msg)

    return new Promise((resolve) => {
      const cancel = () => {
        pendingPerms.delete(permId)
        resolve({ cancelled: true })
      }
      turn.onCancel.add(cancel)
      pendingPerms.set(permId, (reply) => {
        turn.onCancel.delete(cancel)
        pendingPerms.delete(permId)
        resolve({ cancelled: false, reply })
      })
    })
  }

  function buildToolUpdate(base, fields) {
    const u = clone(base.params.update)
    return { ...u, ...fields }
  }

  async function runEvents(state, events, turn, turnDeltaDelayMs) {
    for (const rawEv of events) {
      if (turn.cancelled) return { cancelled: true }
      const ev = substitute(rawEv)
      if (ev.delayMs && !(await cancellableWait(ev.delayMs, turn))) return { cancelled: true }

      if (ev.type === 'wait') {
        if (!(await cancellableWait(ev.ms ?? 0, turn))) return { cancelled: true }
        continue
      }

      if (ev.type === 'raw') {
        writeLine(ev.line)
        continue
      }

      if (ev.type === 'error') {
        return { error: { code: ev.code ?? -32603, message: ev.message ?? 'Fake agy error' } }
      }

      if (ev.type === 'thought') {
        const messageId = `step-${stepSeq++}`
        const deltas = Array.isArray(ev.deltas) ? ev.deltas : chunkWords(ev.text ?? '')
        const delay = ev.deltaDelayMs ?? turnDeltaDelayMs ?? 0
        for (const chunk of deltas) {
          if (turn.cancelled) return { cancelled: true }
          const u = clone(template.thoughtChunk.params.update)
          u.content = { type: 'text', text: chunk }
          u.messageId = messageId
          sendUpdate(state.sessionId, u)
          if (delay > 0 && !(await cancellableWait(delay, turn))) return { cancelled: true }
        }
        continue
      }

      if (ev.type === 'text') {
        const messageId = `step-${stepSeq++}`
        const deltas = Array.isArray(ev.deltas) ? ev.deltas : chunkWords(ev.text ?? '')
        const delay = ev.deltaDelayMs ?? turnDeltaDelayMs ?? 0
        for (const chunk of deltas) {
          if (turn.cancelled) return { cancelled: true }
          const u = clone(template.messageChunk.params.update)
          u.content = { type: 'text', text: chunk }
          u.messageId = messageId
          sendUpdate(state.sessionId, u)
          if (delay > 0 && !(await cancellableWait(delay, turn))) return { cancelled: true }
        }
        continue
      }

      if (ev.type === 'tool_call') {
        const name = ev.name ?? 'run_command'
        const isEdit = name === 'write_file' || name === 'edit_file'
        const callId = ev.toolCallId ?? `call_fake_${nextCallSeq++}`
        const args = ev.args ?? {}
        const kind = ev.kind ?? (isEdit ? 'edit' : name === 'read_file' ? 'read' : 'execute')
        const title = ev.title ?? args.CommandLine ?? args.Path ?? name
        const baseCall = isEdit ? template.writeCall : template.cmdCall

        const startUpdate = buildToolUpdate(baseCall, {
          sessionUpdate: 'tool_call',
          toolCallId: callId,
          name,
          args,
          rawInput: args,
          status: 'in_progress',
          kind,
          title,
          ...(isEdit && args.Path ? { locations: [{ path: args.Path }] } : {})
        })
        if (!isEdit) delete startUpdate.locations
        sendUpdate(state.sessionId, startUpdate)

        const needsApproval =
          ev.approval !== undefined ? Boolean(ev.approval) : name === 'run_command' && !skipPermissions

        if (needsApproval) {
          const pendingUpdate = buildToolUpdate(template.cmdPending, {
            toolCallId: callId,
            name,
            args,
            rawInput: args,
            status: 'pending',
            kind,
            title
          })
          sendUpdate(state.sessionId, pendingUpdate)

          const permToolCall = { ...startUpdate, status: 'pending' }
          const decision = await requestPermission(state.sessionId, permToolCall, turn)

          const resumeUpdate = buildToolUpdate(template.cmdInProgress, {
            toolCallId: callId,
            name,
            args,
            rawInput: args,
            status: 'in_progress',
            kind,
            title
          })
          sendUpdate(state.sessionId, resumeUpdate)

          if (decision.cancelled || turn.cancelled) {
            const failedCancel = buildToolUpdate(template.cmdCancelled, {
              toolCallId: callId,
              name,
              args,
              rawInput: args,
              status: 'failed',
              kind,
              title
            })
            sendUpdate(state.sessionId, failedCancel)
            return { cancelled: true }
          }

          const outcome = decision.reply?.result?.outcome
          const allowed = outcome?.outcome === 'selected' && outcome?.optionId === 'allow'
          if (!allowed) {
            const cmdLabel = args.CommandLine ?? title
            const denyMsg =
              ev.denyMessage ??
              `permission check failed for unsandboxed "${cmdLabel}": user denied permission to run command:\n${cmdLabel}\nDo not attempt to circumvent this denial by rephrasing the command, using alternative tools/scripts (e.g. python, sh, curl), or accessing the same target resource. Proceed without performing this action.`
            const deniedUpdate = buildToolUpdate(template.cmdDenied, {
              toolCallId: callId,
              name,
              args,
              rawInput: args,
              status: 'failed',
              kind,
              title,
              rawOutput: denyMsg,
              content: [{ type: 'content', content: { type: 'text', text: denyMsg } }]
            })
            sendUpdate(state.sessionId, deniedUpdate)
            if (Array.isArray(ev.onDeny)) {
              const sub = await runEvents(state, ev.onDeny, turn, turnDeltaDelayMs)
              if (sub.cancelled || sub.error) return sub
            }
            if (!ev.continueOnDeny) return { ended: true }
            continue
          }
        }

        if (ev.runMs && !(await cancellableWait(ev.runMs, turn))) {
          const failedCancel = buildToolUpdate(template.cmdCancelled, {
            toolCallId: callId,
            name,
            args,
            rawInput: args,
            status: 'failed',
            kind,
            title
          })
          sendUpdate(state.sessionId, failedCancel)
          return { cancelled: true }
        }

        if (ev.diff || isEdit) {
          const diffPath = ev.diff?.path ?? args.Path ?? join(cwd, 'file.txt')
          const diffObj = {
            type: 'diff',
            path: diffPath,
            ...(ev.diff?.oldText !== undefined ? { oldText: ev.diff.oldText } : {}),
            newText: ev.diff?.newText ?? args.Content ?? ''
          }
          const doneUpdate = buildToolUpdate(template.writeCompleted, {
            toolCallId: callId,
            name,
            args,
            rawInput: args,
            status: 'completed',
            kind,
            title,
            locations: [{ path: diffPath }],
            rawOutput: ev.rawOutput ?? {},
            content: [diffObj]
          })
          sendUpdate(state.sessionId, doneUpdate)
        } else {
          const outText = ev.output ?? ev.result ?? 'Command exited with code 0.\n\nCommand output:\n'
          const exitCode = ev.exitCode ?? 0
          const doneUpdate = buildToolUpdate(template.cmdCompleted, {
            toolCallId: callId,
            name,
            args,
            rawInput: args,
            status: 'completed',
            kind,
            title,
            rawOutput: ev.rawOutput ?? { output: outText, exit_code: exitCode },
            content: [{ type: 'content', content: { type: 'text', text: outText } }]
          })
          sendUpdate(state.sessionId, doneUpdate)
        }
      }
    }
    return { ended: true }
  }

  async function handlePrompt(id, params) {
    const sessionId = params?.sessionId
    const state = sessions.get(sessionId)
    if (!state) {
      sendError(id, -32602, `Unknown sessionId: ${sessionId}`)
      return
    }

    const promptText = extractPromptText(params.prompt)
    const turnSpec = pickTurn(promptText)
    const turn = { cancelled: false, onCancel: new Set() }
    state.activeTurn = turn

    if (!state.hadTurn) {
      state.hadTurn = true
      sendUpdate(sessionId, clone(template.availableCommands.params.update))
      sendUpdate(sessionId, clone(template.usageZero.params.update))
      const info = clone(template.sessionInfo.params.update)
      const derivedTitle = promptText.trim().split(/\s+/).slice(0, 5).join(' ')
      info.title = turnSpec.title ?? (derivedTitle || 'New session')
      sendUpdate(sessionId, info)
    }

    const outcome = await runEvents(state, turnSpec.events ?? [], turn, turnSpec.deltaDelayMs ?? 0)
    state.activeTurn = null

    if (outcome.error) {
      sendError(id, outcome.error.code, outcome.error.message)
      return
    }

    sendUpdate(sessionId, clone(template.usageTurn.params.update))
    const endResult = clone(
      outcome.cancelled || turn.cancelled ? template.promptCancelled.result : template.promptEnd.result
    )
    sendResult(id, endResult)
  }

  function handleMessage(msg) {
    // Response from host to a server-initiated request (e.g. session/request_permission)
    if (!msg.method && msg.id !== undefined) {
      const resolver = pendingPerms.get(String(msg.id))
      if (resolver) resolver(msg)
      return
    }

    const { id, method, params } = msg

    if (method === 'initialize') {
      sendResult(id, clone(recorded.initialize))
      return
    }

    if (method === 'session/new') {
      if (signedOut) {
        sendError(id, -32000, script.signedOutError ?? 'Not signed in. Run `agy login` to authenticate.')
        return
      }
      if (script.newSessionError) {
        sendError(id, -32603, String(script.newSessionError))
        return
      }
      const sessionId = script.sessionId ?? randomUUID()
      const state = makeSessionState(sessionId)
      sendResult(id, buildSessionReply(state))
      return
    }

    if (method === 'session/resume') {
      if (signedOut) {
        sendError(id, -32000, script.signedOutError ?? 'Not signed in. Run `agy login` to authenticate.')
        return
      }
      const sessionId = params?.sessionId ?? ''
      const failIds = Array.isArray(script.failResumeIds) ? script.failResumeIds : []
      const shouldFail =
        script.failResume === true ||
        failIds.includes(sessionId) ||
        sessionId === '00000000-0000-0000-0000-000000000000'
      if (shouldFail) {
        const err = clone(template.resumeError)
        err.message = `Failed to read session ${sessionId}; retry, or load it with session/load`
        sendError(id, err.code, err.message)
        return
      }
      const state = sessions.get(sessionId) ?? makeSessionState(sessionId)
      state.hadTurn = true
      sendResult(id, buildSessionReply(state))
      return
    }

    if (method === 'session/set_config_option') {
      const state = sessions.get(params?.sessionId)
      if (!state) return sendError(id, -32602, `Unknown sessionId: ${params?.sessionId}`)
      const { configId, value } = params
      if (configId === 'model') {
        const modelOpt = recorded.sessionNew.configOptions.find((c) => c.id === 'model')
        if (!modelOpt.options.some((o) => o.value === value)) {
          const err = clone(recorded.badModelError)
          err.message = `Unknown model ID: ${value}`
          return sendError(id, err.code, err.message)
        }
        state.model = value
      } else if (configId === 'thought_level') {
        const allowed = thoughtOptionsFor(state.model)
        if (!allowed.some((o) => o.value === value)) {
          return sendError(id, -32602, `Unknown thought_level: ${value}`)
        }
        state.thoughtLevel = value
      } else if (configId === 'mode') {
        const modeOpt = recorded.sessionNew.modes.availableModes
        if (!modeOpt.some((m) => m.id === value)) {
          return sendError(id, -32602, `Unknown mode: ${value}`)
        }
        state.mode = value
        const modeUpdate = clone(template.currentModeUpdate.params.update)
        modeUpdate.currentModeId = value
        sendUpdate(state.sessionId, modeUpdate)
      } else {
        return sendError(id, -32602, `Unknown configId: ${configId}`)
      }
      const configOptions = buildConfigOptions(state)
      const cfgUpdate = clone(template.configOptionUpdate.params.update)
      cfgUpdate.configOptions = clone(configOptions)
      sendUpdate(state.sessionId, cfgUpdate)
      sendResult(id, { configOptions })
      return
    }

    if (method === 'session/set_mode') {
      const state = sessions.get(params?.sessionId)
      if (!state) return sendError(id, -32602, `Unknown sessionId: ${params?.sessionId}`)
      const modeId = params?.modeId
      if (!recorded.sessionNew.modes.availableModes.some((m) => m.id === modeId)) {
        return sendError(id, -32602, `Unknown mode: ${modeId}`)
      }
      state.mode = modeId
      const modeUpdate = clone(template.currentModeUpdate.params.update)
      modeUpdate.currentModeId = modeId
      sendUpdate(state.sessionId, modeUpdate)
      const cfgUpdate = clone(template.configOptionUpdate.params.update)
      cfgUpdate.configOptions = buildConfigOptions(state)
      sendUpdate(state.sessionId, cfgUpdate)
      sendResult(id, {})
      return
    }

    if (method === 'session/set_model') {
      const state = sessions.get(params?.sessionId)
      if (!state) return sendError(id, -32602, `Unknown sessionId: ${params?.sessionId}`)
      const modelId = params?.modelId
      if (!recorded.sessionNew.models.availableModels.some((m) => m.modelId === modelId)) {
        const err = clone(recorded.badModelError)
        err.message = `Unknown model ID: ${modelId}`
        return sendError(id, err.code, err.message)
      }
      const matchedBase = recorded.sessionNew.configOptions
        .find((c) => c.id === 'model')
        .options.find((o) => modelId === o.value || modelId.startsWith(`${o.value}-`))
      if (matchedBase) {
        state.model = matchedBase.value
        const suffix = modelId.slice(matchedBase.value.length + 1)
        if (suffix) state.thoughtLevel = suffix
      }
      const cfgUpdate = clone(template.configOptionUpdate.params.update)
      cfgUpdate.configOptions = buildConfigOptions(state)
      sendUpdate(state.sessionId, cfgUpdate)
      sendResult(id, {})
      return
    }

    if (method === 'session/prompt') {
      void handlePrompt(id, params)
      return
    }

    if (method === 'session/cancel') {
      const state = sessions.get(params?.sessionId)
      if (state?.activeTurn) {
        state.activeTurn.cancelled = true
        for (const fn of [...state.activeTurn.onCancel]) fn()
      }
      return
    }

    if (id !== undefined) {
      sendError(id, -32601, `Method not found: ${method}`)
    }
  }

  let buf = ''
  process.stdin.setEncoding('utf-8')
  process.stdin.on('data', (chunk) => {
    buf += chunk
    let idx
    while ((idx = buf.indexOf('\n')) !== -1) {
      const text = buf.slice(0, idx).trim()
      buf = buf.slice(idx + 1)
      if (!text) continue
      let parsed
      try {
        parsed = JSON.parse(text)
      } catch {
        log('received', { raw: text })
        continue
      }
      log('received', { line: parsed })
      handleMessage(parsed)
    }
  })
  process.stdin.on('end', () => {
    process.exit(0)
  })
}
