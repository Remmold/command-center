import { spawn } from 'node:child_process'

/** A stuck taskkill must not keep a CLI process from its stdin close and kill. */
const KILL_TREE_LIMIT_MS = 2000

export function killTree(pid: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, KILL_TREE_LIMIT_MS)
    const done = (): void => {
      clearTimeout(timer)
      resolve()
    }
    const taskkill = spawn('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true })
    taskkill.on('exit', done)
    taskkill.on('error', done)
  })
}
