import { describe, expect, it } from 'vitest'
import { canReconnect, canSignIn, parseAuthStart, parseMcpStatus } from './mcpStatus'

describe('parseMcpStatus', () => {
  it('reads the servers, sorted, with unknown statuses kept as unknown', () => {
    const servers = parseMcpStatus({
      mcpServers: [
        { name: 'zeta', status: 'connected', scope: 'user' },
        { name: 'mealplanner-live', status: 'needs-auth', scope: 'user' },
        { name: 'broken', status: 'failed', error: 'ECONNREFUSED' },
        { name: 'odd', status: 'something-new' }
      ]
    })
    expect(servers.map((s) => s.name)).toEqual(['broken', 'mealplanner-live', 'odd', 'zeta'])
    expect(servers[0]).toEqual({ name: 'broken', status: 'failed', scope: null, error: 'ECONNREFUSED' })
    expect(servers[2].status).toBe('unknown')
  })

  it('skips malformed entries and survives a malformed reply', () => {
    expect(parseMcpStatus({ mcpServers: [null, { status: 'connected' }, 'x'] })).toEqual([])
    expect(parseMcpStatus(undefined)).toEqual([])
    expect(parseMcpStatus({ mcpServers: 'nope' })).toEqual([])
  })
})

describe('parseAuthStart', () => {
  it('returns the browser URL and whether the CLI waits for the redirect itself', () => {
    expect(parseAuthStart({ authUrl: 'https://example.test/authorize?x=1', requiresUserAction: true, callbackExpected: true }))
      .toEqual({ authUrl: 'https://example.test/authorize?x=1', callbackExpected: true })
  })

  it('treats a reply without a URL as already signed in', () => {
    expect(parseAuthStart({ requiresUserAction: false, callbackExpected: false })).toEqual({ authUrl: null, callbackExpected: false })
  })

  it('never hands a non-web URL to the browser', () => {
    expect(parseAuthStart({ authUrl: 'file:///C:/evil', callbackExpected: true }).authUrl).toBeNull()
    expect(parseAuthStart({ authUrl: 'javascript:alert(1)' }).authUrl).toBeNull()
  })
})

describe('actions per status', () => {
  const server = (status: Parameters<typeof canSignIn>[0]['status']) => ({ name: 's', status, scope: null, error: null })
  it('offers sign-in only where OAuth can help, reconnect where the server exists', () => {
    expect(canSignIn(server('needs-auth'))).toBe(true)
    expect(canSignIn(server('failed'))).toBe(true)
    expect(canSignIn(server('connected'))).toBe(false)
    expect(canSignIn(server('disabled'))).toBe(false)
    expect(canReconnect(server('connected'))).toBe(true)
    expect(canReconnect(server('disabled'))).toBe(false)
    expect(canReconnect(server('pending'))).toBe(false)
  })
})
