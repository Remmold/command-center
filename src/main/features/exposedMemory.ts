import { promises as fs } from 'node:fs'
import { DEFAULT_PROFILE_ID, type Workspace } from '../../shared/types'
import type { FeatureRecord } from '../../shared/features'
import { pathKey } from '../../shared/findings'
import type { MemoryFolder } from '../../shared/mainChat'
import { memoryDir } from '../profiles/transcripts'

export interface ExposedMemoryFacts {
  /** The workspaces the New feature dialog lists. */
  workspaces: readonly Pick<Workspace, 'id' | 'path' | 'profileId'>[]
  features: readonly Pick<FeatureRecord, 'worktreePath' | 'workspaceId' | 'sourceWorkspaceId'>[]
  mainChat: { path: string; profileId: string }
}

export interface ExposedMemoryDeps {
  configDir: (profileId: string) => Promise<string>
  /** Null when the folder does not exist. */
  countFiles: (folder: string) => Promise<number | null>
}

/**
 * The exposed memory: each listed workspace's memory folder, each started feature's worktree's under the account of the
 * workspace it was started in, and the main chat's own, in that order. Folders that do not exist are left out.
 */
export async function exposedMemory(facts: ExposedMemoryFacts, deps: ExposedMemoryDeps): Promise<MemoryFolder[]> {
  const profileOf = (id: string | undefined): string | undefined => facts.workspaces.find((w) => w.id === id)?.profileId
  const places = [
    ...facts.workspaces.map((w) => ({ cwd: w.path, profileId: w.profileId })),
    ...facts.features.map((f) => ({ cwd: f.worktreePath, profileId: profileOf(f.sourceWorkspaceId) ?? profileOf(f.workspaceId) ?? DEFAULT_PROFILE_ID })),
    { cwd: facts.mainChat.path, profileId: facts.mainChat.profileId }
  ]
  const folders: string[] = []
  for (const p of places) {
    const folder = memoryDir(await deps.configDir(p.profileId), p.cwd)
    if (!folders.some((f) => pathKey(f) === pathKey(folder))) folders.push(folder)
  }
  const counts = await Promise.all(folders.map(deps.countFiles))
  return folders.flatMap((path, i) => {
    const files = counts[i]
    return files === null ? [] : [{ path, files }]
  })
}

/** Every file in the folder and below it; null when the folder is missing or is not a folder. */
export async function countMemoryFiles(folder: string): Promise<number | null> {
  const stat = await fs.stat(folder).catch(() => null)
  if (!stat?.isDirectory()) return null
  const entries = await fs.readdir(folder, { recursive: true, withFileTypes: true }).catch(() => [])
  return entries.filter((e) => e.isFile()).length
}
