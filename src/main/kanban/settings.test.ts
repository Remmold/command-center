import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createKanbanSettings } from './settings'

const URL_ = 'https://git.toxicrainstudios.com/junior/kanban-board'
let dir: string
let file: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'cc-kanban-settings-'))
  file = join(dir, 'kanban-settings.json')
})
afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

describe('the kanban settings', () => {
  it('start empty', async () => {
    expect(await createKanbanSettings(file).list()).toEqual([])
  })

  it('keep an added project across a restart, and drop a removed one', async () => {
    const settings = createKanbanSettings(file)
    expect(await settings.add(`${URL_}/`, 'w1')).toEqual({ ok: true, project: { url: URL_, workspaceId: 'w1' } })
    expect(await createKanbanSettings(file).list()).toEqual([{ url: URL_, workspaceId: 'w1' }])
    expect(await settings.remove(URL_)).toBe(true)
    expect(await createKanbanSettings(file).list()).toEqual([])
    expect(JSON.parse(readFileSync(file, 'utf-8'))).toEqual({ projects: [] })
  })

  it('refuse a URL that names no project, and a project already listed', async () => {
    const settings = createKanbanSettings(file)
    expect(await settings.add('git.toxicrainstudios.com/junior', 'w1')).toMatchObject({ ok: false })
    expect(await settings.add('https://git.toxicrainstudios.com/junior', 'w1')).toMatchObject({ ok: false })
    expect(await settings.add('https://git.toxicrainstudios.com/--hostname/x', 'w1')).toMatchObject({ ok: false })
    await settings.add(URL_, 'w1')
    expect(await settings.add(`${URL_}/-/boards`, 'w2')).toEqual({ ok: false, error: 'That project is already listed.' })
    expect(await settings.list()).toHaveLength(1)
  })

  it('store the project as https://host/path, so no query, fragment, board path or line break is kept', async () => {
    const settings = createKanbanSettings(file)
    const added = await settings.add('HTTPS://Git.ToxicRainStudios.com/junior/kanban-board.git/-/boards/3?x=1%0Aevil#top', 'w1')
    expect(added).toEqual({ ok: true, project: { url: URL_, workspaceId: 'w1' } })
    expect(await createKanbanSettings(file).list()).toEqual([{ url: URL_, workspaceId: 'w1' }])
  })

  it('refuse a project for a workspace that is not listed, and keep nothing', async () => {
    const settings = createKanbanSettings(file, async (id) => id === 'w1')
    expect(await settings.add(URL_, 'gone')).toEqual({ ok: false, error: 'Choose a workspace for the project.' })
    expect(await createKanbanSettings(file).list()).toEqual([])
    expect(await settings.add(URL_, 'w1')).toMatchObject({ ok: true })
  })

  it('read a damaged file as an empty list', async () => {
    writeFileSync(file, '{ not json')
    expect(await createKanbanSettings(file).list()).toEqual([])
  })
})
