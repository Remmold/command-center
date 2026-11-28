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

type ConfigDirOf = (profileId: string) => Promise<string>

/** Every candidate folder, existing or not: each listed workspace's, each started feature's worktree's under the account of the workspace it was started in, and the main chat's own, in that order. */
async function candidates(facts: ExposedMemoryFacts, configDir: ConfigDirOf): Promise<string[]> {
  const profileOf = (id: string | undefined): string | undefined => facts.workspaces.find((w) => w.id === id)?.profileId
  const places = [
    ...facts.workspaces.map((w) => ({ cwd: w.path, profileId: w.profileId })),
    ...facts.features.map((f) => ({ cwd: f.worktreePath, profileId: profileOf(f.sourceWorkspaceId) ?? profileOf(f.workspaceId) ?? DEFAULT_PROFILE_ID })),
    { cwd: facts.mainChat.path, profileId: facts.mainChat.profileId }
  ]
  const accounts = new Map<string, Promise<string>>()
  const accountDir = (profileId: string): Promise<string> => {
    if (!accounts.has(profileId)) accounts.set(profileId, configDir(profileId))
    return accounts.get(profileId)!
  }
  const folders: string[] = []
  for (const p of places) {
    const folder = memoryDir(await accountDir(p.profileId), p.cwd)
    if (!folders.some((f) => pathKey(f) === pathKey(folder))) folders.push(folder)
  }
  return folders
}

/** The exposed memory folders that exist, without counting their files: what the main chat's path check needs on every request. */
export async function exposedMemoryPaths(facts: ExposedMemoryFacts, deps: { configDir: ConfigDirOf; isFolder: (path: string) => Promise<boolean> }): Promise<string[]> {
  const folders = await candidates(facts, deps.configDir)
  const present = await Promise.all(folders.map(deps.isFolder))
  return folders.filter((_, i) => present[i])
}

/** The exposed memory folders that exist, each with its file count, for the digest and Settings. */
export async function exposedMemory(facts: ExposedMemoryFacts, deps: { configDir: ConfigDirOf; countFiles: (folder: string) => Promise<number | null> }): Promise<MemoryFolder[]> {
  const folders = await candidates(facts, deps.configDir)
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

/** Counting walks every memory file (hundreds per folder), so a digest written sooner than this after a folder's last count reuses it. */
export const MEMORY_COUNT_TTL_MS = 60_000

/** `count`, remembered per folder for `ttlMs`; callers during a count share it. */
export function cachedMemoryCounter(
  count: (folder: string) => Promise<number | null>,
  now: () => number = Date.now,
  ttlMs = MEMORY_COUNT_TTL_MS
): (folder: string) => Promise<number | null> {
  const cached = new Map<string, { at: number; files: Promise<number | null> }>()
  return (folder) => {
    const key = pathKey(folder)
    const hit = cached.get(key)
    if (hit && now() - hit.at < ttlMs) return hit.files
    const files = count(folder)
    cached.set(key, { at: now(), files })
    return files
  }
}
