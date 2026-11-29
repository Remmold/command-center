/** The files Passed — delete removes, as the confirm names them: the flow's markdown and HTML twin, and its marks when there are any. */
export function passedFlowFiles(path: string): string[] {
  const name = path.split(/[\\/]/).pop() ?? path
  const stem = name.replace(/\.(?:md|html)$/i, '')
  return [`${stem}.md`, `${stem}.html`, `${stem}.results.txt (if there)`]
}
