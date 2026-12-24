import { BrowserWindow, ipcMain } from 'electron'
import { handleVersioned, sendVersioned } from '../ipc/ipc-versioning.mjs'
import { getOpenAIPlanAuthService } from '../openai-plan/openai-plan-auth-service.mjs'

let eventBridgeRegistered = false

function service() {
  const planService = getOpenAIPlanAuthService()
  if (!eventBridgeRegistered) {
    planService.on('state-updated', (state) => {
      for (const window of BrowserWindow.getAllWindows()) {
        if (!window?.webContents || window.webContents.isDestroyed()) continue
        sendVersioned(window.webContents, 'openai-plan:state-updated', state)
      }
    })
    eventBridgeRegistered = true
  }
  return planService
}

const asId = (value) => String(value || '').trim()

export function registerOpenAIPlanHandlers() {
  handleVersioned(ipcMain, 'openai-plan:get-state', () => service().getState())
  handleVersioned(ipcMain, 'openai-plan:start-login', (_event, { mode } = {}) => (
    service().startLogin({ mode: mode === 'add' ? 'add' : 'reconnect' })
  ))
  handleVersioned(ipcMain, 'openai-plan:cancel-login', (_event, { loginId } = {}) => service().cancelLogin(asId(loginId)))
  handleVersioned(ipcMain, 'openai-plan:use-account', (_event, { accountId } = {}) => service().useAccount(asId(accountId)))
  handleVersioned(ipcMain, 'openai-plan:sign-out', (_event, { accountId } = {}) => service().signOut(asId(accountId)))
}
