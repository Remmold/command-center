import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AgyNotFoundError, FAKE_AGY_VAR } from './locator'
import { getGoogleAuthStatus, signInGoogle } from './auth'

const FAKE_AGY = resolve(__dirname, '../../../tools/fake-agy/fake-agy.mjs')

describe('Google auth (agy login)', () => {
  let savedAgyBin: string | undefined
  let savedSignedOut: string | undefined
  let savedLoginFail: string | undefined

  beforeEach(() => {
    savedAgyBin = process.env[FAKE_AGY_VAR]
    savedSignedOut = process.env.FAKE_AGY_SIGNED_OUT
    savedLoginFail = process.env.FAKE_AGY_LOGIN_FAIL
    process.env[FAKE_AGY_VAR] = FAKE_AGY
    delete process.env.FAKE_AGY_SIGNED_OUT
    delete process.env.FAKE_AGY_LOGIN_FAIL
  })

  afterEach(() => {
    if (savedAgyBin === undefined) delete process.env[FAKE_AGY_VAR]
    else process.env[FAKE_AGY_VAR] = savedAgyBin
    if (savedSignedOut === undefined) delete process.env.FAKE_AGY_SIGNED_OUT
    else process.env.FAKE_AGY_SIGNED_OUT = savedSignedOut
    if (savedLoginFail === undefined) delete process.env.FAKE_AGY_LOGIN_FAIL
    else process.env.FAKE_AGY_LOGIN_FAIL = savedLoginFail
  })

  it('reports not-installed when agy cannot be located', async () => {
    const missing = () => {
      throw new AgyNotFoundError()
    }
    expect(await getGoogleAuthStatus(missing)).toEqual({ state: 'not-installed' })

    const signIn = await signInGoogle(missing)
    expect(signIn.ok).toBe(false)
    expect(signIn.status).toEqual({ state: 'not-installed' })
    if (!signIn.ok) expect(signIn.error).toMatch(/not installed/i)
  })

  it('reports signed-in with the status detail when agy login --status exits 0', async () => {
    const status = await getGoogleAuthStatus()
    expect(status).toEqual({
      state: 'signed-in',
      detail: 'Signed in as someone@example.com (Google OAuth).'
    })
  })

  it('reports signed-out when agy login --status exits non-zero', async () => {
    process.env.FAKE_AGY_SIGNED_OUT = '1'
    expect(await getGoogleAuthStatus()).toEqual({ state: 'signed-out' })
  })

  it('runs agy login and returns updated status on success', async () => {
    const res = await signInGoogle()
    expect(res).toEqual({
      ok: true,
      status: {
        state: 'signed-in',
        detail: 'Signed in as someone@example.com (Google OAuth).'
      }
    })
  })

  it('returns the failure message and refreshed status when agy login fails', async () => {
    process.env.FAKE_AGY_SIGNED_OUT = '1'
    process.env.FAKE_AGY_LOGIN_FAIL = 'Browser sign-in was cancelled.'
    const res = await signInGoogle()
    expect(res.ok).toBe(false)
    expect(res.status).toEqual({ state: 'signed-out' })
    if (!res.ok) expect(res.error).toContain('Browser sign-in was cancelled.')
  })
})
