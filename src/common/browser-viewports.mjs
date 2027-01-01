/**
 * Page sizes shared by the website preview and the browser tool, in CSS pixels.
 * "fit" follows the preview pane instead of a fixed size.
 */
export const BROWSER_VIEWPORT_FIT = 'fit'
export const DEFAULT_BROWSER_VIEWPORT_PRESET = 'desktop'
export const MIN_BROWSER_VIEWPORT_SIZE = 240
export const MAX_BROWSER_VIEWPORT_SIZE = 3840

export const BROWSER_VIEWPORT_PRESETS = Object.freeze([
  Object.freeze({ id: 'desktop', width: 1440, height: 900 }),
  Object.freeze({ id: 'laptop', width: 1280, height: 800 }),
  Object.freeze({ id: 'tablet', width: 768, height: 1024 }),
  Object.freeze({ id: 'phone', width: 390, height: 844 }),
])

export const BROWSER_VIEWPORT_PRESET_IDS = Object.freeze([
  BROWSER_VIEWPORT_FIT,
  ...BROWSER_VIEWPORT_PRESETS.map((preset) => preset.id),
])

export function findBrowserViewportPreset(id = '') {
  const key = String(id || '').trim().toLowerCase()
  return BROWSER_VIEWPORT_PRESETS.find((preset) => preset.id === key) || null
}

/** A whole-pixel size inside the supported range, or null when either side is missing. */
export function clampBrowserViewportSize(size = {}) {
  const width = Number(size?.width)
  const height = Number(size?.height)
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return null
  const clamp = (value) => Math.round(Math.min(MAX_BROWSER_VIEWPORT_SIZE, Math.max(MIN_BROWSER_VIEWPORT_SIZE, value)))
  return { width: clamp(width), height: clamp(height) }
}

/** The preset with exactly this size, or '' for a custom size. */
export function matchBrowserViewportPreset(size = {}) {
  const width = Math.round(Number(size?.width))
  const height = Math.round(Number(size?.height))
  return BROWSER_VIEWPORT_PRESETS.find((preset) => preset.width === width && preset.height === height)?.id || ''
}

/** How much the page is scaled to fit the stage; a page never shows larger than its size. */
export function resolveBrowserPreviewScale(viewport = {}, stage = {}) {
  const width = Number(viewport?.width)
  const height = Number(viewport?.height)
  const stageWidth = Number(stage?.width)
  const stageHeight = Number(stage?.height)
  if (![width, height, stageWidth, stageHeight].every((value) => Number.isFinite(value) && value > 0)) return 1
  return Math.min(1, stageWidth / width, stageHeight / height)
}

// The room, in CSS pixels, that the message about the agent's work takes beside a narrow page.
export const AGENT_COVER_SIDE_WIDTH = 204
