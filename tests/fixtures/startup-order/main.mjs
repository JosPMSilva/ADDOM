// Registers the main process's handlers the way the app does: before Electron is ready. No window opens.
import { app } from 'electron'

const profile = process.argv.find((arg) => arg.startsWith('--profile='))?.slice('--profile='.length)
app.setPath('userData', profile)
process.env.ADDOM_USER_DATA_PATH = profile

const finish = (result) => {
  console.log(`RESULT ${JSON.stringify(result)}`)
  app.exit(0)
}
const fail = (error) => finish({ error: String(error?.stack || error) })
process.on('unhandledRejection', fail)

// Electron becomes ready only once this file has finished, so everything awaited here runs before that.
try {
  const [{ registerMainProcessIpcHandlers }, { createTerminalSessionManager }] = await Promise.all([
    import('../../../src/main/main-ipc-registration.mjs'),
    import('../../../src/main/tools/terminal-session-manager.mjs'),
  ])
  const readyBefore = app.isReady()
  registerMainProcessIpcHandlers({
    getMainWindow: () => null,
    logStartupEvent: () => {},
    terminalSessionManager: createTerminalSessionManager(),
    workspaceFileWatcher: { setProjectPath: () => {} },
  })
  app.whenReady().then(() => setTimeout(() => finish({ readyBefore }), 500))
} catch (error) {
  fail(error)
}
