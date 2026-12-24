import fs from 'node:fs'
import { handleVersioned } from '../ipc/ipc-versioning.mjs'
import { BrowserWindow, dialog, ipcMain } from '../electron-api.mjs'
import { getSettings, setSettingsPatch } from '../settings.mjs'
import { applyNativeAppearanceSettings } from '../native-appearance.mjs'
import { broadcastSettingsUpdate } from './settings.mjs'
import {
  THEME_FILE_MAX_BYTES,
  buildThemeFile,
  parseThemeFile,
} from '../../common/ui/theme-file.mjs'

const JSON_FILTERS = [{ name: 'ADDOM theme', extensions: ['json'] }]

function parentWindow(event) {
  const win = BrowserWindow?.fromWebContents?.(event?.sender)
  return win && !win.isDestroyed?.() ? win : null
}

// Dialog titles come from the renderer in the user's language.
function dialogTitle(value, fallback) {
  const title = String(value || '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, 120)
  return title || fallback
}

function safeFileName(name) {
  const base = String(name || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
  return `${base || 'addom-theme'}.json`
}

/**
 * Theme export/import. The main process owns the file dialogs, reads at most
 * THEME_FILE_MAX_BYTES, validates the file with the settings normalizers and
 * applies it through the normal settings path (the light/dark mode is kept).
 */
export function registerThemeFileHandlers({
  ipcMainImpl = ipcMain,
  dialogImpl = dialog,
  fsImpl = fs,
  getSettingsImpl = getSettings,
  setSettingsPatchImpl = setSettingsPatch,
  applyNativeAppearance = applyNativeAppearanceSettings,
  broadcast = broadcastSettingsUpdate,
} = {}) {
  handleVersioned(ipcMainImpl, 'settings:export-theme', async (event, { name = '', title = '' } = {}) => {
    const settings = getSettingsImpl()
    const file = buildThemeFile({ appearance: settings?.appearance, backgroundTone: settings?.backgroundTone, name })
    const options = {
      title: dialogTitle(title, 'Export ADDOM theme'),
      defaultPath: safeFileName(file.name),
      filters: JSON_FILTERS,
    }
    const parent = parentWindow(event)
    const result = parent ? await dialogImpl.showSaveDialog(parent, options) : await dialogImpl.showSaveDialog(options)
    if (result?.canceled || !result?.filePath) return { ok: false, cancelled: true }
    try {
      fsImpl.writeFileSync(result.filePath, `${JSON.stringify(file, null, 2)}\n`, { encoding: 'utf8' })
    } catch {
      return { ok: false, error: 'write_failed' }
    }
    return { ok: true, filePath: result.filePath }
  })

  handleVersioned(ipcMainImpl, 'settings:import-theme', async (event, { title = '' } = {}) => {
    const options = {
      title: dialogTitle(title, 'Import ADDOM theme'),
      properties: ['openFile'],
      filters: JSON_FILTERS,
    }
    const parent = parentWindow(event)
    const result = parent ? await dialogImpl.showOpenDialog(parent, options) : await dialogImpl.showOpenDialog(options)
    const filePath = result?.filePaths?.[0]
    if (result?.canceled || !filePath) return { ok: false, cancelled: true }
    let text = ''
    try {
      if (Number(fsImpl.statSync(filePath)?.size || 0) > THEME_FILE_MAX_BYTES) return { ok: false, error: 'too_large' }
      text = fsImpl.readFileSync(filePath, 'utf8')
    } catch {
      return { ok: false, error: 'read_failed' }
    }
    const parsed = parseThemeFile(text)
    if (!parsed.ok) return parsed
    const patch = { appearance: parsed.appearance, backgroundTone: parsed.backgroundTone }
    const next = await setSettingsPatchImpl(patch)
    applyNativeAppearance(next.appearance, { backgroundTone: next.backgroundTone })
    broadcast({ changedKeys: Object.keys(patch), settings: next })
    return { ok: true, name: parsed.name, settings: next }
  })
}
