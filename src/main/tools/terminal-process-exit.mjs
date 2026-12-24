// Windows only: node-pty reports a terminal's end from its own thread. When that report arrives while
// Electron is shutting down, node-pty aborts the whole app (github.com/microsoft/node-pty/issues/951),
// so quitting waits until every terminal it closed has reported.
const started = new Set()

function hasReported(terminal) {
  const agent = terminal._agent
  // Without a process id the terminal never started, so no report will come.
  return !agent || agent.exitCode !== undefined || !(agent.innerPid > 0)
}

export function trackTerminalProcess(terminal, platform = process.platform) {
  if (platform !== 'win32' || !terminal) return terminal
  for (const earlier of started) if (earlier._agent?.exitCode !== undefined) started.delete(earlier)
  started.add(terminal)
  return terminal
}

/** Resolves true once every started terminal has ended, or false when `timeoutMs` runs out first. */
export async function waitForTerminalProcesses(timeoutMs = 2_000) {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    for (const terminal of started) if (hasReported(terminal)) started.delete(terminal)
    if (started.size === 0) return true
    if (Date.now() >= deadline) return false
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
}
