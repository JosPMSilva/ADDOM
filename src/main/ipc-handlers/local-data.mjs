import { ipcMain } from 'electron'
import { handleVersioned } from '../ipc/ipc-versioning.mjs'
import {
  deleteAllApiKeys,
  resolveLocalDataSummary,
  resetCurrentProfileAndRestart,
} from '../local-data/local-data-service.mjs'

export function registerLocalDataHandlers({
  getElectronSession = null,
  getTempAttachmentPath = null,
  beforeReset = null,
} = {}) {
  const resolveTempAttachmentPath = () => (
    typeof getTempAttachmentPath === 'function' ? getTempAttachmentPath() : ''
  )
  const resolveElectronSession = () => (
    typeof getElectronSession === 'function' ? getElectronSession() : null
  )

  handleVersioned(ipcMain, 'local-data:get-summary', () => {
    return resolveLocalDataSummary({
      tempAttachmentPath: resolveTempAttachmentPath(),
    })
  })

  handleVersioned(ipcMain, 'local-data:delete-api-keys', () => {
    return deleteAllApiKeys()
  })

  handleVersioned(ipcMain, 'local-data:reset-all-and-restart', async () => {
    return resetCurrentProfileAndRestart({
      electronSession: resolveElectronSession(),
      tempAttachmentPath: resolveTempAttachmentPath(),
      beforeReset,
    })
  })
}
