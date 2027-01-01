import {
  BROWSER_VIEWPORT_FIT,
  BROWSER_VIEWPORT_PRESETS,
  resolveBrowserPreviewScale,
} from '../../../common/browser-viewports.mjs'
import { PANE_SUBHEADER_PX } from '../ui/pane-subheader.mjs'
import { normalizeUserTabRecordingState } from '../../../common/browser-action-evidence.mjs'

/** Height of the preview toolbar; the top area adds it to the page height when it fits a page. */
export const BROWSER_PREVIEW_TOOLBAR_HEIGHT = PANE_SUBHEADER_PX

const PRESET_ICONS = Object.freeze({
  // Page size, not maximize: the fit uses the aspect icon, set apart from the panel's maximize.
  [BROWSER_VIEWPORT_FIT]: 'lucide:ratio',
  desktop: 'monitor',
  laptop: 'laptop',
  tablet: 'device-tablet',
  phone: 'device-mobile',
})
const CLICK_INTERVAL_MS = 500
const CLICK_SLOP_PX = 4
// Keys with no meaning on their own: the character they compose arrives as the next key.
const IGNORED_KEYS = new Set(['', 'Dead', 'Process', 'Unidentified'])

function finite(value, fallback = 0) {
  const number = Number(value)
  return Number.isFinite(number) ? number : fallback
}

function size(value) {
  const width = finite(value?.width)
  const height = finite(value?.height)
  return width > 0 && height > 0 ? { width, height } : null
}

export const EMPTY_BROWSER_PREVIEW_STATE = Object.freeze({
  threadId: '',
  open: false,
  url: '',
  title: '',
  loading: false,
  canGoBack: false,
  canGoForward: false,
  viewport: null,
  preset: '',
  agentSized: false,
  agentControl: false,
  error: '',
  failed: false,
  recording: null,
  native: false,
  pdf: false,
  tabs: [],
  maxTabs: 1,
  question: null,
  downloads: [],
})

const DOWNLOAD_STATES = new Set(['waiting', 'saving', 'saved', 'failed'])

function pageQuestion(value) {
  if (!value || !Number.isSafeInteger(value.id)) return null
  return {
    id: value.id,
    type: ['confirm', 'prompt', 'leave'].includes(value.type) ? value.type : 'alert',
    message: String(value.message || ''),
    value: String(value.value || ''),
    site: String(value.site || ''),
    focused: value.focused === true,
  }
}

function pageDownloads(value) {
  return (Array.isArray(value) ? value : []).filter((entry) => Number.isSafeInteger(entry?.id) && DOWNLOAD_STATES.has(entry.state)).map((entry) => ({
    id: entry.id,
    name: String(entry.name || ''),
    site: String(entry.site || ''),
    state: entry.state,
    total: Math.max(0, Number(entry.total) || 0),
    received: Math.max(0, Number(entry.received) || 0),
    savedAt: Math.max(0, Number(entry.savedAt) || 0),
  }))
}

/** A long file name shortened in the middle, so its ending, which says what it is, always shows. */
export function shortFileName(name = '', limit = 44) {
  const text = String(name)
  return text.length > limit ? `${text.slice(0, limit - 16)}…${text.slice(-15)}` : text
}

/** "3 MB" in the reader's language, or '' when the size is not known. */
export function browserDownloadSize(bytes = 0, language = 'en') {
  if (!(bytes > 0)) return ''
  const [value, unit] = bytes < 1024 ? [bytes, 'byte'] : bytes < 1024 ** 2 ? [bytes / 1024, 'kilobyte']
    : bytes < 1024 ** 3 ? [bytes / 1024 ** 2, 'megabyte'] : [bytes / 1024 ** 3, 'gigabyte']
  return new Intl.NumberFormat(language || 'en', { style: 'unit', unit, unitDisplay: unit === 'byte' ? 'long' : 'short', maximumFractionDigits: value < 10 ? 1 : 0 }).format(value)
}

function tabs(value) {
  return (Array.isArray(value) ? value : []).filter((tab) => Number.isSafeInteger(tab?.id) && tab.id > 0).map((tab) => ({
    id: tab.id,
    title: String(tab.title || ''),
    url: String(tab.url || ''),
    active: tab.active === true,
    // Only an image data URL from main; anything else leaves the globe.
    favicon: String(tab.favicon || '').startsWith('data:image/') ? String(tab.favicon) : '',
    faviconDark: tab.faviconDark === true,
  }))
}

/** The main process's preview state, with every field in its expected shape. */
export function normalizeBrowserPreviewState(value = {}) {
  const source = value && typeof value === 'object' ? value : {}
  return {
    threadId: String(source.threadId || '').trim(),
    open: source.open === true,
    url: String(source.url || ''),
    title: String(source.title || ''),
    loading: source.loading === true,
    canGoBack: source.canGoBack === true,
    canGoForward: source.canGoForward === true,
    viewport: size(source.viewport),
    preset: String(source.preset || ''),
    agentSized: source.agentSized === true,
    agentControl: source.agentControl === true,
    error: String(source.error || ''),
    failed: source.failed === true,
    recording: normalizeUserTabRecordingState(source.recording),
    native: source.native === true,
    pdf: source.pdf === true,
    tabs: tabs(source.tabs),
    maxTabs: Number.isSafeInteger(source.maxTabs) && source.maxTabs > 0 ? source.maxTabs : 1,
    question: pageQuestion(source.question),
    downloads: pageDownloads(source.downloads),
  }
}

/** What a tab is called in the tab row: its title, else its address, else a new tab. */
export function browserPreviewTabLabel(t, tab = {}) {
  if (tab.title) return tab.title
  if (tab.url && tab.url !== 'about:blank') return tab.url.replace(/^https?:\/\//, '')
  return t('core:browserPreview.newTab', { defaultValue: 'New tab' })
}

export function browserPreviewPresetIcon(preset = '') {
  return PRESET_ICONS[preset] || 'browser'
}

/** Menu entries for the page size: the pane fit first, then the fixed sizes. */
export function browserPreviewPresetItems(t, current = '') {
  return [
    {
      id: BROWSER_VIEWPORT_FIT,
      icon: PRESET_ICONS[BROWSER_VIEWPORT_FIT],
      label: t('core:browserPreview.presets.fit', { defaultValue: 'Fit pane' }),
      checked: current === BROWSER_VIEWPORT_FIT,
    },
    ...BROWSER_VIEWPORT_PRESETS.map((preset) => ({
      id: preset.id,
      icon: PRESET_ICONS[preset.id],
      label: t(`core:browserPreview.presets.${preset.id}`, { defaultValue: preset.id }),
      detail: `${preset.width} × ${preset.height}`,
      checked: current === preset.id,
    })),
  ]
}

/** The page menu: what the user can do with the page in use, and opening a file from disk. */
export function browserPreviewPageMenuItems(t, state = EMPTY_BROWSER_PREVIEW_STATE) {
  const web = isBrowserPreviewWebAddress(state?.url)
  return [
    { id: 'external', icon: 'arrow-square-out', label: t('core:browserPreview.openExternal', { defaultValue: 'Open in your browser' }), disabled: !web },
    { id: 'copy', icon: 'copy', label: t('core:browserPreview.copyAddress', { defaultValue: 'Copy page address' }), disabled: !web },
    { id: 'attach-screenshot', icon: 'paperclip', label: t('core:browserPreview.attachScreenshot', { defaultValue: 'Add screenshot to message' }), disabled: !state?.open },
    { id: 'screenshot', icon: 'camera', label: t('core:browserPreview.saveScreenshot', { defaultValue: 'Save screenshot…' }), disabled: !state?.open },
    'separator',
    { id: 'open-file', icon: 'file-html', label: t('core:browserPreview.openFile', { defaultValue: 'Open HTML file…' }) },
    'separator',
    { id: 'settings', icon: 'gear', label: t('core:browserPreview.settings', { defaultValue: 'Browser settings…' }) },
    { id: 'delete-data', icon: 'trash', danger: true, label: t('core:browserPreview.deleteData.menu', { defaultValue: 'Delete browsing data…' }) },
  ]
}

/** The name of the current page size: a preset, the pane fit, or the custom size. */
export function browserPreviewPresetLabel(t, state = EMPTY_BROWSER_PREVIEW_STATE) {
  const preset = state?.preset || ''
  if (preset === BROWSER_VIEWPORT_FIT) return t('core:browserPreview.presets.fit', { defaultValue: 'Fit pane' })
  if (BROWSER_VIEWPORT_PRESETS.some((entry) => entry.id === preset)) {
    return t(`core:browserPreview.presets.${preset}`, { defaultValue: preset })
  }
  const viewport = size(state?.viewport)
  return viewport
    ? `${viewport.width} × ${viewport.height}`
    : t('core:browserPreview.presets.desktop', { defaultValue: 'Desktop' })
}

/**
 * The top area's shape for a page with a fixed size, so the area shows it whole at the
 * panel width. A page that fits the pane follows the area instead, so it reports none.
 */
export function resolveBrowserPreviewAreaFit(state = EMPTY_BROWSER_PREVIEW_STATE) {
  const viewport = size(state?.viewport)
  if (!state?.open || !viewport || state.preset === BROWSER_VIEWPORT_FIT) return null
  return { aspectRatio: viewport.width / viewport.height, chromeHeight: BROWSER_PREVIEW_TOOLBAR_HEIGHT }
}

/**
 * True when a page gets a fixed size whose shape differs from before (a new page or a new
 * preset), so the top area takes that shape again instead of an earlier divider position.
 */
export function browserPreviewShapeChanged(previous = null, next = null) {
  const after = resolveBrowserPreviewAreaFit(next)
  if (!after) return false
  const before = resolveBrowserPreviewAreaFit(previous)
  return !before || Math.abs(before.aspectRatio - after.aspectRatio) > 0.001
}

export function browserPreviewScalePercent(viewport = null, stage = null) {
  return Math.round(resolveBrowserPreviewScale(viewport || {}, stage || {}) * 100)
}

/** A stale image must not be stretched or used to aim input at a new viewport. */
export function isBrowserPreviewFrameCurrent(frame = null, viewport = null) {
  const image = size(frame)
  const page = size(viewport)
  return Boolean(image && page && image.width === page.width && image.height === page.height)
}

/** React does not reload an unchanged image src, so it cannot emit another load ACK. */
export function isBrowserPreviewFrameAlreadyDrawn(previous = null, next = null, drawnSrc = '') {
  return Boolean(drawnSrc && previous?.src === drawnSrc && next?.src === drawnSrc)
}

/** Consume only the current source, once, including frames discarded before drawing. */
export function acknowledgeBrowserPreviewFrame(frame, src, acknowledge) {
  if (!frame || frame.acknowledged || frame.src !== src) return false
  frame.acknowledged = true
  acknowledge()
  return true
}

/** A point on the shown page image, in the page's own pixels. */
export function mapPreviewPointToPage(point = {}, rect = {}, viewport = {}) {
  const width = finite(rect?.width)
  const height = finite(rect?.height)
  const page = size(viewport)
  if (!page || width <= 0 || height <= 0) return { x: 0, y: 0 }
  const x = ((finite(point?.clientX) - finite(rect?.left)) * page.width) / width
  const y = ((finite(point?.clientY) - finite(rect?.top)) * page.height) / height
  return {
    x: Math.round(Math.min(page.width - 1, Math.max(0, x))),
    y: Math.round(Math.min(page.height - 1, Math.max(0, y))),
  }
}

/** True for an http(s) page, which the user's own browser can open too. */
export function isBrowserPreviewWebAddress(url = '') {
  try {
    const { protocol } = new URL(String(url || ''))
    return protocol === 'http:' || protocol === 'https:'
  } catch {
    return false
  }
}

export function previewMouseButton(button = 0) {
  if (button === 0) return 'left'
  if (button === 1) return 'middle'
  if (button === 2) return 'right'
  return ''
}

/** Counts double and triple clicks, which pointer events do not report. */
export function createPreviewClickCounter({ now = () => Date.now() } = {}) {
  let last = { at: -Infinity, x: 0, y: 0, button: '', count: 0 }
  return (x = 0, y = 0, button = 'left') => {
    const at = now()
    const repeat = button === last.button
      && at - last.at <= CLICK_INTERVAL_MS
      && Math.abs(x - last.x) <= CLICK_SLOP_PX
      && Math.abs(y - last.y) <= CLICK_SLOP_PX
    const count = repeat ? (last.count % 3) + 1 : 1
    last = { at, x, y, button, count }
    return count
  }
}

/**
 * What a key pressed on the page does: F6 returns to the address bar, a paste shortcut
 * waits for the paste so the text comes from ADDOM's clipboard, and other keys go to the page.
 */
export function classifyPreviewKey(event = {}) {
  const key = String(event?.key || '')
  if (event?.isComposing || IGNORED_KEYS.has(key)) return 'ignore'
  if (key === 'F6') return 'address'
  const lower = key.toLowerCase()
  if (((event?.ctrlKey || event?.metaKey) && lower === 'v') || (event?.shiftKey && key === 'Insert')) return 'paste'
  return 'forward'
}

/**
 * Text the page should receive from the preview's input field, once: a finished IME
 * composition, or text inserted without a key press (emoji panel, dictation). Typed keys
 * reach the page as key presses instead, so their own text is never sent twice.
 */
export function previewCommittedText(event = {}) {
  const data = typeof event?.data === 'string' ? event.data : ''
  if (event?.type === 'compositionend') return data
  if (event?.type === 'beforeinput' && event.inputType === 'insertText' && !event.isComposing) return data
  return ''
}

/** Copy for a failed open or navigation; the main process reports codes or browser messages. */
export function browserPreviewErrorMessage(t, error = '') {
  const value = String(error || '').trim()
  if (!value) return ''
  if (value === 'blocked_target') {
    return t('core:browserPreview.errors.blocked', { defaultValue: "This address can't be opened in the browser." })
  }
  if (value === 'blocked_site') {
    return t('core:browserPreview.errors.blockedSite', { defaultValue: 'You blocked this site in Browser settings.' })
  }
  if (value === 'browser_tabs_not_saved') {
    return t('core:browserPreview.errors.tabsNotSaved', { defaultValue: "Couldn't save the browser tabs, so no new tab was opened." })
  }
  // The address answered nothing: most often a local server that stopped.
  const refused = value.match(/net::ERR_CONNECTION_(?:REFUSED|RESET|CLOSED)\b(?:\s+at\s+(\S+))?/)
  if (refused) {
    let host = ''
    try { host = refused[1] ? new URL(refused[1]).host : '' } catch { host = '' }
    return host
      ? t('core:browserPreview.errors.cantConnectHost', { host, defaultValue: "Can't connect to {{host}}. Its server may have stopped." })
      : t('core:browserPreview.errors.cantConnect', { defaultValue: "Can't connect to this address. Its server may have stopped." })
  }
  return t('core:browserPreview.errors.generic', {
    message: value.split('\n')[0].slice(0, 200),
    defaultValue: "The page couldn't be opened: {{message}}",
  })
}
