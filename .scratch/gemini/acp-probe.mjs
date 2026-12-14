import { spawn } from 'node:child_process'
import { join } from 'node:path'
const child = spawn(join(process.env.LOCALAPPDATA, 'agy', 'bin', 'agy.exe'), ['acp'], { stdio: ['pipe', 'pipe', 'pipe'] })
child.stdout.on('data', (d) => process.stdout.write(d))
child.stderr.on('data', (d) => process.stdout.write('ERR ' + d))
child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: 1, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false } } } }) + '\n')
setTimeout(() => { child.kill(); process.exit(0) }, 8000)
