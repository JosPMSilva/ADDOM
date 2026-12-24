import { listBackgroundCommands, refreshBackgroundCommands } from './tools/command-tools-background.mjs'

/** Whether an agent background command still runs; the quit check uses it when no window is open. */
export async function hasRunningBackgroundCommands() {
  await refreshBackgroundCommands({ statusOnly: true })
  return listBackgroundCommands().length > 0
}

/**
 * Whether the current window's renderer has reported it is ready; reset for each new window.
 * wait() resolves at the next report, or false after the timeout.
 */
export function createRendererReadySignal() {
  const waiters = new Set()
  let ready = false
  return {
    isReady: () => ready,
    reset() {
      ready = false
    },
    notify() {
      ready = true
      for (const done of [...waiters]) done(true)
    },
    wait(timeoutMs = 30000) {
      return new Promise((resolve) => {
        const done = (reported) => {
          clearTimeout(timer)
          waiters.delete(done)
          resolve(reported)
        }
        const timer = setTimeout(() => done(false), timeoutMs)
        waiters.add(done)
      })
    },
  }
}
