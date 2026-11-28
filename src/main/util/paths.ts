import { app } from 'electron'
import { join } from 'node:path'
import { digestFileName } from '../features/digest'

export function userDataPath(...parts: string[]): string {
  return join(app.getPath('userData'), ...parts)
}

/** The feature digest the main chat reads, alone in its own folder so the chat's read access takes in nothing else of the app's data. */
export function featureDigestFile(): string {
  return userDataPath('feature-digest', digestFileName)
}

/** The kanban snapshot's files, one per kanban project, beside the digest so the main chat's read of the digest folder takes them in (ADR 0012). */
export function kanbanFolder(): string {
  return userDataPath('feature-digest', 'gitlab')
}

/** Where the digest was kept before it had a folder of its own. */
export function legacyFeatureDigestFile(): string {
  return userDataPath(digestFileName)
}

/** The fixed folder the main chat runs in. */
export function mainChatDir(): string {
  return userDataPath('main-chat')
}

export function projectsFile(): string {
  return userDataPath('projects.json')
}

export function appsFile(): string {
  return userDataPath('apps.json')
}

/** Where drift checks write their run files, one JSON file per run (ADR 0005). */
export function driftChecksFolder(): string {
  return userDataPath('drift-checks')
}

/** Where Set up preview sessions write their proposed preview configs, one JSON file per request. */
export function previewDraftsFolder(): string {
  return userDataPath('preview-drafts')
}

/** The 3D service's jobs folder (ADR 0011): requests from gen3d.py, statuses and service.json from the app. */
export function model3dJobsFolder(): string {
  return userDataPath('model3d-jobs')
}

/** Packaging must ship resources/icons as the extra resource "icons". */
export function iconPath(file: string): string {
  if (app.isPackaged) return join(process.resourcesPath, 'icons', file)
  return join(app.getAppPath(), 'resources', 'icons', file)
}
