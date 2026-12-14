import { spawn, type ChildProcess } from 'node:child_process'
import { childEnv } from '../util/childEnv'
import { killTree } from '../util/killTree'
import type { AgyLaunch } from './locator'

export type JsonRpcParams = Record<string, unknown>
export type NotificationHandler = (method: string, params: JsonRpcParams) => void
export type ServerRequestHandler = (id: string | number, method: string, params: JsonRpcParams) => void

export class AcpRpcError extends Error {
  readonly code: number
  constructor(code: number, message: string) {
    super(message)
    this.name = 'AcpRpcError'
    this.code = code
  }
}

interface PendingRequest {
  resolve: (result: JsonRpcParams) => void
  reject: (err: Error) => void
}

export interface AcpClientOptions {
  launch: AgyLaunch
  cwd: string
  extraArgs?: readonly string[]
  onNotification: NotificationHandler
  onRequest?: ServerRequestHandler
  onExit: (code: number | null) => void
  onStderr?: (chunk: string) => void
}

/** JSON-RPC 2.0 over stdio transport for one `agy acp` subprocess. */
export class AcpClient {
  private readonly child: ChildProcess
  private buf = ''
  private alive = true
  private killing: Promise<void> | null = null
  private nextId = 1
  private pending = new Map<number, PendingRequest>()
  private readonly onNotification: NotificationHandler
  private readonly onRequest?: ServerRequestHandler

  constructor(options: AcpClientOptions) {
    this.onNotification = options.onNotification
    this.onRequest = options.onRequest

    const args = [...options.launch.args, 'acp', ...(options.extraArgs ?? [])]
    this.child = spawn(options.launch.command, args, {
      cwd: options.cwd,
      stdio: ['pipe', 'pipe', 'pipe'],
      env: childEnv(process.env, options.launch.env ?? {}),
      shell: false,
      windowsHide: true
    })

    this.child.stdin?.on('error', (err) => {
      console.error('[agy] stdin error', err.message)
    })
    this.child.stdout?.setEncoding('utf-8')
    this.child.stdout?.on('data', (chunk: string) => this.handleStdout(chunk))
    this.child.stderr?.setEncoding('utf-8')
    this.child.stderr?.on('data', (chunk: string) => {
      options.onStderr?.(chunk)
    })
    this.child.on('exit', (code) => {
      this.alive = false
      options.onExit(code)
      this.rejectAll(new Error('agy process exited'))
    })
    this.child.on('error', (err) => {
      console.error('[agy] process error', err)
      this.rejectAll(err)
    })
  }

  private write(msg: Record<string, unknown>): void {
    if (!this.alive) return
    try {
      this.child.stdin?.write(JSON.stringify({ jsonrpc: '2.0', ...msg }) + '\n')
    } catch (err) {
      console.error('[agy] stdin write failed', err)
    }
  }

  private handleStdout(chunk: string): void {
    this.buf += chunk
    let idx: number
    while ((idx = this.buf.indexOf('\n')) !== -1) {
      const line = this.buf.slice(0, idx).trim()
      this.buf = this.buf.slice(idx + 1)
      if (!line) continue
      let msg: Record<string, unknown>
      try {
        msg = JSON.parse(line) as Record<string, unknown>
      } catch (err) {
        console.error('[agy] failed to parse line', line, err)
        continue
      }
      this.dispatch(msg)
    }
  }

  private dispatch(msg: Record<string, unknown>): void {
    const method = typeof msg.method === 'string' ? msg.method : undefined
    const hasId = msg.id !== undefined && msg.id !== null

    if (method && hasId) {
      if (this.onRequest) {
        this.onRequest(msg.id as string | number, method, (msg.params as JsonRpcParams) ?? {})
      } else {
        this.replyError(msg.id as string | number, -32601, `Method not supported: ${method}`)
      }
      return
    }

    if (method) {
      this.onNotification(method, (msg.params as JsonRpcParams) ?? {})
      return
    }

    if (hasId && typeof msg.id === 'number') {
      const entry = this.pending.get(msg.id)
      if (!entry) return
      this.pending.delete(msg.id)
      if (msg.error && typeof msg.error === 'object') {
        const err = msg.error as { code?: number; message?: string }
        entry.reject(new AcpRpcError(err.code ?? -32603, err.message ?? 'ACP error'))
      } else {
        entry.resolve((msg.result as JsonRpcParams) ?? {})
      }
    }
  }

  private rejectAll(err: Error): void {
    for (const entry of this.pending.values()) entry.reject(err)
    this.pending.clear()
  }

  request(method: string, params: JsonRpcParams = {}): Promise<JsonRpcParams> {
    if (!this.alive) return Promise.reject(new Error('agy process is not running'))
    const id = this.nextId++
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject })
      this.write({ id, method, params })
    })
  }

  notify(method: string, params: JsonRpcParams = {}): void {
    this.write({ method, params })
  }

  reply(id: string | number, result: JsonRpcParams): void {
    this.write({ id, result })
  }

  replyError(id: string | number, code: number, message: string): void {
    this.write({ id, error: { code, message } })
  }

  isAlive(): boolean {
    return this.alive
  }

  kill(): Promise<void> {
    if (this.killing) return this.killing
    if (!this.alive) return Promise.resolve()
    this.alive = false
    const pid = this.child.pid
    // Tree kill before closing stdin so child processes cannot be orphaned on Windows.
    const tree = process.platform === 'win32' && pid !== undefined ? killTree(pid) : Promise.resolve()
    this.killing = tree.then(() => {
      try {
        this.child.stdin?.end()
      } catch {
        // ignore
      }
      try {
        this.child.kill()
      } catch {
        // ignore
      }
    })
    return this.killing
  }
}
