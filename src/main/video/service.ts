import { BrowserWindow, ipcMain } from 'electron'
import { promises as fs } from 'node:fs'
import { extname, join } from 'node:path'
import { IPC } from '../../shared/ipc-channels'
import { fpsRate, isVideoFps, type VideoFps, type VideoFramesResult, type VideoProgressEvent, type VideoSource, type VideoTranscriptResult } from '../../shared/video'
import { userDataPath } from '../util/paths'
import { Cancelled, hasWhisperFilter, locateFfmpeg, type FfmpegTools } from './ffmpeg'
import { SpeechModelFile } from './model'
import { analyseVideo, extractFrames, transcribe, type PreparedFrames, type VideoAnalysis } from './prepare'

interface Job {
  dir: string
  abort: AbortController
  source?: string
  /** The original's path for the Media tab; null when it was pasted. */
  original?: string | null
  duration?: number
  analysis?: VideoAnalysis
  canTranscribe?: boolean
  /** The latest frame pass; a new one waits for it, as both write the same folder. */
  extracting?: Promise<unknown>
  /** Running ffmpeg work; Windows keeps its files locked until it ends. */
  work: Set<Promise<unknown>>
}

function track<T>(job: Job, task: () => Promise<T>): Promise<T> {
  const running = task()
  job.work.add(running)
  void running.finally(() => job.work.delete(running)).catch(() => undefined)
  return running
}

const jobs = new Map<string, Job>()
let clearedAtStart: Promise<void> = Promise.resolve()

function broadcast(channel: string, payload: unknown): void {
  for (const win of BrowserWindow.getAllWindows()) if (!win.isDestroyed()) win.webContents.send(channel, payload)
}

const tempRoot = (): string => userDataPath('video-temp')

/** Job ids come from the renderer, so only plain ids name a folder. */
const safeId = (id: unknown): id is string => typeof id === 'string' && /^[\w-]{1,64}$/.test(id)

async function release(jobId: string): Promise<void> {
  const job = jobs.get(jobId)
  if (!job) return
  jobs.delete(jobId)
  job.abort.abort()
  await Promise.allSettled([...job.work])
  await fs.rm(job.dir, { recursive: true, force: true }).catch(() => undefined)
}

const reasonOf = (err: unknown): string => (err instanceof Error ? err.message : String(err))

async function sourcePath(job: Job, source: VideoSource): Promise<{ path: string; original: string | null }> {
  if ('path' in source) return { path: source.path, original: source.path }
  const path = join(job.dir, `source${extname(source.name).toLowerCase().replace(/[^.\w]/g, '') || '.mp4'}`)
  await fs.writeFile(path, source.bytes)
  return { path, original: null }
}

async function prepare(jobId: string, source: VideoSource, fps: VideoFps): Promise<VideoFramesResult> {
  if (!safeId(jobId)) return { ok: false, reason: 'failed', error: 'bad job id' }
  if (!isVideoFps(fps)) return { ok: false, reason: 'failed', error: 'bad frame rate' }
  const tools = locateFfmpeg()
  if (!tools) return { ok: false, reason: 'no-ffmpeg' }
  await release(jobId)
  await clearedAtStart
  const job: Job = { dir: join(tempRoot(), jobId), abort: new AbortController(), work: new Set() }
  jobs.set(jobId, job)
  return track(job, () => prepareJob(jobId, job, tools, source, fps))
}

const progressFor =
  (jobId: string) =>
  (stage: VideoProgressEvent['stage'], fraction: number, duration?: number): void =>
    broadcast(IPC.VIDEO_PROGRESS, { jobId, stage, fraction, duration } satisfies VideoProgressEvent)

async function framesResult(job: Job, frames: PreparedFrames): Promise<VideoFramesResult> {
  const sheets = await Promise.all(
    frames.sheets.map(async ({ path: sheet, ...rest }) => ({ ...rest, base64: (await fs.readFile(sheet)).toString('base64') }))
  )
  return { ok: true, ...frames, sheets, sourcePath: job.original ?? null, canTranscribe: job.canTranscribe ?? false }
}

function failure(job: Job, err: unknown): VideoFramesResult {
  if (err instanceof Cancelled || job.abort.signal.aborted) return { ok: false, reason: 'cancelled' }
  return { ok: false, reason: 'failed', error: reasonOf(err) }
}

function extract(jobId: string, job: Job, tools: FfmpegTools, analysis: VideoAnalysis, fps: VideoFps): Promise<PreparedFrames> {
  const pass = (job.extracting ?? Promise.resolve())
    .catch(() => undefined)
    .then(() =>
      extractFrames({ source: job.source!, workDir: job.dir, tools, onProgress: progressFor(jobId), signal: job.abort.signal }, analysis, fpsRate(fps))
    )
  job.extracting = pass
  return pass
}

async function prepareJob(jobId: string, job: Job, tools: FfmpegTools, source: VideoSource, fps: VideoFps): Promise<VideoFramesResult> {
  try {
    await fs.mkdir(job.dir, { recursive: true })
    const { path, original } = await sourcePath(job, source)
    job.source = path
    job.original = original
    const [analysis, canTranscribe] = await Promise.all([
      analyseVideo({ source: path, workDir: job.dir, tools, onProgress: progressFor(jobId), signal: job.abort.signal }),
      hasWhisperFilter(tools.ffmpeg)
    ])
    job.analysis = analysis
    job.duration = analysis.duration
    job.canTranscribe = canTranscribe
    return await framesResult(job, await extract(jobId, job, tools, analysis, fps))
  } catch (err) {
    return failure(job, err)
  }
}

/** The frames of a prepared video again at another rate, reusing its scene changes. */
async function reframe(jobId: string, fps: VideoFps): Promise<VideoFramesResult> {
  const job = jobs.get(jobId)
  const analysis = job?.analysis
  if (!job || !analysis || job.abort.signal.aborted) return { ok: false, reason: 'cancelled' }
  if (!isVideoFps(fps)) return { ok: false, reason: 'failed', error: 'bad frame rate' }
  const tools = locateFfmpeg()
  if (!tools) return { ok: false, reason: 'no-ffmpeg' }
  return track(job, async () => {
    try {
      return await framesResult(job, await extract(jobId, job, tools, analysis, fps))
    } catch (err) {
      return failure(job, err)
    }
  })
}

async function transcribeJob(jobId: string, model: SpeechModelFile, tools: FfmpegTools | null): Promise<VideoTranscriptResult> {
  const job = jobs.get(jobId)
  const source = job?.source
  if (!job || !source || job.abort.signal.aborted) return { ok: false, reason: 'cancelled' }
  const modelPath = model.readyPath()
  if (!modelPath) return { ok: false, reason: 'no-model' }
  if (!tools) return { ok: false, reason: 'failed', error: 'Video needs ffmpeg' }
  try {
    const segments = await track(job, () => transcribe({
      source,
      workDir: join(job.dir, 'speech'),
      tools,
      modelPath,
      duration: job.duration ?? 0,
      signal: job.abort.signal,
      onProgress: (stage, fraction) => broadcast(IPC.VIDEO_PROGRESS, { jobId, stage, fraction })
    }))
    return { ok: true, segments }
  } catch (err) {
    if (err instanceof Cancelled || job.abort.signal.aborted) return { ok: false, reason: 'cancelled' }
    return { ok: false, reason: 'failed', error: reasonOf(err) }
  }
}

/** Video preparation in the main process: frames, sheets, the transcript and the speech model. */
export function registerVideoIpc(): () => void {
  // Folders left by a previous run that quit before sending.
  clearedAtStart = fs.rm(tempRoot(), { recursive: true, force: true }).catch(() => undefined)
  const model = new SpeechModelFile(userDataPath('models'))
  const stopModel = model.onChange((status) => broadcast(IPC.VIDEO_MODEL_CHANGED, status))

  ipcMain.handle(IPC.VIDEO_PREPARE, (_e, jobId: string, source: VideoSource, fps: VideoFps) => prepare(jobId, source, fps))
  ipcMain.handle(IPC.VIDEO_REFRAME, (_e, jobId: string, fps: VideoFps) => reframe(jobId, fps))
  ipcMain.handle(IPC.VIDEO_TRANSCRIBE, (_e, jobId: string) => transcribeJob(jobId, model, locateFfmpeg()))
  ipcMain.handle(IPC.VIDEO_RELEASE, (_e, jobId: string) => release(jobId))
  ipcMain.handle(IPC.VIDEO_MODEL_STATUS, () => model.status())
  ipcMain.handle(IPC.VIDEO_MODEL_DOWNLOAD, () => model.download())
  ipcMain.handle(IPC.VIDEO_MODEL_CANCEL, () => model.cancel())
  ipcMain.handle(IPC.VIDEO_MODEL_REMOVE, () => model.remove())

  return () => {
    stopModel()
    model.cancel()
    for (const id of [...jobs.keys()]) void release(id)
  }
}
