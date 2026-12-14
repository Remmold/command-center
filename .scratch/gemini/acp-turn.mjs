import { spawn } from 'node:child_process'
import { mkdtempSync, appendFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const cwd = mkdtempSync(join(tmpdir(), 'acp-'))
const log = 'acp-turn.jsonl'
writeFileSync(log, '')
const child = spawn(join(process.env.LOCALAPPDATA, 'agy', 'bin', 'agy.exe'), ['acp'], { cwd, stdio: ['pipe', 'pipe', 'ignore'] })
const send = (m) => { const l = JSON.stringify({ jsonrpc: '2.0', ...m }); appendFileSync(log, '> ' + l + '\n'); child.stdin.write(l + '\n') }
const done = () => { child.kill(); process.exit(0) }
let buf = ''
child.stdout.on('data', (d) => {
  buf += d
  let i
  while ((i = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, i); buf = buf.slice(i + 1)
    appendFileSync(log, '< ' + line + '\n')
    const m = JSON.parse(line)
    if (m.method === 'session/request_permission') send({ id: m.id, result: { outcome: { outcome: 'selected', optionId: (m.params.options.find((o) => o.kind.startsWith('allow_once')) ?? m.params.options[0]).optionId } } })
    else if (m.method) { if (m.id !== undefined) send({ id: m.id, error: { code: -32601, message: 'unsupported' } }) }
    else if (m.id === 1) send({ id: 2, method: 'session/new', params: { cwd, mcpServers: [] } })
    else if (m.id === 2) m.error ? done() : send({ id: 3, method: 'session/prompt', params: { sessionId: m.result.sessionId, prompt: [{ type: 'text', text: 'Run the shell command `echo hi`, then create hello.txt containing hi. Reply "ok".' }] } })
    else if (m.id === 3) done()
  }
})
send({ id: 1, method: 'initialize', params: { protocolVersion: 1, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false } } } })
setTimeout(done, 100000)
