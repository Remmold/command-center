import type { RestartReply, UpdateStatus } from '../../shared/types'
import { busyPanes, reduceBusy, type BusyEvent, type BusyState } from './busyGate'
import { autoRestartAt, clickRestart, INITIAL_RESTART, reduceRestart, type RestartState } from './restartPlan'

/** What the controller needs from electron-updater; tests and the fake CLI pass a fake. */
/** How long nothing must be busy before a restart asked for "when they're done" goes ahead: room for a reply to the last turn. */
export const RESTART_WHEN_IDLE_GRACE_MS = 15_000

export interface UpdaterPort {
  /** Resolves once the check is done; a found update downloads on its own and is reported by `onDownloaded`. */
  check(): Promise<void>
  onDownloaded(cb: (version: string) => void): void
  quitAndInstall(): void
}

export interface Clock {
  now(): number
  setTimeout(fn: () => void, ms: number): unknown
  clearTimeout(handle: unknown): void
  setInterval(fn: () => void, ms: number): unknown
}

export interface UpdateControllerOptions {
  updater: UpdaterPort
  clock: Clock
  version: string
  idleMs: number
  /** The grace before a restart asked for "when they're done"; RESTART_WHEN_IDLE_GRACE_MS unless a test shortens it. */
  whenIdleMs?: number
  checkEveryMs: number
  /** This launch follows a restart to update. */
  afterUpdate?: boolean
  /** Restart by itself once idle; off leaves the install to a click or the next quit. */
  autoRestart: boolean
  /** Asked before every restart to install; false leaves the app running. */
  confirmRestart?: () => Promise<boolean>
  /** Runs right before the app quits to install. */
  beforeRestart?: () => void
}

export interface UpdateController {
  start(): void
  feed(event: BusyEvent): void
  check(): Promise<void>
  /** A click on Restart to update; `force` is the answer to the busy question. */
  restart(force: boolean): RestartReply
  setAutoRestart(on: boolean): void
  /** Restart to install as soon as no chat is busy, once; false calls it off. */
  restartWhenIdle(on: boolean): void
  status(): UpdateStatus
  onChange(cb: (status: UpdateStatus) => void): () => void
}

export function createUpdateController(options: UpdateControllerOptions): UpdateController {
  const { updater, clock, idleMs } = options
  let busy: BusyState = {}
  let plan: RestartState = { ...INITIAL_RESTART, idleSince: clock.now() }
  let status: UpdateStatus = { version: options.version, lastCheck: null, checking: false, downloaded: null, error: null, afterUpdate: options.afterUpdate ?? false, autoRestart: options.autoRestart, restartWhenIdle: false }
  let timer: unknown = null
  let listeners: ((s: UpdateStatus) => void)[] = []

  const publish = (next: Partial<UpdateStatus>): void => {
    status = { ...status, ...next }
    for (const cb of listeners) cb(status)
  }

  const installNow = (): void => {
    options.beforeRestart?.()
    updater.quitAndInstall()
  }

  // While the question is up, another restart waits on its answer instead of asking again.
  let asking = false

  // electron-updater starts the installer before it quits, so the question comes before quitAndInstall.
  const install = (): void => {
    if (!options.confirmRestart) {
      installNow()
      return
    }
    if (asking) return
    asking = true
    void options.confirmRestart().then(
      (ok) => {
        asking = false
        if (ok) installNow()
        else if (status.restartWhenIdle) publish({ restartWhenIdle: false })
      },
      (err) => {
        asking = false
        console.error('[update] restart confirm failed', err)
      }
    )
  }

  const schedule = (): void => {
    if (timer !== null) clock.clearTimeout(timer)
    timer = null
    const wait = status.restartWhenIdle ? (options.whenIdleMs ?? RESTART_WHEN_IDLE_GRACE_MS) : status.autoRestart ? idleMs : null
    if (wait === null) return
    const at = autoRestartAt(plan, wait)
    if (at === null) return
    timer = clock.setTimeout(() => {
      timer = null
      install()
    }, Math.max(0, at - clock.now()))
  }

  updater.onDownloaded((version) => {
    plan = reduceRestart(plan, { kind: 'downloaded', version, at: clock.now() })
    schedule()
    publish({ downloaded: version })
  })

  const check = async (): Promise<void> => {
    publish({ checking: true })
    try {
      await updater.check()
      publish({ checking: false, lastCheck: clock.now(), error: null })
    } catch (err) {
      publish({ checking: false, lastCheck: clock.now(), error: (err as Error).message })
    }
  }

  return {
    start() {
      void check()
      clock.setInterval(() => void check(), options.checkEveryMs)
    },
    feed(event) {
      const wasBusy = busyPanes(busy).length > 0
      busy = reduceBusy(busy, event)
      const isBusy = busyPanes(busy).length > 0
      if (wasBusy === isBusy) return
      plan = reduceRestart(plan, { kind: 'busy', busy: isBusy, at: clock.now() })
      schedule()
    },
    check,
    restart(force) {
      const decision = clickRestart(plan, force ? [] : busyPanes(busy))
      if (decision.kind === 'restart') install()
      return decision
    },
    setAutoRestart(on) {
      // Ticking the box must not restart at once over an update that has long been waiting: the idle timer starts now.
      if (on && plan.idleSince !== null) plan = { ...plan, idleSince: clock.now() }
      publish({ autoRestart: on })
      schedule()
    },
    restartWhenIdle(on) {
      // Waiting starts now, so an update that sat through an idle stretch does not go at once.
      if (on && plan.idleSince !== null) plan = { ...plan, idleSince: clock.now() }
      publish({ restartWhenIdle: on })
      schedule()
    },
    status: () => status,
    onChange(cb) {
      listeners.push(cb)
      return () => {
        listeners = listeners.filter((c) => c !== cb)
      }
    }
  }
}
