import { describe, expect, it } from 'vitest'
import { passedFlowFiles } from './passedFlow'

describe('passedFlowFiles', () => {
  it('names the flow’s markdown, HTML twin and marks, from either file', () => {
    const named = ['board.md', 'board.html', 'board.results.txt (if there)']
    expect(passedFlowFiles('C:\\projects\\test-flows\\command-center\\board.md')).toEqual(named)
    expect(passedFlowFiles('C:/projects/test-flows/command-center/board.html')).toEqual(named)
  })
})
