import { ipcMain } from '../electron-api.mjs'
import { handleVersioned } from '../ipc/ipc-versioning.mjs'
import { getAdvancedConfig, getAdvancedConfigPaths } from '../advanced-config.mjs'
import {
  acceptCurrentAdvancedConfigSecurity,
  consumePendingAdvancedConfigSecurityWarning,
} from '../advanced-config-security-audit.mjs'
import {
  acceptCurrentSettingsSecurity,
  consumePendingSettingsSecurityWarning,
  getPersistedSettings,
  getSettingsFilePath,
} from '../settings.mjs'

const MAX_LISTED_ERRORS = 20

function collectStartupNotices() {
  const notices = []
  const diagnostics = getAdvancedConfig().diagnostics || {}
  if (diagnostics.ok === false) {
    notices.push({
      kind: 'advanced_config_ignored',
      source: 'advanced',
      errors: (Array.isArray(diagnostics.errors) ? diagnostics.errors : []).slice(0, MAX_LISTED_ERRORS).map((error) => ({
        path: String(error?.path || ''),
        code: String(error?.code || ''),
        message: String(error?.message || ''),
      })),
    })
  }
  getPersistedSettings()
  for (const [source, warning] of [
    ['advanced', consumePendingAdvancedConfigSecurityWarning()],
    ['settings', consumePendingSettingsSecurityWarning()],
  ]) {
    if (!warning) continue
    notices.push({
      kind: 'security_changed',
      source,
      changedFields: Array.isArray(warning.changedFields) ? warning.changedFields.map(String) : [],
    })
  }
  return notices
}

function sourceFilePath(source) {
  if (source === 'advanced') return getAdvancedConfigPaths().advancedTomlPath
  if (source === 'settings') return getSettingsFilePath()
  throw new TypeError('Unknown settings file')
}

/**
 * Notices about advanced.toml and settings.json, read once per app start. Later requests get none,
 * so a dismissed notice stays gone until ADDOM restarts.
 */
export function registerStartupNoticeHandlers({ ipcMainImpl = ipcMain, shell } = {}) {
  let taken = false
  handleVersioned(ipcMainImpl, 'startup-notices:take', () => {
    if (taken) return []
    taken = true
    return collectStartupNotices()
  })
  handleVersioned(ipcMainImpl, 'startup-notices:open-file', async (_event, { source } = {}) => {
    const error = await shell.openPath(sourceFilePath(source))
    return { ok: !error, error: error || '' }
  })
  handleVersioned(ipcMainImpl, 'startup-notices:accept-security', (_event, { source } = {}) => {
    if (source === 'advanced') acceptCurrentAdvancedConfigSecurity()
    else if (source === 'settings') acceptCurrentSettingsSecurity()
    else throw new TypeError('Unknown settings file')
    return { ok: true }
  })
}
