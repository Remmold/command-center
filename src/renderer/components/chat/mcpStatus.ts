export type McpServerStatus = 'connected' | 'failed' | 'needs-auth' | 'pending' | 'disabled' | 'unknown'

export interface McpServer {
  name: string
  status: McpServerStatus
  scope: string | null
  error: string | null
}

/** What `mcp_authenticate` replies: a URL for the browser, or nothing to do (already signed in). */
export interface McpAuthStart {
  authUrl: string | null
  /** True when the CLI listens for the browser's redirect itself (`redirectScheme: "localhost"`). */
  callbackExpected: boolean
}

const STATUSES = new Set<McpServerStatus>(['connected', 'failed', 'needs-auth', 'pending', 'disabled'])

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const str = (value: unknown): string | null => (typeof value === 'string' && value ? value : null)

/** `mcp_status` → the session's servers, sorted by name; malformed entries are skipped. */
export function parseMcpStatus(response: unknown): McpServer[] {
  const list = isRecord(response) && Array.isArray(response.mcpServers) ? response.mcpServers : []
  const servers: McpServer[] = []
  for (const entry of list) {
    if (!isRecord(entry)) continue
    const name = str(entry.name)
    if (!name) continue
    const raw = str(entry.status)
    servers.push({
      name,
      status: raw && STATUSES.has(raw as McpServerStatus) ? (raw as McpServerStatus) : 'unknown',
      scope: str(entry.scope),
      error: str(entry.error)
    })
  }
  return servers.sort((a, b) => a.name.localeCompare(b.name))
}

export function parseAuthStart(response: unknown): McpAuthStart {
  if (!isRecord(response)) return { authUrl: null, callbackExpected: false }
  const url = str(response.authUrl)
  return {
    authUrl: url && /^https?:\/\//i.test(url) ? url : null,
    callbackExpected: response.callbackExpected === true
  }
}

/** Sign-in is offered where OAuth can fix it; a failed server may just need a reconnect. */
export function canSignIn(server: McpServer): boolean {
  return server.status === 'needs-auth' || server.status === 'failed'
}

export function canReconnect(server: McpServer): boolean {
  return server.status === 'failed' || server.status === 'needs-auth' || server.status === 'connected'
}

export const STATUS_LABEL: Record<McpServerStatus, string> = {
  connected: 'connected',
  failed: 'failed',
  'needs-auth': 'needs sign-in',
  pending: 'connecting',
  disabled: 'disabled',
  unknown: 'unknown'
}
