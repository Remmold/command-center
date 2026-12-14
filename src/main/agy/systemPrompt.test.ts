import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { SESSION_INSTRUCTIONS } from '../../shared/freshSession'
import { buildGoogleSystemPrompt } from './systemPrompt'

describe('buildGoogleSystemPrompt', () => {
  let userDir: string
  let workspaceDir: string

  beforeEach(() => {
    userDir = mkdtempSync(join(tmpdir(), 'cc-user-claude-'))
    workspaceDir = mkdtempSync(join(tmpdir(), 'cc-ws-claude-'))
  })

  afterEach(() => {
    rmSync(userDir, { recursive: true, force: true })
    rmSync(workspaceDir, { recursive: true, force: true })
  })

  it('appends user CLAUDE.md, workspace CLAUDE.md, and SESSION_INSTRUCTIONS in order', async () => {
    writeFileSync(join(userDir, 'CLAUDE.md'), 'User-level rule: be concise.')
    writeFileSync(join(workspaceDir, 'CLAUDE.md'), 'Workspace rule: use pnpm quick.')

    const prompt = await buildGoogleSystemPrompt(workspaceDir, userDir)
    const userIdx = prompt.indexOf('User-level rule: be concise.')
    const wsIdx = prompt.indexOf('Workspace rule: use pnpm quick.')
    const instIdx = prompt.indexOf(SESSION_INSTRUCTIONS)

    expect(userIdx).toBeGreaterThanOrEqual(0)
    expect(wsIdx).toBeGreaterThan(userIdx)
    expect(instIdx).toBeGreaterThan(wsIdx)
  })

  it('skips missing CLAUDE.md files cleanly and still includes SESSION_INSTRUCTIONS', async () => {
    const promptNone = await buildGoogleSystemPrompt(workspaceDir, userDir)
    expect(promptNone).toBe(SESSION_INSTRUCTIONS)

    writeFileSync(join(workspaceDir, 'CLAUDE.md'), 'Only workspace rule.')
    const promptWorkspaceOnly = await buildGoogleSystemPrompt(workspaceDir, userDir)
    expect(promptWorkspaceOnly).toContain('Only workspace rule.')
    expect(promptWorkspaceOnly).toContain(SESSION_INSTRUCTIONS)

    rmSync(join(workspaceDir, 'CLAUDE.md'))
    writeFileSync(join(userDir, 'CLAUDE.md'), 'Only user rule.')
    const promptUserOnly = await buildGoogleSystemPrompt(workspaceDir, userDir)
    expect(promptUserOnly).toContain('Only user rule.')
    expect(promptUserOnly).toContain(SESSION_INSTRUCTIONS)
  })

  it('does not duplicate CLAUDE.md when workspace and user dir are identical', async () => {
    writeFileSync(join(workspaceDir, 'CLAUDE.md'), 'Shared rule.')
    const prompt = await buildGoogleSystemPrompt(workspaceDir, workspaceDir)
    expect(prompt.match(/Shared rule\./g)?.length).toBe(1)
    expect(prompt).toContain(SESSION_INSTRUCTIONS)
  })
})
