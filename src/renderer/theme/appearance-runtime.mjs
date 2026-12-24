import { msUntilNextScheduledSwitch } from '../../common/ui/appearance-schedule.mjs'
import {
  APPEARANCE_MODE_DARK,
  APPEARANCE_MODE_SCHEDULED,
  APPEARANCE_MODE_SYSTEM,
  DEFAULT_APPEARANCE_SETTINGS,
  normalizeAppearanceSettings,
  resolveAppearanceMode,
} from '../../common/ui/appearance-settings.mjs'
import {
  DEFAULT_BACKGROUND_TONE_SETTINGS,
  backgroundToneSettingsKey,
  normalizeBackgroundToneSettings,
  resolveActiveBackgroundToneId,
} from '../../common/ui/background-tone-settings.mjs'
import { buildFontCssVariables } from '../../common/ui/font-settings.mjs'
import { buildThemeCssVariables } from '../../common/ui/theme-color-contract.mjs'
import { resolveAppThemePalette } from '../../common/ui/theme-resolver.mjs'

export const APPEARANCE_CHANGE_EVENT = 'addom:appearance-changed'

let appliedAppearanceSettings = { ...DEFAULT_APPEARANCE_SETTINGS }
let appliedBackgroundToneSettings = { ...DEFAULT_BACKGROUND_TONE_SETTINGS }
// Transient tone/accent shown while the user hovers a picker option; never persisted.
let previewedBackgroundTone = null
let previewedAppearance = null
let resolvedAppearanceMode = APPEARANCE_MODE_DARK
let resolvedThemePalette = resolveAppThemePalette({ appearance: APPEARANCE_MODE_DARK })
let systemAppearanceQuery = null
let scheduleTimer = null
// Re-check at least hourly so sleep/wake or clock changes are picked up.
const MAX_SCHEDULE_WAIT_MS = 60 * 60 * 1000
let systemAppearanceListenerInstalled = false

function getSystemAppearanceQuery() {
  if (systemAppearanceQuery || typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return systemAppearanceQuery
  }
  systemAppearanceQuery = window.matchMedia('(prefers-color-scheme: dark)')
  return systemAppearanceQuery
}

function readSystemPrefersDark(fallback = false) {
  return getSystemAppearanceQuery()?.matches ?? fallback
}

function emitAppearanceChange() {
  if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return
  window.dispatchEvent(new CustomEvent(APPEARANCE_CHANGE_EVENT, {
    detail: {
      settings: { ...appliedAppearanceSettings },
      resolvedMode: resolvedAppearanceMode,
      backgroundTone: { ...appliedBackgroundToneSettings },
      palette: resolvedThemePalette,
    },
  }))
}

function ensureSystemAppearanceListener() {
  const query = getSystemAppearanceQuery()
  if (!query || systemAppearanceListenerInstalled) return
  const handleChange = () => {
    if (appliedAppearanceSettings.mode !== APPEARANCE_MODE_SYSTEM) return
    applyAppearanceSettings(appliedAppearanceSettings)
  }
  query.addEventListener?.('change', handleChange)
  systemAppearanceListenerInstalled = true
}

function syncScheduleTimer() {
  if (typeof window === 'undefined' || typeof window.setTimeout !== 'function') return
  if (scheduleTimer) window.clearTimeout(scheduleTimer)
  scheduleTimer = null
  if (appliedAppearanceSettings.mode !== APPEARANCE_MODE_SCHEDULED) return
  const wait = Math.min(MAX_SCHEDULE_WAIT_MS, msUntilNextScheduledSwitch(appliedAppearanceSettings.schedule))
  scheduleTimer = window.setTimeout(() => {
    scheduleTimer = null
    commitTheme()
  }, wait)
}

function commitTheme(options = {}) {
  const systemPrefersDark = typeof options?.systemPrefersDark === 'boolean'
    ? options.systemPrefersDark
    : readSystemPrefersDark(false)
  resolvedAppearanceMode = resolveAppearanceMode(appliedAppearanceSettings, { systemPrefersDark })
  const renderedBackgroundTone = previewedBackgroundTone || appliedBackgroundToneSettings
  resolvedThemePalette = resolveAppThemePalette({
    appearance: resolvedAppearanceMode,
    backgroundTone: renderedBackgroundTone,
    appearanceSettings: previewedAppearance || appliedAppearanceSettings,
  })
  ensureSystemAppearanceListener()
  syncScheduleTimer()

  if (typeof document !== 'undefined' && document?.documentElement?.style) {
    const root = document.documentElement
    const cssVars = buildThemeCssVariables(resolvedAppearanceMode, resolvedThemePalette)
    for (const [key, value] of Object.entries(cssVars)) {
      root.style.setProperty(key, value)
    }
    // Fonts follow the saved choice only; a hover preview would reflow the whole app.
    for (const [key, value] of Object.entries(buildFontCssVariables(appliedAppearanceSettings))) {
      if (value) root.style.setProperty(key, value)
      else root.style.removeProperty?.(key)
    }
    root.dataset.appAppearance = appliedAppearanceSettings.mode
    root.dataset.appTheme = resolvedAppearanceMode
    root.dataset.appBackgroundTone = resolveActiveBackgroundToneId(
      renderedBackgroundTone,
      resolvedAppearanceMode,
    )
    if (previewedBackgroundTone || previewedAppearance) root.dataset.appThemePreview = 'true'
    else delete root.dataset.appThemePreview
    root.style.colorScheme = resolvedAppearanceMode
  }

  emitAppearanceChange()
  return {
    settings: { ...appliedAppearanceSettings },
    resolvedMode: resolvedAppearanceMode,
    backgroundTone: { ...appliedBackgroundToneSettings },
  }
}

export function applyAppearanceSettings(rawSettings, options = {}) {
  appliedAppearanceSettings = normalizeAppearanceSettings(rawSettings, appliedAppearanceSettings)
  return commitTheme(options)
}

/** Each mode keeps its own tone: `tone` for dark and `lightTone` for light. */
export function applyBackgroundToneSettings(rawSettings, options = {}) {
  appliedBackgroundToneSettings = normalizeBackgroundToneSettings(rawSettings)
  return commitTheme(options)
}

/** Applies mode and tone together so the root is written once. */
export function applyThemeSettings({ appearance, backgroundTone } = {}, options = {}) {
  if (appearance !== undefined) {
    appliedAppearanceSettings = normalizeAppearanceSettings(appearance, appliedAppearanceSettings)
  }
  if (backgroundTone !== undefined) {
    appliedBackgroundToneSettings = normalizeBackgroundToneSettings(backgroundTone)
  }
  return commitTheme(options)
}

/**
 * Temporarily renders a tone and/or accent (for hover previews) without
 * changing or saving the applied settings. The mode itself is never previewed;
 * missing fields fall back to the applied settings.
 */
export function previewThemeSettings({ backgroundTone, appearance } = {}) {
  previewedBackgroundTone = backgroundTone === undefined
    ? null
    : normalizeBackgroundToneSettings(backgroundTone, appliedBackgroundToneSettings)
  previewedAppearance = appearance === undefined
    ? null
    : { ...normalizeAppearanceSettings(appearance, appliedAppearanceSettings), mode: appliedAppearanceSettings.mode }
  return commitTheme()
}

export function previewBackgroundToneSettings(rawSettings) {
  return previewThemeSettings({ backgroundTone: rawSettings })
}

/** Ends any tone/accent preview and restores the applied settings. */
export function clearThemePreview() {
  if (!previewedBackgroundTone && !previewedAppearance) return null
  previewedBackgroundTone = null
  previewedAppearance = null
  return commitTheme()
}

export function getAppliedBackgroundToneSettings() {
  return { ...appliedBackgroundToneSettings }
}

/** The palette currently rendered, including any dark background tone. */
export function getResolvedThemePalette() {
  return resolvedThemePalette
}

export function getAppliedAppearanceSettings() {
  return { ...appliedAppearanceSettings }
}

export function getResolvedAppearanceMode() {
  return resolvedAppearanceMode
}

export function subscribeAppearanceChanges(listener) {
  if (typeof window === 'undefined' || typeof listener !== 'function') return () => {}
  const handler = (event) => listener(event?.detail || {
    settings: getAppliedAppearanceSettings(),
    resolvedMode: getResolvedAppearanceMode(),
    backgroundTone: getAppliedBackgroundToneSettings(),
    palette: getResolvedThemePalette(),
  })
  window.addEventListener(APPEARANCE_CHANGE_EVENT, handler)
  return () => window.removeEventListener(APPEARANCE_CHANGE_EVENT, handler)
}

if (typeof window !== 'undefined') {
  // The preload hands over the resolved mode and that mode's tone so the
  // first frame matches; the full settings arrive later through the store.
  const initialMode = window?.addom?._initialAppearance || APPEARANCE_MODE_DARK
  applyThemeSettings({
    appearance: { mode: initialMode },
    backgroundTone: { [backgroundToneSettingsKey(initialMode)]: window?.addom?._initialBackgroundTone },
  })
}
