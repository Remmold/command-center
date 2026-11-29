import { useCallback, useEffect, useRef, useState } from 'react'
import type { ControlResult } from '../../../shared/types'
import { Badge } from '../ui/Badge'
import { Button } from '../ui/Button'
import { Dialog } from '../ui/Dialog'
import { TextField } from '../ui/TextField'
import { STATUS_LABEL, canReconnect, canSignIn, parseAuthStart, parseMcpStatus, type McpServer } from './mcpStatus'

const POLL_MS = 2_000
const SIGN_IN_TIMEOUT_MS = 5 * 60_000

type Control = (subtype: string, fields?: Record<string, unknown>) => Promise<ControlResult>

interface Props {
  /** Starts the chat's process first when needed: `mcp_*` requests only reach a running CLI. */
  control: Control
  onClose: () => void
}

interface SignIn {
  server: string
  authUrl: string
  startedAt: number
}

/**
 * The extension's MCP servers dialog. The CLI's `/mcp` only prints a summary
 * outside a terminal, so sign-in runs over the control channel instead:
 * `mcp_authenticate` returns the browser URL and the CLI itself listens for the
 * redirect on localhost; `mcp_oauth_callback_url` takes a pasted redirect URL
 * when the browser could not reach that listener.
 */
export function McpDialog({ control, onClose }: Props) {
  const [servers, setServers] = useState<McpServer[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [signIn, setSignIn] = useState<SignIn | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const alive = useRef(true)

  const refresh = useCallback(async (): Promise<McpServer[] | null> => {
    const res = await control('mcp_status')
    if (!alive.current) return null
    if (!res.ok) {
      setError(res.error)
      return null
    }
    const list = parseMcpStatus(res.response)
    setError(null)
    setServers(list)
    return list
  }, [control])

  useEffect(() => {
    alive.current = true
    void refresh()
    return () => {
      alive.current = false
    }
  }, [refresh])

  // While a sign-in is open, watch for the server to connect (the CLI finishes
  // the OAuth exchange itself once the browser redirects back to it).
  useEffect(() => {
    if (!signIn) return
    const timer = setInterval(() => {
      void refresh().then((list) => {
        const server = list?.find((s) => s.name === signIn.server)
        if (server?.status === 'connected') {
          setSignIn(null)
          setNotice(`Signed in to ${signIn.server}.`)
        } else if (Date.now() - signIn.startedAt > SIGN_IN_TIMEOUT_MS) {
          setSignIn(null)
          setNotice(`Sign-in to ${signIn.server} timed out. Try again.`)
        }
      })
    }, POLL_MS)
    return () => clearInterval(timer)
  }, [signIn, refresh])

  const run = async (server: string, subtype: string, fields: Record<string, unknown>): Promise<ControlResult> => {
    setBusy(server)
    setNotice(null)
    try {
      const res = await control(subtype, { serverName: server, ...fields })
      if (!res.ok) setNotice(`${server}: ${res.error}`)
      return res
    } finally {
      if (alive.current) setBusy(null)
    }
  }

  const startSignIn = async (server: string): Promise<void> => {
    const res = await run(server, 'mcp_authenticate', {})
    if (!res.ok) return
    const start = parseAuthStart(res.response)
    if (!start.authUrl) {
      setNotice(`${server} needs no sign-in.`)
      await run(server, 'mcp_reconnect', {})
      await refresh()
      return
    }
    window.open(start.authUrl, '_blank')
    setSignIn({ server, authUrl: start.authUrl, startedAt: Date.now() })
  }

  const pasteCallback = async (callbackUrl: string): Promise<void> => {
    if (!signIn) return
    const res = await run(signIn.server, 'mcp_oauth_callback_url', { callbackUrl })
    if (res.ok) await refresh()
  }

  const reconnect = async (server: string): Promise<void> => {
    const res = await run(server, 'mcp_reconnect', {})
    if (res.ok) await refresh()
  }

  return (
    <Dialog title="MCP servers" onClose={onClose} maxWidth={520}>
      {error ? (
        <Message>Failed to load MCP servers: {error}</Message>
      ) : !servers ? (
        <Message>Loading MCP servers…</Message>
      ) : servers.length === 0 ? (
        <Message>This chat has no MCP servers.</Message>
      ) : (
        <ul className="flex flex-col divide-y divide-subtle">
          {servers.map((server) => (
            <li key={server.name} className="flex items-center gap-2 py-1.5">
              <div className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-sm">{server.name}</span>
                {server.error && (
                  <span className="select-text truncate text-xs text-muted" title={server.error}>
                    {server.error}
                  </span>
                )}
              </div>
              <Badge tone={server.status === 'connected' ? 'neutral' : server.status === 'disabled' ? 'quiet' : 'quiet-warning'}>
                {STATUS_LABEL[server.status]}
              </Badge>
              {canSignIn(server) && (
                <Button variant="primary" disabled={busy !== null || signIn !== null} onClick={() => void startSignIn(server.name)}>
                  Sign in
                </Button>
              )}
              {canReconnect(server) && (
                <Button variant="secondary" disabled={busy !== null} onClick={() => void reconnect(server.name)}>
                  Reconnect
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}

      {signIn && (
        <div className="mt-3 flex flex-col gap-2 rounded border border-subtle p-2 text-xs">
          <p>
            Finish signing in to <strong>{signIn.server}</strong> in your browser. This updates by itself once it connects.{' '}
            <Button variant="link" onClick={() => window.open(signIn.authUrl, '_blank')}>
              Open the sign-in page again
            </Button>
          </p>
          <p className="text-muted">If the browser ends on an error page instead, paste the full address from its address bar here:</p>
          <TextField label="Address from the browser" placeholder="http://localhost:…/callback?code=…" onSubmit={(v) => void pasteCallback(v)} disabled={busy !== null} />
          <div>
            <Button variant="ghost" onClick={() => setSignIn(null)}>
              Cancel
            </Button>
          </div>
        </div>
      )}

      {notice && <p className="mt-3 select-text text-xs text-muted">{notice}</p>}
    </Dialog>
  )
}

function Message({ children }: { children: React.ReactNode }) {
  return <p className="text-sm italic text-muted">{children}</p>
}
