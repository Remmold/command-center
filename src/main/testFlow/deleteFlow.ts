import { promises as fs } from 'node:fs'
import { basename, extname } from 'node:path'
import type { TestFlowDeleteResult } from '../../shared/testFlow'
import { fileInFolder } from './reader'

const FLOW_EXT = new Set(['.md', '.html'])

/**
 * A passed test flow goes, as Andreas's test-flow rule asks: its markdown, its HTML twin and the marks beside them.
 * Only a feature file in the test-flows folder or one subfolder down; never a standing command list.
 */
export async function deleteTestFlow(folder: string, path: string): Promise<TestFlowDeleteResult> {
  const ext = extname(path).toLowerCase()
  if (!FLOW_EXT.has(ext)) return { refused: 'Only a test flow’s .md or .html can be deleted.' }
  if (/-commands$/i.test(basename(path, extname(path)))) return { refused: 'A standing command list is not a test flow.' }
  const stem = path.slice(0, -ext.length)
  const files = await Promise.all([`${stem}.md`, `${stem}.html`, `${stem}.results.txt`].map((p) => fileInFolder(folder, p)))
  const found = files.filter((f) => f !== null)
  if (found.length === 0) {
    const there = await fs.stat(path).then(() => true, () => false)
    return { refused: there ? 'The file is not in the test-flows folder.' : 'The test flow is already gone.' }
  }
  const deleted: string[] = []
  for (const file of found) {
    await fs.rm(file.path, { force: true })
    deleted.push(basename(file.path))
  }
  return { deleted }
}
