import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { AgyNotFoundError, locateAgy } from './locator'

describe('locateAgy', () => {
  const dirs: string[] = []

  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
  })

  it('uses CC_AGY_BIN with ELECTRON_RUN_AS_NODE=1 when set', () => {
    const launch = locateAgy({ CC_AGY_BIN: 'tools/fake-agy/fake-agy.mjs' })
    expect(launch.command).toBe(process.execPath)
    expect(launch.args).toEqual([resolve('tools/fake-agy/fake-agy.mjs')])
    expect(launch.env).toEqual({ ELECTRON_RUN_AS_NODE: '1' })
  })

  it('finds %LOCALAPPDATA%\\agy\\bin\\agy.exe when installed there', () => {
    if (process.platform !== 'win32') return
    const localAppData = mkdtempSync(join(tmpdir(), 'agy-loc-'))
    dirs.push(localAppData)
    const binDir = join(localAppData, 'agy', 'bin')
    mkdirSync(binDir, { recursive: true })
    const exe = join(binDir, 'agy.exe')
    writeFileSync(exe, '')

    const launch = locateAgy({ LOCALAPPDATA: localAppData }, () => [])
    expect(launch).toEqual({ command: exe, args: [] })
  })

  it('falls back to PATH when not at the install folder', () => {
    const dir = mkdtempSync(join(tmpdir(), 'agy-path-'))
    dirs.push(dir)
    const exe = join(dir, process.platform === 'win32' ? 'agy.exe' : 'agy')
    writeFileSync(exe, '')

    const launch = locateAgy({ LOCALAPPDATA: join(dir, 'empty') }, () => [exe])
    expect(launch).toEqual({ command: exe, args: [] })
  })

  it('throws AgyNotFoundError with plain wording when agy is missing', () => {
    const dir = mkdtempSync(join(tmpdir(), 'agy-missing-'))
    dirs.push(dir)
    expect(() => locateAgy({ LOCALAPPDATA: dir }, () => [])).toThrow(AgyNotFoundError)
    expect(() => locateAgy({ LOCALAPPDATA: dir }, () => [])).toThrow(/not installed/i)
  })
})
