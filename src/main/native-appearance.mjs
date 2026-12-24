import {
  APPEARANCE_MODE_SCHEDULED,
  DEFAULT_APPEARANCE_SETTINGS,
  normalizeAppearanceSettings,
  resolveAppearanceMode,
} from '../common/ui/appearance-settings.mjs'
import { msUntilNextScheduledSwitch } from '../common/ui/appearance-schedule.mjs'
import {
  DEFAULT_BACKGROUND_TONE_SETTINGS,
  normalizeBackgroundToneSettings,
  resolveActiveBackgroundToneId,
} from '../common/ui/background-tone-settings.mjs'
import { resolveAppThemePalette } from '../common/ui/theme-resolver.mjs'
import { BrowserWindow, nativeTheme } from './electron-api.mjs'

let currentAppearanceSettings = { ...DEFAULT_APPEARANCE_SETTINGS }
let currentBackgroundToneSettings = { ...DEFAULT_BACKGROUND_TONE_SETTINGS }
let currentResolvedAppearance = DEFAULT_APPEARANCE_SETTINGS.mode
let nativeAppearanceListenerInstalled = false
let nativeScheduleTimer = null
const MAX_SCHEDULE_WAIT_MS = 60 * 60 * 1000

// Scheduled mode flips at set times; re-apply then so window backgrounds and
// the native title bar follow without user action.
function syncNativeScheduleTimer(options) {
  if (nativeScheduleTimer) clearTimeout(nativeScheduleTimer)
  nativeScheduleTimer = null
  if (currentAppearanceSettings.mode !== APPEARANCE_MODE_SCHEDULED || options?.scheduleTimers === false) return
  const wait = Math.min(MAX_SCHEDULE_WAIT_MS, msUntilNextScheduledSwitch(currentAppearanceSettings.schedule))
  nativeScheduleTimer = setTimeout(() => {
    nativeScheduleTimer = null
    applyNativeAppearanceSettings(currentAppearanceSettings, { nativeThemeApi: options?.nativeThemeApi })
  }, wait)
  nativeScheduleTimer.unref?.()
}

function listWindows(windows) {
  if (Array.isArray(windows)) return windows
  return typeof BrowserWindow?.getAllWindows === 'function' ? BrowserWindow.getAllWindows() : []
}

/**
 * Applies appearance to Electron and every window background. Pass
 * `options.backgroundTone` to change the dark tone; omit it to keep the last one.
 */
export function applyNativeAppearanceSettings(rawSettings, options = {}) {
  const nativeThemeApi = options?.nativeThemeApi ?? nativeTheme
  currentAppearanceSettings = normalizeAppearanceSettings(rawSettings)
  if (options?.backgroundTone !== undefined) {
    currentBackgroundToneSettings = normalizeBackgroundToneSettings(
      options.backgroundTone,
      currentBackgroundToneSettings,
    )
  }
  if (currentAppearanceSettings.mode === APPEARANCE_MODE_SCHEDULED) {
    // Electron only knows system/light/dark, so pass it the scheduled result.
    currentResolvedAppearance = resolveAppearanceMode(currentAppearanceSettings)
    if (nativeThemeApi) nativeThemeApi.themeSource = currentResolvedAppearance
  } else {
    if (nativeThemeApi) nativeThemeApi.themeSource = currentAppearanceSettings.mode
    currentResolvedAppearance = resolveAppearanceMode(currentAppearanceSettings, {
      systemPrefersDark: nativeThemeApi?.shouldUseDarkColors === true,
    })
  }
  syncNativeScheduleTimer({ ...options, nativeThemeApi })
  const backgroundColor = getNativeThemePalette().colors.surface
  for (const win of listWindows(options?.windows)) {
    if (win?.isDestroyed?.()) continue
    win?.setBackgroundColor?.(backgroundColor)
  }
  return {
    settings: { ...currentAppearanceSettings },
    resolvedMode: currentResolvedAppearance,
    backgroundTone: { ...currentBackgroundToneSettings },
    backgroundColor,
  }
}

export function getNativeResolvedAppearance() {
  return currentResolvedAppearance
}

/** Preload arguments that let the renderer paint the right theme on first frame. */
export function buildNativeAppearanceArguments() {
  return [
    `--addom-initial-appearance=${currentResolvedAppearance}`,
    `--addom-initial-background-tone=${resolveActiveBackgroundToneId(
      currentBackgroundToneSettings,
      currentResolvedAppearance,
    )}`,
  ]
}

/** The palette windows and the splash screen should paint with right now. */
export function getNativeThemePalette() {
  return resolveAppThemePalette({
    appearance: currentResolvedAppearance,
    backgroundTone: currentBackgroundToneSettings,
    appearanceSettings: currentAppearanceSettings,
  })
}

export function startNativeAppearanceSync(readSettings, options = {}) {
  const nativeThemeApi = options?.nativeThemeApi ?? nativeTheme
  const applyCurrent = () => {
    const settings = typeof readSettings === 'function' ? readSettings() : null
    return applyNativeAppearanceSettings(
      settings?.appearance ?? DEFAULT_APPEARANCE_SETTINGS,
      { ...options, nativeThemeApi, backgroundTone: settings?.backgroundTone ?? DEFAULT_BACKGROUND_TONE_SETTINGS },
    )
  }
  const initial = applyCurrent()
  if (!nativeAppearanceListenerInstalled && typeof nativeThemeApi?.on === 'function') {
    nativeThemeApi.on('updated', applyCurrent)
    nativeAppearanceListenerInstalled = true
  }
  return initial
}
