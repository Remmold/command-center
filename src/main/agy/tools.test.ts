import { describe, expect, it } from 'vitest'
import { extractToolResult, mapAcpTool } from './tools'

describe('ACP tool mapping', () => {
  it('maps run_command to Bash with command and description', () => {
    expect(
      mapAcpTool({
        name: 'run_command',
        args: { CommandLine: 'echo hi', WaitMsBeforeAsync: 5000, toolSummary: 'Echo hi' },
        title: 'echo hi'
      })
    ).toEqual({
      name: 'Bash',
      input: { command: 'echo hi', description: 'Echo hi' },
      description: 'Echo hi'
    })
  })

  it('maps write_file, edit_file, and read_file to Write, Edit, and Read with Claude field names', () => {
    expect(
      mapAcpTool({
        name: 'write_file',
        args: { Path: '/C:/work/demo/hello.txt', Content: 'hi', Overwrite: true }
      })
    ).toEqual({
      name: 'Write',
      input: { file_path: 'C:/work/demo/hello.txt', content: 'hi' },
      description: 'C:/work/demo/hello.txt'
    })

    expect(
      mapAcpTool({
        name: 'edit_file',
        args: { Path: 'C:\\work\\demo\\a.ts', Target: 'old', Replacement: 'new' }
      })
    ).toEqual({
      name: 'Edit',
      input: { file_path: 'C:\\work\\demo\\a.ts', old_string: 'old', new_string: 'new' },
      description: 'C:\\work\\demo\\a.ts'
    })

    expect(
      mapAcpTool({
        name: 'read_file',
        args: { Path: 'C:\\work\\demo\\a.ts', StartLine: 10, EndLine: 25 }
      })
    ).toEqual({
      name: 'Read',
      input: { file_path: 'C:\\work\\demo\\a.ts', offset: 10, limit: 16 },
      description: 'C:\\work\\demo\\a.ts'
    })
  })

  it('keeps unknown tool names and raw args untouched', () => {
    expect(mapAcpTool({ name: 'search_web', args: { query: 'acp' }, title: 'Search web' })).toEqual({
      name: 'search_web',
      input: { query: 'acp' },
      description: 'Search web'
    })
  })

  it('extracts command output text and unified diffs from tool_call_update', () => {
    expect(
      extractToolResult({
        status: 'completed',
        content: [{ type: 'content', content: { type: 'text', text: 'Command output:\nhi\n' } }]
      })
    ).toEqual({ content: 'Command output:\nhi\n', isError: false })

    const diffRes = extractToolResult({
      status: 'completed',
      content: [{ type: 'diff', path: '/C:/work/demo/a.ts', oldText: 'const a = 1\n', newText: 'const a = 2\n' }]
    })
    expect(diffRes.isError).toBe(false)
    expect(diffRes.content).toContain('-const a = 1')
    expect(diffRes.content).toContain('+const a = 2')
  })
})
