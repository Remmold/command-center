import { promises as fs } from 'node:fs'
import { join, resolve } from 'node:path'
import { SESSION_INSTRUCTIONS } from '../../shared/freshSession'

async function readIfPresent(path: string): Promise<string | null> {
  try {
    const raw = (await fs.readFile(path, 'utf-8')).trim()
    return raw.length > 0 ? raw : null
  } catch {
    return null
  }
}

/**
 * Builds the system prompt appended to a Google (agy) session:
 * user `~/.claude/CLAUDE.md`, workspace `<cwd>/CLAUDE.md`, and Command Center's `SESSION_INSTRUCTIONS`.
 * Missing files are skipped cleanly.
 */
export async function buildGoogleSystemPrompt(cwd: string, userClaudeDir: string): Promise<string> {
  const userPath = resolve(join(userClaudeDir, 'CLAUDE.md'))
  const workspacePath = resolve(join(cwd, 'CLAUDE.md'))
  const paths = userPath === workspacePath ? [userPath] : [userPath, workspacePath]

  const parts: string[] = []
  for (const file of paths) {
    const text = await readIfPresent(file)
    if (text) parts.push(text)
  }
  parts.push(SESSION_INSTRUCTIONS)
  return parts.join('\n\n')
}
