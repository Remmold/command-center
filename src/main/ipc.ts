import { ipcMain, dialog, BrowserWindow, app, shell } from 'electron'
import { promises as fs } from 'node:fs'
import { join, resolve } from 'node:path'
import { IPC } from '../shared/ipc-channels'
import { SESSION_INSTRUCTIONS } from '../shared/freshSession'
import * as workspaces from './workspaces/store'
import * as profiles from './profiles/store'
import { createSidebarGroupsStore } from './sidebarGroups/store'
import { createChatHistoryStore } from './chatHistory/store'
import { isHistoryChange } from '../shared/chatHistory'
import { liveConfigDir } from './observed/turn'
import * as vscodeMatch from './profiles/vscodeMatch'
import { transcriptsDirForCwd, transcriptsDirForWorkspace } from './profiles/transcripts'
import { ObservedService } from './observed/service'
import { observedRefreshMs } from '../shared/observedRefresh'
import * as apps from './apps/store'
import { appManager } from './apps/manager'
import { createPtyManager } from './pty/nodePty'
import { TerminalRegistry } from './pty/terminalRegistry'
import { claudeManager } from './claude/manager'
import { holdQuit } from './quitHold'
import { listProjectFiles } from './files/lister'
import { findMentions } from './files/mentions'
import { saveAsDialog } from './files/save'
import { readProjectFile, writeProjectFile } from './files/io'
import { openWithSystem, readImage, resolveLink } from './files/links'
import { resolveMedia, revealInFolder } from './files/media'
import { registerTestFlowIpc } from './testFlow/service'
import { registerDriftChecksIpc } from './driftChecks/service'
import { registerVideoIpc } from './video/service'
import { appendCustomTitle, cleanSessionTitle, listLocalSessions } from './claude/local-sessions'
import { SubagentWatchService } from './claude/subagentWatch'
import { isTeleportedSession } from './claude/teleport'
import { BoardService } from './board/service'
import { DiscoveryService } from './board/discoveryService'
import { contextReport, readListedFile, startTotals, writeListedFile } from './context/service'
import { getDiff, getStatus, getUntrackedFilePreview } from './git/service'
import { approvalBroker } from './claude/approvals'
import { readDefaultMode, readModelDefaults, readPromptSuggestionsAllowed, saveModelDefaults } from './claude/userSettings'
import { MANAGED_SETTINGS_FILE, readOrganisationLayer, readSettingsFile, saveSettingsFile, settingsTargetProblem } from './claude/settingsFile'
import { SettingsFileWatch } from './claude/settingsWatch'
import { isSettingsObject, isSettingsPatch, type ClaudeSettingsRead, type SettingsLayer, type SettingsLayerFile } from '../shared/claudeSettings'
import type { ApprovalReply } from '../shared/approval'
import { sessionStatusTracker } from './sessions/tracker'
import { recentCommits } from './workBoard/commits'
import { createWorkBoardStore } from './workBoard/store'
import { backgroundProcessTracker } from './sessions/backgroundProcesses'
import { portOpen } from './util/portOpen'
import { isLocalUrl } from '../shared/localPorts'
import { agentSweep } from './claude/agentSweepService'
import { UsageService } from './usage/service'
import { probeUsage } from './usage/probe'
import { probeGoogleUsage } from './usage/googleUsage'
import { buildGoogleSystemPrompt } from './agy/systemPrompt'
import { getGoogleAuthStatus, signInGoogle } from './agy/auth'
import type { RateLimitInfo } from './usage/usageReply'
import { model3dJobsFolder, retiredMainChatDir, userDataPath } from './util/paths'
import { model3dSessionEnv } from './model3d/run'
import { setScreenFocus } from './sessions/screenFocus'
import {
  DEFAULT_PROFILE_ID,
  DEFAULT_PROVIDER,
  GOOGLE_USAGE_PROFILE_ID,
  isSessionProvider,
  type AddWorkspaceResult,
  type AdoptResult,
  type ClaudeStartOptions,
  type UserContentBlock,
  type ModelDefaultsPatch,
  type ScreenFocus,
  type SessionInitEnvelope,
  type SessionRename,
  type RenameResult,
  type CreateTerminalRequest
} from '../shared/types'
import type { RepoIdentityService } from './repoIdentity/service'
import type { StartWithWindowsControl } from './tray/startWithWindows'
import { onZoomChanged, stepZoom, zoomLevel } from './zoom/service'
import { isZoomStep } from '../shared/zoom'

let unsubscribers: Array<() => void> = []

/** The app's one terminal pool (ADR 0006). */
export const terminals = new TerminalRegistry(createPtyManager())

/** A stuck taskkill must never keep the app from quitting. */
const QUIT_KILL_LIMIT_MS = 3000

interface IpcDeps {
  repoIdentities: RepoIdentityService
  startWithWindows: StartWithWindowsControl
}

export function registerIpc({ repoIdentities, startWithWindows }: IpcDeps): void {
  const board = new BoardService(workspaces.list, (model) => {
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) win.webContents.send(IPC.BOARD_CHANGED, model)
    }
  })
  const refreshBoard = (): Promise<void> =>
    board.refresh().then(
      () => undefined,
      (err) => console.error('[board] refresh failed', err)
    )
  const firstRead = refreshBoard()
  ipcMain.handle(IPC.BOARD_GET, async () => {
    await firstRead
    return board.current()
  })
  ipcMain.handle(IPC.BOARD_READ_FILE, (_e, path: string) => board.readFile(path))
  ipcMain.handle(IPC.CONTEXT_REPORT, (_e, workspaceId: string) => contextReport(workspaceId))
  ipcMain.handle(IPC.CONTEXT_START_TOTALS, () => startTotals())
  ipcMain.handle(IPC.CONTEXT_READ_FILE, (_e, workspaceId: string, path: string) => readListedFile(workspaceId, path))
  ipcMain.handle(IPC.CONTEXT_WRITE_FILE, (_e, workspaceId: string, path: string, content: string) => writeListedFile(workspaceId, path, content))
  unsubscribers.push(registerDriftChecksIpc())
  unsubscribers.push(() => board.stop())
  unsubscribers.push(registerVideoIpc())

  const sendAll = (channel: string, payload: unknown): void => {
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) win.webContents.send(channel, payload)
    }
  }
  ipcMain.handle(IPC.START_WITH_WINDOWS_GET, () => startWithWindows.get())
  ipcMain.handle(IPC.START_WITH_WINDOWS_SET, (_e, checked: boolean) => startWithWindows.set(checked === true))
  startWithWindows.onChanged((state) => sendAll(IPC.START_WITH_WINDOWS_CHANGED, state))
  ipcMain.handle(IPC.ZOOM_GET, () => zoomLevel())
  ipcMain.handle(IPC.ZOOM_STEP, (_e, step: unknown) => (isZoomStep(step) ? stepZoom(step) : zoomLevel()))
  onZoomChanged((level) => sendAll(IPC.ZOOM_CHANGED, level))

  const observed = new ObservedService(
    workspaces.list,
    transcriptsDirForWorkspace,
    (sessions) => sendAll(IPC.OBSERVED_CHANGED, sessions),
    (event) => sendAll(IPC.OBSERVED_ITEMS, event),
    observedRefreshMs(process.env)
  )
  observed.start()
  ipcMain.handle(IPC.OBSERVED_LIST, () => observed.list())
  ipcMain.on(IPC.OBSERVED_SET_HOSTED, (_e, sessionIds: string[]) => observed.setHosted(sessionIds))
  ipcMain.handle(IPC.OBSERVED_OPEN, (_e, workspaceId: string, sessionId: string) =>
    observed.open(workspaceId, sessionId)
  )
  ipcMain.on(IPC.OBSERVED_CLOSE, () => observed.close())
  ipcMain.handle(IPC.OBSERVED_TURN, (_e, workspaceId: string, sessionId: string) => observed.turn(workspaceId, sessionId))
  ipcMain.handle(IPC.OBSERVED_READ, (_e, workspaceId: string, sessionId: string) => observed.items(workspaceId, sessionId))
  ipcMain.handle(IPC.OBSERVED_IMAGE, (_e, workspaceId: string, sessionId: string, uuid: string, block: number) =>
    observed.image(workspaceId, sessionId, uuid, block)
  )
  ipcMain.handle(IPC.OBSERVED_LIVE_CONFIG_DIR, async (_e, sessionId: string) =>
    /^[\w-]+$/.test(sessionId) ? liveConfigDir(await profiles.knownConfigDirs(), sessionId) : null
  )
  unsubscribers.push(() => observed.stop())

  const discovery = new DiscoveryService(workspaces.list, (model) => sendAll(IPC.DISCOVERY_CHANGED, model))
  discovery.start()
  ipcMain.handle(IPC.DISCOVERY_GET, () => discovery.current())
  ipcMain.handle(IPC.DISCOVERY_RESCAN, () => discovery.rescan())
  ipcMain.handle(IPC.DISCOVERY_SET_ROOTS, (_e, roots: unknown) => {
    if (!Array.isArray(roots) || !roots.every((r) => typeof r === 'string')) throw new Error('scan roots must be strings')
    return discovery.setRoots(roots)
  })
  unsubscribers.push(() => discovery.stop())

  const workspacesChanged = (): void => {
    void repoIdentities.detectMissing()
    void refreshBoard()
    void observed.workspacesChanged()
    void discovery.rescan()
  }

  // The retired main chat kept a workspace record for its folder; left in place it would show as a workspace.
  void workspaces.list().then(async (all) => {
    const retired = all.find((w) => resolve(w.path).toLowerCase() === resolve(retiredMainChatDir()).toLowerCase())
    if (retired) await workspaces.remove(retired.id)
  })
  ipcMain.handle(IPC.WORKSPACES_LIST, () => workspaces.list())

  ipcMain.handle(IPC.WORKSPACES_ADD_PATH, async (_e, path: unknown): Promise<AddWorkspaceResult> => {
    if (typeof path !== 'string' || path.trim() === '') return { ok: false, error: 'No folder given' }
    const folder = resolve(path.trim())
    const stat = await fs.stat(folder).catch(() => null)
    if (!stat) return { ok: false, error: `${folder} does not exist` }
    if (!stat.isDirectory()) return { ok: false, error: `${folder} is not a folder` }
    const workspace = await workspaces.add(folder, await vscodeMatch.profileForNewWorkspace(folder))
    workspacesChanged()
    return { ok: true, workspace }
  })

  ipcMain.handle(IPC.WORKSPACES_ADD, async (event) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    const result = win
      ? await dialog.showOpenDialog(win, {
          properties: ['openDirectory', 'createDirectory']
        })
      : await dialog.showOpenDialog({
          properties: ['openDirectory', 'createDirectory']
        })
    if (result.canceled || result.filePaths.length === 0) return null
    const added = await workspaces.add(result.filePaths[0], await vscodeMatch.profileForNewWorkspace(result.filePaths[0]))
    workspacesChanged()
    return added
  })

  ipcMain.handle(IPC.WORKSPACES_REMOVE, async (_event, id: string) => {
    await workspaces.remove(id)
    workspacesChanged()
  })

  ipcMain.handle(IPC.WORKSPACES_SET_PROFILE, async (_e, id: string, profileId: string) => {
    const updated = await workspaces.setProfile(id, profileId)
    void observed.workspacesChanged()
    return updated
  })

  ipcMain.handle(IPC.WORKSPACES_SET_PROVIDER, async (_e, id: string, provider: unknown) => {
    if (!isSessionProvider(provider)) return null
    return workspaces.setProvider(id, provider)
  })

  ipcMain.handle(IPC.WORKSPACES_REORDER, (_e, ids: unknown) =>
    workspaces.reorder(Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string') : [])
  )

  const sidebarGroups = createSidebarGroupsStore(app.getPath('userData'))
  ipcMain.handle(IPC.SIDEBAR_GROUPS_LOAD, () => sidebarGroups.load())
  ipcMain.handle(IPC.SIDEBAR_GROUPS_SAVE, (_e, layout: unknown) => sidebarGroups.save(layout))

  const chatHistory = createChatHistoryStore(join(app.getPath('userData'), 'chat-history'))
  ipcMain.on(IPC.CHAT_HISTORY_LOAD, (e) => {
    chatHistory.load().then(
      (items) => {
        e.returnValue = items
      },
      (err) => {
        console.error('could not read the chat history', err)
        e.returnValue = {}
      }
    )
  })
  ipcMain.handle(IPC.CHAT_HISTORY_IMPORT_LEGACY, (_e, entry: unknown) => {
    if (typeof entry !== 'string') throw new Error('the legacy chat history is not text')
    return chatHistory.importLegacy(entry)
  })
  ipcMain.on(IPC.CHAT_HISTORY_APPLY, (_e, paneId: unknown, changes: unknown) => {
    if (typeof paneId !== 'string' || paneId === '' || !Array.isArray(changes)) return
    const valid = changes.filter(isHistoryChange)
    chatHistory.apply(paneId, valid).catch((err) => console.error(`could not save the chat history of ${paneId}`, err))
  })

  ipcMain.handle(IPC.REPO_IDENTITIES_LIST, () => repoIdentities.list())
  ipcMain.handle(IPC.REPO_IDENTITIES_SET_NAME, (_e, key: string, name: string) => repoIdentities.setDisplayName(key, name))
  ipcMain.handle(IPC.REPO_IDENTITIES_SET_ICON, (_e, key: string, icon: unknown) => repoIdentities.setIcon(key, icon))
  ipcMain.handle(IPC.REPO_IDENTITIES_CHOOSE_IMAGE, async (event, key: string) => {
    const options: Electron.OpenDialogOptions = {
      title: 'Choose a repo icon',
      properties: ['openFile'],
      filters: [{ name: 'PNG or SVG image', extensions: ['png', 'svg'] }]
    }
    const win = BrowserWindow.fromWebContents(event.sender)
    const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
    if (result.canceled || result.filePaths.length === 0) return null
    return repoIdentities.importImage(key, result.filePaths[0])
  })
  ipcMain.handle(IPC.REPO_IDENTITIES_DETECT, (_e, key: string) => repoIdentities.detectAgain(key))
  ipcMain.on(IPC.REPO_IDENTITIES_SET_RENDERED, (_e, key: string, dataUrl: string) => {
    repoIdentities.setRendered(key, dataUrl).catch((err) => console.error('[repo icons] could not keep drawn icon', err))
  })

  ipcMain.handle(IPC.PROFILES_LIST, () => profiles.list())
  ipcMain.handle(IPC.PROFILES_CREATE, (_e, name: string) => profiles.create(name))
  ipcMain.handle(IPC.PROFILES_RENAME, (_e, id: string, name: string) => profiles.rename(id, name))
  ipcMain.handle(IPC.PROFILES_SUGGESTIONS, () => profiles.suggestions())
  const adopted = (result: AdoptResult): AdoptResult => {
    if (result.ok) usage.refresh()
    return result
  }
  ipcMain.handle(IPC.PROFILES_ADOPT, async (_e, path: string) => adopted(await profiles.adopt(path)))
  ipcMain.handle(IPC.PROFILES_CHOOSE_FOLDER, async (event) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    const options: Electron.OpenDialogOptions = { title: 'Use existing Claude folder', properties: ['openDirectory'] }
    const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
    if (result.canceled || result.filePaths.length === 0) return null
    return adopted(await profiles.adopt(result.filePaths[0]))
  })
  const stringList = (ids: unknown): string[] => (Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string') : [])
  ipcMain.handle(IPC.VSCODE_MATCH_GET, () => vscodeMatch.current())
  ipcMain.handle(IPC.VSCODE_MATCH_DISMISS, (_e, keys: unknown) => vscodeMatch.dismiss(stringList(keys)))
  ipcMain.handle(IPC.VSCODE_MATCH_DISMISS_NOTICE, () => vscodeMatch.dismissNotice())
  ipcMain.handle(IPC.VSCODE_MATCH_APPLY, async (_e, ids: unknown) => {
    const result = await vscodeMatch.useVsCodeAccounts(stringList(ids))
    usage.refresh()
    void observed.workspacesChanged()
    return result
  })
  ipcMain.handle(IPC.PROFILES_REMOVE, async (_e, id: string) => {
    const removed = await profiles.remove(id)
    if (removed) usage.refresh()
    return removed
  })
  ipcMain.handle(IPC.GOOGLE_AUTH_STATUS, () => getGoogleAuthStatus())
  ipcMain.handle(IPC.GOOGLE_AUTH_SIGN_IN, async () => {
    const result = await signInGoogle()
    if (result.ok) usage.refresh(GOOGLE_USAGE_PROFILE_ID)
    return result
  })

  const usage = new UsageService({
    listProfiles: profiles.list,
    envFor: async (profileId) => (await profiles.prepareSession(profileId)).env,
    probe: probeUsage,
    probeGoogle: probeGoogleUsage,
    probeDir: userDataPath('usage-probe'),
    onChange: (all) => sendAll(IPC.USAGE_CHANGED, all)
  })
  usage.start()
  ipcMain.handle(IPC.USAGE_LIST, () => usage.list())
  ipcMain.on(IPC.USAGE_REFRESH, (_e, profileId?: unknown) => usage.refresh(typeof profileId === 'string' ? profileId : undefined))
  unsubscribers.push(
    () => usage.stop(),
    claudeManager.onEvent((paneId, event) => {
      const type = (event as { type?: unknown } | null)?.type
      if (claudeManager.providerOf(paneId) === 'google') {
        if (type === 'result') usage.turnEnded(GOOGLE_USAGE_PROFILE_ID)
        return
      }
      if (type === 'result') usage.turnEnded(claudeManager.profileOf(paneId))
      else if (type === 'rate_limit_event') {
        const info = (event as { rate_limit_info?: RateLimitInfo }).rate_limit_info
        if (info) usage.rateLimitEvent(claudeManager.profileOf(paneId), info)
      }
    })
  )

  ipcMain.handle(IPC.FILES_LIST, (_event, cwd: string) => listProjectFiles(cwd))
  ipcMain.handle(IPC.FILES_MENTIONS, (_event, cwd: string, query: string) => findMentions(cwd, query))

  // Managed apps (machine-wide launchers/servers — independent of any project)
  ipcMain.handle(IPC.APPS_LIST, () => apps.list())
  ipcMain.handle(IPC.APPS_ADD, (_e, app: Parameters<typeof apps.add>[0]) => apps.add(app))
  ipcMain.handle(IPC.APPS_REMOVE, (_e, id: string) => apps.remove(id))
  ipcMain.handle(IPC.APPS_START, async (_e, id: string, update?: boolean) => {
    const app = (await apps.list()).find((a) => a.id === id)
    if (!app) return { ok: false, error: 'unknown app' }
    return appManager.start(app, Boolean(update))
  })
  ipcMain.handle(IPC.APPS_STOP, async (_e, id: string) => {
    const app = (await apps.list()).find((a) => a.id === id)
    if (!app) return { ok: false, error: 'unknown app' }
    return appManager.stop(app)
  })
  ipcMain.handle(IPC.APPS_STATUS, async () => appManager.status(await apps.list()))

  unsubscribers.push(
    appManager.onOutput((id, data) => {
      for (const win of BrowserWindow.getAllWindows()) {
        if (!win.isDestroyed()) win.webContents.send(IPC.APPS_OUTPUT, { id, data })
      }
    })
  )
  unsubscribers.push(
    appManager.onExit((id, exitCode) => {
      for (const win of BrowserWindow.getAllWindows()) {
        if (!win.isDestroyed()) win.webContents.send(IPC.APPS_EXIT, { id, exitCode })
      }
    })
  )

  // Terminals: one pool in main; the Shell drawer and the Processes view attach (ADR 0006)
  ipcMain.handle(IPC.TERMINALS_LIST, () => terminals.list())
  ipcMain.handle(IPC.TERMINALS_CREATE, (_e, request: CreateTerminalRequest) => terminals.create(request))
  ipcMain.handle(IPC.TERMINALS_ATTACH, (_e, id: string) => terminals.attach(id))
  ipcMain.on(IPC.TERMINALS_WRITE, (_e, id: string, data: string) => terminals.write(id, data))
  ipcMain.on(IPC.TERMINALS_RESIZE, (_e, id: string, cols: number, rows: number) => terminals.resize(id, cols, rows))
  ipcMain.on(IPC.TERMINALS_RENAME, (_e, id: string, label: string) => terminals.rename(id, label))
  ipcMain.handle(IPC.TERMINALS_RESTART, (_e, id: string) => terminals.restart(id))
  ipcMain.handle(IPC.TERMINALS_STOP, (_e, id: string) => terminals.stop(id))
  ipcMain.on(IPC.TERMINALS_CLOSE, (_e, id: string) => void terminals.close(id))

  unsubscribers.push(
    terminals.onData((id, data) => {
      for (const win of BrowserWindow.getAllWindows()) {
        if (!win.isDestroyed()) win.webContents.send(IPC.TERMINALS_DATA, { id, data })
      }
    })
  )
  unsubscribers.push(
    terminals.onChanged((list) => {
      for (const win of BrowserWindow.getAllWindows()) {
        if (!win.isDestroyed()) win.webContents.send(IPC.TERMINALS_CHANGED, list)
      }
    })
  )

  // Hosted sessions (Claude stream-json or Google ACP)
  ipcMain.handle(IPC.CLAUDE_START, async (_e, options: ClaudeStartOptions) => {
    const workspace = await workspaces.findByPath(options.cwd)
    const provider = options.provider ?? workspace?.defaultProvider ?? DEFAULT_PROVIDER
    if (provider === 'google') {
      const systemPromptAppend = await buildGoogleSystemPrompt(options.cwd, profiles.defaultConfigDir())
      const started = claudeManager.start({ ...options, provider, systemPromptAppend })
      return started.ok ? { ...started, profileId: claudeManager.profileOf(options.paneId) } : started
    }
    if (!workspace) console.warn('[profiles] no workspace at', options.cwd, '- session runs on Default')
    const { profileId, env } = await profiles.prepareSession(workspace?.profileId ?? DEFAULT_PROFILE_ID)
    const teleported = options.resumeSessionId ? await isTeleportedSession(await transcriptsDirForCwd(options.cwd), options.resumeSessionId) : false
    const allowed = await readPromptSuggestionsAllowed(join((await profiles.get(profileId)).configDir, 'settings.json'))
    const promptSuggestions = options.promptSuggestions !== false && allowed
    const profileEnv = { ...env, ...model3dSessionEnv(model3dJobsFolder(), options.paneId) }
    const started = claudeManager.start({ ...options, provider, promptSuggestions, profileEnv, profileId, teleported, extraArgs: [`--append-system-prompt=${SESSION_INSTRUCTIONS}`] })
    return started.ok ? { ...started, profileId: claudeManager.profileOf(options.paneId) } : started
  })
  ipcMain.handle(IPC.CLAUDE_PROCESS_PROFILE, (_e, paneId: string) => (claudeManager.isAlive(paneId) ? claudeManager.profileOf(paneId) : null))
  ipcMain.handle(
    IPC.CLAUDE_CONTROL,
    (_e, paneId: string, subtype: string, fields?: Record<string, unknown>) =>
      claudeManager.control(paneId, subtype, fields)
  )
  ipcMain.handle(IPC.CLAUDE_GET_INIT, (_e, paneId: string) => claudeManager.initOf(paneId))
  // App-made profiles hard-link Default's settings.json; an adopted folder keeps its own and is never written to.
  const userSettingsFile = (): string => join(profiles.defaultConfigDir(), 'settings.json')
  ipcMain.handle(IPC.CLAUDE_READ_DEFAULTS, async (_e, profileId: string) => {
    const profile = await profiles.get(profileId)
    return readModelDefaults(join(profile.configDir, 'settings.json'))
  })
  ipcMain.handle(IPC.CLAUDE_DEFAULT_PERMISSION_MODE, async (_e, cwd: string) => {
    const workspace = await workspaces.findByPath(cwd)
    const profile = await profiles.get(workspace?.profileId ?? DEFAULT_PROFILE_ID)
    return readDefaultMode(join(profile.configDir, 'settings.json'))
  })
  ipcMain.handle(IPC.CLAUDE_SAVE_DEFAULTS, (_e, patch: ModelDefaultsPatch) => saveModelDefaults(userSettingsFile(), patch))
  const layerFile = async (layer: SettingsLayer, path: string): Promise<SettingsLayerFile> => ({ layer, path, snapshot: await readSettingsFile(path) })
  const settingsWatch = new SettingsFileWatch((change) => sendAll(IPC.CLAUDE_SETTINGS_CHANGED, change))
  unsubscribers.push(() => settingsWatch.clear())
  // A read that finishes after a newer read or an unwatch must not watch its files.
  let watchTurn = 0
  ipcMain.handle(IPC.CLAUDE_SETTINGS_READ, async (_e, profileId: string, workspaceId: string | null): Promise<ClaudeSettingsRead> => {
    const turn = ++watchTurn
    const profile = await profiles.get(profileId)
    const workspace = workspaceId ? (await workspaces.list()).find((w) => w.id === workspaceId) : undefined
    const remoteFile = join(profile.configDir, 'remote-settings.json')
    const [account, keybindings, repo, local, organisation, ...organisationFiles] = await Promise.all([
      layerFile('account', join(profile.configDir, 'settings.json')),
      layerFile('account', join(profile.configDir, 'keybindings.json')),
      workspace ? layerFile('repo', join(workspace.path, '.claude', 'settings.json')) : null,
      workspace ? layerFile('local', join(workspace.path, '.claude', 'settings.local.json')) : null,
      readOrganisationLayer(remoteFile, MANAGED_SETTINGS_FILE),
      ...[remoteFile, MANAGED_SETTINGS_FILE].map(async (path) => ({ path, snapshot: await readSettingsFile(path) }))
    ])
    if (turn === watchTurn) settingsWatch.set([account, keybindings, repo, local, ...organisationFiles].filter((file) => file !== null))
    return { account: { ...account, profileId: profile.id }, keybindings, repo, local, organisation }
  })
  ipcMain.on(IPC.CLAUDE_SETTINGS_UNWATCH, () => {
    watchTurn++
    settingsWatch.clear()
  })
  ipcMain.handle(IPC.CLAUDE_SETTINGS_SAVE, async (_e, path: unknown, base: unknown, patch: unknown) => {
    if (typeof path !== 'string' || !isSettingsObject(base) || !isSettingsPatch(patch)) return { ok: false, error: 'malformed save' }
    const problem = await settingsTargetProblem(path, {
      configDirs: (await profiles.list()).map((p) => p.configDir),
      workspacePaths: (await workspaces.list()).map((w) => w.path)
    })
    if (problem) return { ok: false, error: problem }
    const saved = await saveSettingsFile(path, base, patch)
    if (saved.ok) settingsWatch.saved({ path, snapshot: saved.snapshot })
    return saved
  })
  ipcMain.on(
    IPC.CLAUDE_SEND,
    (
      _e,
      paneId: string,
      content: UserContentBlock[],
      uuid: string
    ) => claudeManager.send(paneId, content, uuid)
  )

  ipcMain.handle(IPC.CLAUDE_LIST_LOCAL_SESSIONS, async (_e, cwd: string) =>
    listLocalSessions(await transcriptsDirForCwd(cwd))
  )
  const subagents = new SubagentWatchService(transcriptsDirForCwd, (event) => sendAll(IPC.SUBAGENTS_ITEMS, event))
  ipcMain.on(IPC.SUBAGENTS_WATCH, (_e, source: unknown) => void subagents.watch(source))
  ipcMain.on(IPC.SUBAGENTS_UNWATCH, (_e, source: unknown) => subagents.unwatch(source))
  ipcMain.on(IPC.SUBAGENTS_OPEN, (_e, target: unknown) => subagents.open(target))
  ipcMain.on(IPC.SUBAGENTS_CLOSE, (_e, target: unknown) => subagents.close(target))
  unsubscribers.push(() => subagents.stopAll())
  ipcMain.handle(IPC.CLAUDE_RENAME_SESSION, async (_e, rename: SessionRename): Promise<RenameResult> => {
    const title = cleanSessionTitle(rename.title)
    if (!title) return { ok: false, error: 'title must be non-empty' }
    // A running CLI writes the transcript itself; appending beside it would race its writes.
    if (rename.paneId && claudeManager.isAlive(rename.paneId)) {
      const told = await claudeManager.control(rename.paneId, 'rename_session', { title, source: 'host', session_id: rename.sessionId })
      return told.ok ? { ok: true, title } : { ok: false, error: told.error }
    }
    const written = await appendCustomTitle(await transcriptsDirForCwd(rename.cwd), rename.sessionId, title)
    return written ? { ok: true, title } : { ok: false, error: 'no transcript to rename' }
  })

  ipcMain.handle(IPC.FILES_SAVE_AS, async (event, suggestedName: string, content: string) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    return saveAsDialog(win, suggestedName, content)
  })

  ipcMain.handle(IPC.FILES_READ, (_e, cwd: string, relativePath: string) =>
    readProjectFile(cwd, relativePath)
  )
  ipcMain.handle(IPC.FILES_WRITE, (_e, cwd: string, relativePath: string, content: string) =>
    writeProjectFile(cwd, relativePath, content)
  )
  ipcMain.handle(IPC.FILES_RESOLVE_LINK, (_e, cwd: string, path: string) => resolveLink(cwd, path))
  ipcMain.handle(IPC.FILES_READ_IMAGE, (_e, path: string) => readImage(path))
  ipcMain.handle(IPC.FILES_OPEN_WITH_SYSTEM, (_e, path: string) => openWithSystem(path))
  ipcMain.handle(IPC.MEDIA_RESOLVE, (_e, cwd: string, paths: string[]) => resolveMedia(cwd, paths))
  ipcMain.handle(IPC.MEDIA_REVEAL, (_e, path: string) => revealInFolder(path))
  unsubscribers.push(registerTestFlowIpc())

  ipcMain.handle(IPC.GIT_STATUS, (_e, cwd: string) => getStatus(cwd))
  ipcMain.handle(
    IPC.GIT_DIFF,
    (_e, cwd: string, path: string, staged: boolean, untracked?: boolean) =>
      untracked ? getUntrackedFilePreview(cwd, path) : getDiff(cwd, path, staged)
  )
  ipcMain.on(IPC.CLAUDE_INTERRUPT, (_e, paneId: string) => claudeManager.interrupt(paneId))
  ipcMain.on(IPC.CLAUDE_STOP, (_e, paneId: string) => claudeManager.stop(paneId))

  unsubscribers.push(
    claudeManager.onEvent((paneId, event) => {
      const envelope = { paneId, profileId: claudeManager.profileOf(paneId), event }
      for (const win of BrowserWindow.getAllWindows()) {
        if (!win.isDestroyed()) win.webContents.send(IPC.CLAUDE_EVENT, envelope)
      }
    })
  )
  unsubscribers.push(
    claudeManager.onInit((paneId, init) => {
      const envelope: SessionInitEnvelope = { paneId, profileId: claudeManager.profileOf(paneId), init }
      for (const win of BrowserWindow.getAllWindows()) {
        if (!win.isDestroyed()) win.webContents.send(IPC.CLAUDE_INIT, envelope)
      }
    })
  )
  unsubscribers.push(
    claudeManager.onExit((paneId, exitCode) => {
      for (const win of BrowserWindow.getAllWindows()) {
        if (!win.isDestroyed()) win.webContents.send(IPC.CLAUDE_EXIT, { paneId, exitCode })
      }
    })
  )

  claudeManager.setIncomingHandlerFactory((paneId) => approvalBroker.handlerFor(paneId))
  unsubscribers.push(
    approvalBroker.onRaised((request) => {
      sessionStatusTracker.apply(request.paneId, { kind: 'permission-raised', requestId: request.requestId })
      for (const win of BrowserWindow.getAllWindows()) {
        if (!win.isDestroyed()) win.webContents.send(IPC.APPROVAL_REQUEST, request)
      }
    }),
    approvalBroker.onSettled((settled) => {
      sessionStatusTracker.apply(settled.paneId, { kind: 'permission-resolved', requestId: settled.requestId })
      for (const win of BrowserWindow.getAllWindows()) {
        if (!win.isDestroyed()) win.webContents.send(IPC.APPROVAL_SETTLED, settled)
      }
    })
  )

  const workBoard = createWorkBoardStore({
    file: userDataPath('work-board.json'),
    repoNameOf: async (cwd) => (await workspaces.findByPath(cwd))?.repoName
  })
  const workBoardRead = workBoard.load()
  unsubscribers.push(
    claudeManager.onSpawn((paneId, cwd) => sessionStatusTracker.spawned(paneId, cwd)),
    claudeManager.onSend((paneId) => sessionStatusTracker.apply(paneId, { kind: 'user-message' })),
    claudeManager.onEvent((paneId, event) => sessionStatusTracker.apply(paneId, { kind: 'claude-event', event })),
    claudeManager.onExit((paneId) => sessionStatusTracker.apply(paneId, { kind: 'exit' })),
    claudeManager.onSpawn((paneId, cwd) => agentSweep.spawned(paneId, cwd)),
    claudeManager.onEvent((paneId, event) => agentSweep.event(paneId, event)),
    claudeManager.onExit((paneId) => agentSweep.exited(paneId)),
    agentSweep.onEnded((paneId, taskId) => sessionStatusTracker.apply(paneId, { kind: 'agent-ended', taskId })),
    claudeManager.onSpawn((paneId, cwd) => workBoard.spawned(paneId, cwd)),
    claudeManager.onEvent((paneId, event) => workBoard.event(paneId, event)),
    workBoard.onChange((view) => {
      for (const win of BrowserWindow.getAllWindows()) {
        if (!win.isDestroyed()) win.webContents.send(IPC.WORK_BOARD_CHANGED, view)
      }
    }),
    claudeManager.onSpawn((paneId) => backgroundProcessTracker.spawned(paneId)),
    claudeManager.onEvent((paneId, event) => backgroundProcessTracker.event(paneId, event)),
    claudeManager.onExit((paneId) => backgroundProcessTracker.exited(paneId)),
    backgroundProcessTracker.onChange((entry) => {
      for (const win of BrowserWindow.getAllWindows()) {
        if (!win.isDestroyed()) win.webContents.send(IPC.BACKGROUND_PROCESSES_CHANGED, entry)
      }
    }),
    () => agentSweep.stop(),
    sessionStatusTracker.onChange((entry) => {
      for (const win of BrowserWindow.getAllWindows()) {
        if (!win.isDestroyed()) win.webContents.send(IPC.SESSION_STATUS_CHANGED, entry)
      }
    })
  )
  agentSweep.start()
  ipcMain.handle(IPC.SESSION_STATUS_LIST, () => sessionStatusTracker.list())
  ipcMain.handle(IPC.WORK_BOARD_LIST, async () => {
    await workBoardRead
    return workBoard.list()
  })
  ipcMain.on(IPC.WORK_BOARD_DISMISS, (_e, key: unknown, text: unknown) => {
    if (typeof key === 'string' && typeof text === 'string') workBoard.dismiss(key, text)
  })
  ipcMain.handle(IPC.WORK_BOARD_COMMITS, async (_e, ids: unknown) => {
    if (!Array.isArray(ids)) return []
    const wanted = new Set(ids.filter((id): id is string => typeof id === 'string'))
    return recentCommits((await workspaces.list()).filter((w) => wanted.has(w.id)))
  })
  ipcMain.handle(IPC.BACKGROUND_PROCESSES_LIST, () => backgroundProcessTracker.list())
  ipcMain.handle(IPC.BACKGROUND_PROCESSES_PORT_OPEN, (_e, port: number) => Number.isInteger(port) && port >= 1 && port <= 65535 && portOpen(port))
  ipcMain.handle(IPC.BACKGROUND_PROCESSES_OPEN_IN_BROWSER, async (_e, url: string): Promise<string | null> => {
    if (typeof url !== 'string' || !isLocalUrl(url)) return 'Not a local address'
    try {
      await shell.openExternal(url)
      return null
    } catch (err) {
      return err instanceof Error ? err.message : String(err)
    }
  })
  ipcMain.on(IPC.SESSION_SCREEN_FOCUS, (_e, focus: ScreenFocus) => setScreenFocus(focus))

  ipcMain.handle(IPC.APPROVAL_LIST, () => approvalBroker.list())
  ipcMain.on(IPC.APPROVAL_RESPOND, (_e, requestId: string, reply: ApprovalReply) => {
    approvalBroker.respond(requestId, reply)
  })

  holdQuit(
    app,
    () => {
      const terminalsClosed = terminals.closeAll()
      const killed = claudeManager.stopAll()
      claudeManager.setIncomingHandlerFactory(null)
      for (const u of unsubscribers) u()
      unsubscribers = []
      return Promise.all([terminalsClosed, killed, workBoard.flush()]).then(() => undefined)
    },
    QUIT_KILL_LIMIT_MS
  )
}
