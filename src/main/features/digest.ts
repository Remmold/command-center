import { join } from 'node:path'
import type { FeatureServerView } from '../../shared/featureServers'
import { serversNote } from '../../shared/featureServers'
import type { FeatureStageView } from '../../shared/featureStage'
import type { KanbanProjectStatus } from '../../shared/kanban'
import type { MemoryFolder } from '../../shared/mainChat'
import { lastResultNote } from '../../shared/testSteps'
import type { ProfileUsage, SessionStatus } from '../../shared/types'

export const digestFileName = 'feature-digest.md'

/** The usage window holding an account at its limit, until `resetsAt` (epoch ms). */
export interface DigestRateLimit {
  window: string
  resetsAt: number | null
}

/** One feature with every fact the digest names, already resolved from the app's stores. */
export interface DigestFeature {
  name: string
  /** Null when the feature's workspace was removed. */
  workspaceName: string | null
  worktreePath: string
  completedAt: number | null
  /** Null when the account's profile was removed. */
  accountName: string | null
  status: SessionStatus
  /** The session's last reply as one line (see `replyLine`); null when none is known. */
  lastReply: string | null
  /** Undefined until the stage was first read. */
  stage: FeatureStageView | undefined
  servers: readonly FeatureServerView[]
  rateLimit: DigestRateLimit | null
}

export function digestHeader(writtenAt: number): string {
  return `Feature digest: every feature Command Center tracks and where it stands, written ${new Date(writtenAt).toISOString()}. Read the named folder for detail.`
}

function stageLine(stage: FeatureStageView | undefined): string {
  if (!stage) return 'not read yet'
  return stage.missing ? 'worktree folder missing' : stage.stage
}

function ticketsLine(stage: FeatureStageView | undefined): string {
  if (!stage || stage.missing) return 'unknown'
  return `${stage.done}/${stage.total} done`
}

function testLine(stage: FeatureStageView | undefined): string {
  const note = stage && !stage.missing && stage.tests ? lastResultNote(stage.tests) : ''
  return note || 'none yet'
}

function serversLine(servers: readonly FeatureServerView[]): string {
  const note = serversNote(servers)
  if (!note) return 'not started'
  return `${note} (${servers.map((s) => `${s.name} ${s.status}`).join(', ')})`
}

function rateLimitLine(limit: DigestRateLimit | null): string {
  if (!limit) return 'no'
  const reset = limit.resetsAt === null ? '' : `, resets ${new Date(limit.resetsAt).toISOString()}`
  return `limited (${limit.window} window${reset})`
}

/** How long the digest's Last reply line may get before it is cut. */
export const REPLY_LINE_MAX = 300

/** A reply as the digest shows it: whitespace collapsed to single spaces, cut after its first 300 characters. */
export function replyLine(text: string): string {
  const flat = text.replace(/\s+/g, ' ').trim()
  return flat.length > REPLY_LINE_MAX ? `${flat.slice(0, REPLY_LINE_MAX)}…` : flat
}

const STATE: Record<SessionStatus, string> = { running: 'running', 'needs-approval': 'waiting on approval', 'your-turn': 'idle', idle: 'idle' }

function block(f: DigestFeature): string[] {
  return [
    `## ${f.name}`,
    `- Workspace: ${f.workspaceName ?? 'removed'}`,
    `- Stage: ${stageLine(f.stage)}`,
    `- Tickets: ${ticketsLine(f.stage)}`,
    `- State: ${STATE[f.status]}`,
    `- Last reply: ${f.lastReply || 'none known'}`,
    `- Account: ${f.accountName ?? 'removed'}`,
    `- Rate limit: ${rateLimitLine(f.rateLimit)}`,
    `- Last test result: ${testLine(f.stage)}`,
    `- Servers: ${serversLine(f.servers)}`,
    `- Worktree: ${f.worktreePath}`,
    `- Read: ${join(f.worktreePath, '.scratch', f.name)}`,
    ''
  ]
}

/** A workspace as the New feature dialog's picker labels it, with the folder the main chat may read. */
export interface DigestWorkspace {
  label: string
  path: string
}

/** A queued or running 3D job; `state` is its wait reason when it has one. */
export interface DigestModel3dJob {
  summary: string
  session: string
  state: string
}

/** A finished model, one per `.glb` a job wrote. */
export interface DigestModel3dModel {
  name: string
  glb: string
  session: string
  workspace: string | null
  /** From the model's `.json`; null without one. */
  tris: number | null
  /** Epoch ms. */
  finishedAt: number | null
}

export interface DigestModel3d {
  /** Oldest first. */
  jobs: readonly DigestModel3dJob[]
  /** Newest first. */
  models: readonly DigestModel3dModel[]
}

/** What the digest says besides the features: the workspaces, the work in them no feature tracks, the 3D jobs and models, the exposed memory, the kanban snapshot and where test flows are kept. */
export interface DigestPlaces {
  workspaces?: readonly DigestWorkspace[]
  /** The Open work section as written, or the line saying its scan failed. */
  openWork?: string
  model3d?: DigestModel3d
  /** The exposed memory folders that exist. */
  memory?: readonly MemoryFolder[]
  /** The kanban projects listed in Settings, each with its snapshot's state. */
  kanban?: readonly KanbanProjectStatus[]
  testFlowsFolder?: string
}

function kanbanLine(p: KanbanProjectStatus): string {
  const fetched = p.fetchedAt === null ? 'not fetched yet' : `${p.cards ?? 0} ${p.cards === 1 ? 'card' : 'cards'}, fetched ${p.fetchedAt}`
  const failed = p.lastError === null ? '' : `; last refresh failed at ${p.lastRefreshAt ?? 'an unknown time'}: ${p.lastError}`
  return `- ${p.workspaceLabel ?? 'workspace removed'}: ${p.file} (${fetched}${failed})`
}

function kanbanSection(kanban: readonly KanbanProjectStatus[]): string[] {
  const lines = [
    '# GitLab kanban',
    '',
    "The kanban snapshot: the app's read-only copy of each kanban project's cards, one file per project, refreshed through glab every 15 minutes. Each line is the project's workspace label, its snapshot file, its card count and when it was fetched. You may read the files.",
    ''
  ]
  if (kanban.length === 0) lines.push('No kanban project is listed; one is added in Settings, Main chat.')
  for (const p of kanban) lines.push(kanbanLine(p))
  lines.push('')
  return lines
}

function memorySection(memory: readonly MemoryFolder[]): string[] {
  const lines = [
    '# Memory',
    '',
    "The exposed memory: the Claude memory folders of the workspaces, the feature worktrees and your own folder, each with its file count. You may read them: in each, read MEMORY.md first, then the files it links.",
    ''
  ]
  if (memory.length === 0) lines.push('No exposed memory folder exists yet.')
  for (const m of memory) lines.push(`- ${m.path} (${m.files} ${m.files === 1 ? 'file' : 'files'})`)
  lines.push('')
  return lines
}

function model3dSection({ jobs, models }: DigestModel3d): string[] {
  const lines = [
    '# 3D models',
    '',
    'The 3D service runs model3d jobs from every session, one at a time. Point the user at a finished model by its path and the 3D view (Ctrl+6).',
    '',
    '## Queued and running',
    ''
  ]
  if (jobs.length === 0) lines.push('No 3D jobs queued or running.')
  for (const j of jobs) lines.push(`- ${j.summary} · ${j.session} · ${j.state}`)
  lines.push('', '## Last finished models', '')
  if (models.length === 0) lines.push('No finished models.')
  for (const m of models) {
    const workspace = m.workspace === null ? 'no workspace' : `workspace ${m.workspace}`
    const tris = m.tris === null ? 'tris unknown' : `${m.tris} tris`
    const finished = m.finishedAt === null ? 'finished at an unknown time' : `finished ${new Date(m.finishedAt).toISOString()}`
    lines.push(`- ${m.name}: ${m.glb} · session ${m.session} · ${workspace} · ${tris} · ${finished}`)
  }
  lines.push('')
  return lines
}

/** Everything after the header; what decides whether the file needs writing again. */
export function digestBody(features: readonly DigestFeature[], places: DigestPlaces = {}): string {
  const workspaces = places.workspaces ?? []
  const active = features.filter((f) => f.completedAt === null)
  const completed = features.filter((f) => f.completedAt !== null)
  const lines: string[] = ['# Features in progress', '']
  if (active.length === 0) lines.push('No features in progress.', '')
  for (const f of active) lines.push(...block(f))
  if (completed.length > 0) {
    lines.push('# Completed', '')
    for (const f of completed) lines.push(`- ${f.name} (${f.workspaceName ?? 'workspace removed'}, ${f.accountName ?? 'account removed'})`)
    lines.push('')
  }
  lines.push(
    '# Workspaces',
    '',
    'Each line is a workspace label, then its folder in brackets. A feature proposal names the label exactly, without the folder; they are the labels of the New feature dialog. You may read anything inside the folders.',
    ''
  )
  if (workspaces.length === 0) lines.push('No workspaces.')
  for (const w of workspaces) lines.push(`- ${w.label} (${w.path})`)
  lines.push('')
  if (places.openWork) lines.push(places.openWork.trimEnd(), '')
  if (places.model3d) lines.push(...model3dSection(places.model3d))
  if (places.memory) lines.push(...memorySection(places.memory))
  if (places.kanban) lines.push(...kanbanSection(places.kanban))
  if (places.testFlowsFolder) lines.push('# Test flows', '', `Manual test-flow documents, one per feature, are kept in ${places.testFlowsFolder}. You may read them.`, '')
  return lines.join('\n')
}

export function renderFeatureDigest(features: readonly DigestFeature[], writtenAt: number, places: DigestPlaces = {}): string {
  return `${digestHeader(writtenAt)}\n${digestBody(features, places)}`
}

const WINDOWS = [
  { key: 'fiveHour', label: '5-hour' },
  { key: 'sevenDay', label: '7-day' }
] as const

/** The window that has used all of its allowance and has not reset yet; null when the account can work. */
export function rateLimitOf(usage: Pick<ProfileUsage, 'fiveHour' | 'sevenDay'> | undefined, now: number): DigestRateLimit | null {
  for (const { key, label } of WINDOWS) {
    const reading = usage?.[key]
    if (reading && reading.utilization >= 100 && (reading.resetsAt === null || reading.resetsAt > now)) return { window: label, resetsAt: reading.resetsAt }
  }
  return null
}
