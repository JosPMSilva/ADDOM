import test from 'node:test'
import assert from 'node:assert/strict'

import {
  BROWSER_VIEWPORT_PRESETS,
  BROWSER_VIEWPORT_PRESET_IDS,
  clampBrowserViewportSize,
  findBrowserViewportPreset,
  matchBrowserViewportPreset,
  resolveBrowserPreviewScale,
} from '../../src/common/browser-viewports.mjs'
import {
  BROWSER_PREVIEW_TOOLBAR_HEIGHT,
  browserPreviewErrorMessage,
  browserPreviewPageMenuItems,
  browserPreviewPresetItems,
  browserPreviewPresetLabel,
  browserPreviewTabLabel,
  browserPreviewScalePercent,
  classifyPreviewKey,
  createPreviewClickCounter,
  isBrowserPreviewWebAddress,
  isBrowserPreviewFrameCurrent,
  isBrowserPreviewFrameAlreadyDrawn,
  acknowledgeBrowserPreviewFrame,
  mapPreviewPointToPage,
  normalizeBrowserPreviewState,
  previewCommittedText,
  previewMouseButton,
  resolveBrowserPreviewAreaFit,
} from '../../src/renderer/components/chat/browser-preview-view-model.mjs'

const t = (key, options = {}) => String(options.defaultValue || key).replace(/\{\{(\w+)\}\}/g, (_match, name) => String(options[name] ?? ''))

test('viewport presets cover desktop, laptop, tablet and phone, after the pane fit', () => {
  assert.deepEqual(BROWSER_VIEWPORT_PRESET_IDS, ['fit', 'desktop', 'laptop', 'tablet', 'phone'])
  assert.deepEqual(BROWSER_VIEWPORT_PRESETS.map(({ id, width, height }) => [id, width, height]), [
    ['desktop', 1440, 900],
    ['laptop', 1280, 800],
    ['tablet', 768, 1024],
    ['phone', 390, 844],
  ])
  assert.equal(findBrowserViewportPreset(' Phone ')?.width, 390)
  assert.equal(findBrowserViewportPreset('watch'), null)
  assert.equal(matchBrowserViewportPreset({ width: 768, height: 1024 }), 'tablet')
  assert.equal(matchBrowserViewportPreset({ width: 800, height: 600 }), '')
})

test('viewport sizes are whole pixels inside the supported range', () => {
  assert.deepEqual(clampBrowserViewportSize({ width: 100, height: 9000 }), { width: 240, height: 3840 })
  assert.deepEqual(clampBrowserViewportSize({ width: '1023.6', height: 700.2 }), { width: 1024, height: 700 })
  assert.equal(clampBrowserViewportSize({ width: 800 }), null)
  assert.equal(clampBrowserViewportSize({ width: 0, height: 600 }), null)
})

test('a page is scaled down to fit the stage and never shown larger than its size', () => {
  assert.equal(resolveBrowserPreviewScale({ width: 1440, height: 900 }, { width: 720, height: 900 }), 0.5)
  assert.equal(resolveBrowserPreviewScale({ width: 390, height: 844 }, { width: 1200, height: 422 }), 0.5)
  assert.equal(resolveBrowserPreviewScale({ width: 390, height: 844 }, { width: 2000, height: 2000 }), 1)
  assert.equal(resolveBrowserPreviewScale({ width: 390, height: 844 }, { width: 0, height: 0 }), 1)
  assert.equal(browserPreviewScalePercent({ width: 1440, height: 900 }, { width: 460, height: 900 }), 32)
})

test('a fixed page size gives the top area its shape; a fitted or closed page does not', () => {
  const desktop = normalizeBrowserPreviewState({ threadId: 't1', open: true, viewport: { width: 1440, height: 900 }, preset: 'desktop' })
  assert.deepEqual(resolveBrowserPreviewAreaFit(desktop), { aspectRatio: 1.6, chromeHeight: BROWSER_PREVIEW_TOOLBAR_HEIGHT })
  assert.equal(resolveBrowserPreviewAreaFit({ ...desktop, preset: 'fit' }), null)
  assert.equal(resolveBrowserPreviewAreaFit({ ...desktop, open: false }), null)
  assert.equal(resolveBrowserPreviewAreaFit(normalizeBrowserPreviewState({})), null)
})

test('preview state from the main process is normalized field by field', () => {
  assert.deepEqual(normalizeBrowserPreviewState({ threadId: ' t1 ', open: 'yes', viewport: { width: 0, height: 5 }, loading: true }), {
    threadId: 't1',
    open: false,
    url: '',
    title: '',
    loading: true,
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
  assert.equal(normalizeBrowserPreviewState({ agentSized: true }).agentSized, true)
  assert.equal(normalizeBrowserPreviewState({ agentControl: true }).agentControl, true)
  assert.equal(normalizeBrowserPreviewState({ native: 'true' }).native, false)
  assert.equal(normalizeBrowserPreviewState({ native: true }).native, true)
  assert.equal(normalizeBrowserPreviewState({ pdf: true }).pdf, true)
  const tabs = normalizeBrowserPreviewState({
    maxTabs: 10,
    tabs: [{ id: 1, title: 'A', url: 'https://a.test/', active: 'yes' }, { id: 0 }, { id: 2.5 }, { id: 3, active: true }],
  })
  assert.equal(tabs.maxTabs, 10)
  assert.deepEqual(tabs.tabs, [
    { id: 1, title: 'A', url: 'https://a.test/', active: false, favicon: '', faviconDark: false },
    { id: 3, title: '', url: '', active: true, favicon: '', faviconDark: false },
  ])
})

test('recording warnings expose only bounded typed state, never error text or asserted execution', () => {
  const recording = { version: 1, state: 'incomplete', reason: 'unrecorded_user_tab_action', unrecordedCount: 2,
    lastAction: 'switch_tab', lastAttemptId: '00000000-0000-4000-8000-000000000007',
    lastMarkerPersisted: false, updatedAt: 1 }
  assert.deepEqual(normalizeBrowserPreviewState({ recording: { ...recording, error: 'private detail', outcome: 'completed' } }).recording, recording)
  for (const invalid of [{ ...recording, lastAction: 'upload_file' }, { ...recording, reason: 'arbitrary prose' },
    { ...recording, unrecordedCount: Infinity }, { ...recording, lastAttemptId: 'invalid' }]) {
    assert.equal(normalizeBrowserPreviewState({ recording: invalid }).recording, null)
  }
})

test('a tab is named by its title, else its address without the scheme, else as a new tab', () => {
  assert.equal(browserPreviewTabLabel(t, { title: 'Docs', url: 'https://a.test/' }), 'Docs')
  assert.equal(browserPreviewTabLabel(t, { url: 'https://a.test/x' }), 'a.test/x')
  assert.equal(browserPreviewTabLabel(t, { url: 'about:blank' }), 'New tab')
})

test('the page menu acts on an open web page; opening a file works with no page open', () => {
  const ids = (state) => browserPreviewPageMenuItems(t, state).filter((item) => item !== 'separator' && !item.disabled).map((item) => item.id)
  assert.deepEqual(ids({ open: false, url: '' }), ['open-file', 'settings', 'delete-data'])
  assert.deepEqual(ids({ open: true, url: 'about:blank' }), ['attach-screenshot', 'screenshot', 'open-file', 'settings', 'delete-data'])
  assert.deepEqual(ids({ open: true, url: 'https://a.test/' }), ['external', 'copy', 'attach-screenshot', 'screenshot', 'open-file', 'settings', 'delete-data'])
  assert.equal(browserPreviewPageMenuItems(t, { open: true, url: 'https://a.test/' }).find((item) => item.id === 'delete-data').danger, true)
  assert.equal(browserPreviewPageMenuItems(t, { open: true, url: 'https://a.test/' })[4], 'separator')
})

test('the size menu marks the current size and labels custom sizes by their pixels', () => {
  const items = browserPreviewPresetItems(t, 'tablet')
  assert.deepEqual(items.map((item) => item.id), ['fit', 'desktop', 'laptop', 'tablet', 'phone'])
  assert.deepEqual(items.filter((item) => item.checked).map((item) => item.id), ['tablet'])
  assert.equal(items.find((item) => item.id === 'phone').detail, '390 × 844')
  assert.equal(items[0].detail, undefined)
  assert.equal(browserPreviewPresetLabel(t, { preset: 'fit' }), 'Fit pane')
  assert.equal(browserPreviewPresetLabel(t, { preset: '', viewport: { width: 1000, height: 700 } }), '1000 × 700')
})

test('pointer positions map from the shown image to page pixels, clamped to the page', () => {
  const rect = { left: 100, top: 50, width: 720, height: 450 }
  const viewport = { width: 1440, height: 900 }
  assert.deepEqual(mapPreviewPointToPage({ clientX: 460, clientY: 275 }, rect, viewport), { x: 720, y: 450 })
  assert.deepEqual(mapPreviewPointToPage({ clientX: 0, clientY: 9999 }, rect, viewport), { x: 0, y: 899 })
  assert.deepEqual(mapPreviewPointToPage({ clientX: 10, clientY: 10 }, { width: 0, height: 0 }, viewport), { x: 0, y: 0 })
  assert.deepEqual(['left', 'middle', 'right', ''], [0, 1, 2, 3].map(previewMouseButton))
})

test('a preview frame is usable only for the viewport geometry it depicts', () => {
  const desktop = { width: 1440, height: 900 }
  const frame = { src: 'desktop-frame', width: 1440, height: 900 }
  assert.equal(isBrowserPreviewFrameCurrent(frame, desktop), true)
  assert.equal(isBrowserPreviewFrameCurrent(frame, { width: 390, height: 844 }), false)
  // An unchanged aspect ratio does not make the old coordinates safe.
  assert.equal(isBrowserPreviewFrameCurrent(frame, { width: 1280, height: 800 }), false)
  assert.equal(isBrowserPreviewFrameCurrent(null, desktop), false)
  assert.equal(isBrowserPreviewFrameCurrent({ src: 'no-size' }, desktop), false)
})

test('an unchanged already-drawn image needs an explicit acknowledgement', () => {
  const previous = { src: 'data:image/jpeg;base64,static' }
  assert.equal(isBrowserPreviewFrameAlreadyDrawn(previous, { ...previous }, previous.src), true)
  assert.equal(isBrowserPreviewFrameAlreadyDrawn(previous, { src: 'data:image/jpeg;base64,changed' }, previous.src), false)
  assert.equal(isBrowserPreviewFrameAlreadyDrawn(previous, { ...previous }, ''), false)
  assert.equal(isBrowserPreviewFrameAlreadyDrawn(null, previous, previous.src), false)
})

test('a frame is acknowledged once and an old image load cannot acknowledge a new source', () => {
  const acknowledged = []
  const old = { src: 'old' }
  const current = { src: 'new' }
  const ack = () => acknowledged.push('ack')
  assert.equal(acknowledgeBrowserPreviewFrame(old, 'old', ack), true)
  // Repeated mismatch effects and a late load for this discarded frame are no-ops.
  assert.equal(acknowledgeBrowserPreviewFrame(old, 'old', ack), false)
  assert.equal(acknowledgeBrowserPreviewFrame(current, 'old', ack), false)
  assert.equal(acknowledgeBrowserPreviewFrame(current, 'new', ack), true)
  assert.equal(acknowledgeBrowserPreviewFrame(current, 'new', ack), false)
  assert.deepEqual(acknowledged, ['ack', 'ack'])
})

test('quick presses on one spot count as double and triple clicks', () => {
  let now = 0
  const count = createPreviewClickCounter({ now: () => now })
  assert.equal(count(10, 10, 'left'), 1)
  now = 200
  assert.equal(count(12, 11, 'left'), 2)
  now = 400
  assert.equal(count(12, 11, 'left'), 3)
  now = 600
  assert.equal(count(12, 11, 'left'), 1)
  now = 700
  assert.equal(count(40, 11, 'left'), 1)
  now = 800
  assert.equal(count(40, 11, 'right'), 1)
  now = 2000
  assert.equal(count(40, 11, 'right'), 1)
})

test('keys go to the page except F6, paste shortcuts, and keys still composing a character', () => {
  assert.equal(classifyPreviewKey({ key: 'a' }), 'forward')
  assert.equal(classifyPreviewKey({ key: 'Tab' }), 'forward')
  assert.equal(classifyPreviewKey({ key: 'Escape' }), 'forward')
  assert.equal(classifyPreviewKey({ key: 'F6' }), 'address')
  assert.equal(classifyPreviewKey({ key: 'v', ctrlKey: true }), 'paste')
  assert.equal(classifyPreviewKey({ key: 'V', ctrlKey: true, shiftKey: true }), 'paste')
  assert.equal(classifyPreviewKey({ key: 'Insert', shiftKey: true }), 'paste')
  assert.equal(classifyPreviewKey({ key: 'v' }), 'forward')
  assert.equal(classifyPreviewKey({ key: 'Dead' }), 'ignore')
  assert.equal(classifyPreviewKey({ key: 'e', isComposing: true }), 'ignore')
})

test('only http and https pages can open in the user browser', () => {
  assert.equal(isBrowserPreviewWebAddress('http://localhost:5173/'), true)
  assert.equal(isBrowserPreviewWebAddress('https://example.com/a'), true)
  assert.equal(isBrowserPreviewWebAddress('about:blank'), false)
  assert.equal(isBrowserPreviewWebAddress('file:///C:/x.html'), false)
  assert.equal(isBrowserPreviewWebAddress('not a url'), false)
})

test('a blocked address and a browser error read as plain messages', () => {
  assert.equal(browserPreviewErrorMessage(t, ''), '')
  assert.equal(browserPreviewErrorMessage(t, 'blocked_target'), "This address can't be opened in the browser.")
  assert.equal(browserPreviewErrorMessage(t, 'browser_tabs_not_saved'), "Couldn't save the browser tabs, so no new tab was opened.")
  assert.equal(
    browserPreviewErrorMessage(t, 'page.goto: net::ERR_CONNECTION_REFUSED at http://localhost:1/\nCall log:\n  - navigating'),
    "Can't connect to localhost:1. Its server may have stopped.",
  )
  assert.equal(browserPreviewErrorMessage(t, 'net::ERR_CONNECTION_REFUSED'), "Can't connect to this address. Its server may have stopped.")
  assert.equal(
    browserPreviewErrorMessage(t, 'page.goto: net::ERR_NAME_NOT_RESOLVED at https://nowhere.invalid/'),
    "The page couldn't be opened: page.goto: net::ERR_NAME_NOT_RESOLVED at https://nowhere.invalid/",
  )
})

test('IME and other inserted text reaches the page once; typed keys and drafts do not send text', () => {
  assert.equal(previewCommittedText({ type: 'compositionend', data: '日本語' }), '日本語')
  assert.equal(previewCommittedText({ type: 'compositionend', data: '' }), '')
  assert.equal(previewCommittedText({ type: 'beforeinput', inputType: 'insertText', data: '🙂', isComposing: false }), '🙂')
  // A draft still composing is committed by its compositionend, not by each update.
  assert.equal(previewCommittedText({ type: 'beforeinput', inputType: 'insertCompositionText', data: 'にほ', isComposing: true }), '')
  assert.equal(previewCommittedText({ type: 'beforeinput', inputType: 'insertText', data: 'a', isComposing: true }), '')
  assert.equal(previewCommittedText({ type: 'beforeinput', inputType: 'insertFromPaste', data: 'x' }), '')
  assert.equal(previewCommittedText({ type: 'keydown', key: 'a' }), '')
})
