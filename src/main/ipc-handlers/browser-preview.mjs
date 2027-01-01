import * as electron from 'electron'
import fs from 'node:fs/promises'
import path from 'node:path'
import { handleVersioned, onVersioned, sendVersioned } from '../ipc/ipc-versioning.mjs'
import { createBrowserPreviewManager } from '../tools/browser-preview.mjs'
import {
  browserToolSessionEvents,
  clearOpenBrowserData,
  closeBrowserToolTab,
  getBrowserToolSession,
  hasSavedBrowserTabs,
  listBrowserToolTabs,
  loadRestoredBrowserTab,
  moveBrowserToolTab,
  openBrowserFile,
  openBrowserToolPage,
  openBrowserToolTab,
  setBrowserToolViewport,
  switchBrowserToolTab,
} from '../tools/browser-tool.mjs'
import { MAX_BROWSER_TABS, TABS_NOT_SAVED } from '../tools/browser-tool-tabs.mjs'
import { runBrowserContextEffect } from '../tools/browser-context-host.mjs'
import { classifyUrl, refreshSessionTarget, withSessionNavigationPolicy } from '../tools/browser-tool-policy.mjs'
import { classifyPathAccess } from '../tools/path-guards.mjs'
import { writeMockupPage } from '../chat/mockup-images.mjs'
import { MAX_MOCKUP_DOCUMENT_CHARS } from '../../common/chat/mockup-spec.mjs'
import { BROWSER_PAGE_EXTENSIONS } from '../utils/shell-open-guards.mjs'

function plain(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {}
}

// A tab-saving failure goes to the panel as its code, which the panel words for the user.
export function previewFailure(error) {
  if (error?.code === TABS_NOT_SAVED) return { ok: false, error: TABS_NOT_SAVED }
  return { ok: false, error: String(error?.message || error || 'browser_preview_failed') }
}

const INPUT_TYPES = new Set(['mouse-move', 'mouse-down', 'mouse-up', 'wheel', 'key-down', 'key-up', 'release-keys', 'text'])

function validatePayload(payload = {}) {
  if (typeof payload.threadId !== 'string' || !payload.threadId.trim() || payload.threadId.length > 256) return false
  for (const [key, limit] of [['url', 4096], ['projectRoot', 4096], ['filePath', 4096], ['preset', 32], ['action', 16], ['mode', 16], ['contextId', 64], ['ref', 128], ['text', 10000]]) {
    if (payload[key] !== undefined && (typeof payload[key] !== 'string' || payload[key].length > limit)) return false
  }
  const input = payload.event
  if (input !== undefined) {
    if (!INPUT_TYPES.has(input?.type)) return false
    for (const [key, limit] of [['key', 32], ['text', 10000], ['button', 8]]) {
      if (input[key] !== undefined && (typeof input[key] !== 'string' || input[key].length > limit)) return false
    }
  }
  for (const source of [payload, payload.display, input].filter(Boolean)) {
    for (const key of ['width', 'height', 'scale', 'x', 'y', 'deltaX', 'deltaY', 'clickCount']) {
      if (source[key] !== undefined && (typeof source[key] !== 'number' || !Number.isFinite(source[key]) || Math.abs(source[key]) > 16384)) return false
    }
  }
  if (payload.generation !== undefined && !(Number.isSafeInteger(payload.generation) && payload.generation >= 0)) return false
  for (const key of ['tabId', 'index', 'requestId']) {
    if (payload[key] !== undefined && !(Number.isSafeInteger(payload[key]) && payload[key] >= 0)) return false
  }
  return true
}

// A picked file inside the thread's project opens from the project, so its links to sibling
// folders (../assets) work. Any other file opens alone: its folder (Downloads, say) stays closed.
export function browserFileGrantRoot(projectRoot = '', filePath = '') {
  if (projectRoot) {
    const access = classifyPathAccess(projectRoot, filePath)
    if (access.withinLogicalRoot && access.withinRealRoot) {
      return { root: access.projectRoot, relPath: path.relative(access.projectRoot, access.absolutePath) }
    }
  }
  return { root: path.dirname(filePath), relPath: path.basename(filePath), single: true }
}

/** "Mock home" -> "Mock home.png"; characters Windows refuses in file names are dropped. */
export function browserScreenshotFileName(title = '') {
  const name = [...String(title || '')].filter((char) => char >= ' ' && !'\\/<>:"|?*'.includes(char)).join('')
    .replace(/\s+/g, ' ').trim().slice(0, 80)
  return `${name || 'Page'}.png`
}

// The pane reports its page box in its own CSS pixels; the native page is placed in the
// window's pixels, so the app's zoom applies, and the box never leaves the window.
function surfaceInWindow(window, payload) {
  const zoom = Number(window?.webContents?.getZoomFactor?.()) || 1
  const [contentWidth, contentHeight] = window?.getContentSize?.() || [0, 0]
  const x = Math.max(0, Math.round(payload.x * zoom))
  const y = Math.max(0, Math.round(payload.y * zoom))
  const width = Math.max(0, Math.min(Math.round(payload.width * zoom), contentWidth - x))
  const height = Math.max(0, Math.min(Math.round(payload.height * zoom), contentHeight - y))
  return { threadId: payload.threadId, x, y, width, height, mode: payload.mode, generation: payload.generation }
}

/** The website preview pane: one page per thread, shared with the browser tool. */
export function registerBrowserPreviewHandlers({ ipcMain, getMainWindow = () => null, dialog = electron.dialog, clearSavedData = async () => {}, listProjects = () => [] } = {}) {
  const manager = createBrowserPreviewManager({
    send: sendVersioned,
    broadcast: (channel, payload) => {
      const contents = getMainWindow()?.webContents
      if (contents && !contents.isDestroyed?.()) sendVersioned(contents, channel, payload)
    },
    events: browserToolSessionEvents,
    getSession: getBrowserToolSession,
    openPage: openBrowserToolPage,
    setViewport: setBrowserToolViewport,
    listTabs: listBrowserToolTabs,
    openTab: session => runBrowserContextEffect({ session, options: { actor: 'user' }, action: 'new_tab', target: { kind: 'none' } },
      () => openBrowserToolTab(session)),
    switchTab: (session, id) => runBrowserContextEffect({ session, options: { actor: 'user' }, action: 'switch_tab', target: { kind: 'tab', id } },
      () => switchBrowserToolTab(session, id)),
    closeTab: (session, id) => runBrowserContextEffect({ session, options: { actor: 'user' }, action: 'close_tab', target: { kind: 'tab', id } },
      () => closeBrowserToolTab(session, id)),
    moveTab: (session, id, index) => runBrowserContextEffect({ session, options: { actor: 'user' }, action: 'move_tab', target: { kind: 'tab', id } },
      () => moveBrowserToolTab(session, id, index)),
    hasSavedTabs: hasSavedBrowserTabs,
    loadRestoredTab: loadRestoredBrowserTab,
    openFile: (session, root, requested, options) => runBrowserContextEffect({ session, options: { actor: 'user' }, action: 'open_file',
      target: { kind: 'project_file', path: requested } }, page => openBrowserFile(session, root, requested, { ...options, page })),
    showItem: (filePath) => electron.shell.showItemInFolder(filePath),
    maxTabs: MAX_BROWSER_TABS,
    classifyUrl,
    refreshSessionTarget,
    withNavigationPolicy: withSessionNavigationPolicy,
  })

  const trusted = (event) => {
    const contents = getMainWindow()?.webContents
    return contents && !contents.isDestroyed?.() && event.sender === contents
      && event.senderFrame && event.senderFrame === contents.mainFrame
  }
  const allowed = (event, payload, attach = false) => trusted(event) && validatePayload(payload)
    && (attach || manager.isOwnedBy(payload.threadId, event.sender))
  const invoke = (channel, run) => handleVersioned(ipcMain, channel, async (event, payload) => {
    try {
      const value = plain(payload)
      if (!allowed(event, value, channel === 'browser-preview:attach')) return previewFailure('browser_preview_not_allowed')
      return { ok: true, state: await run(value, event) }
    } catch (error) {
      return previewFailure(error)
    }
  })

  invoke('browser-preview:attach', (payload, event) => manager.attach({
    threadId: payload.threadId,
    sender: event.sender,
    display: plain(payload.display),
  }))
  invoke('browser-preview:detach', (payload) => manager.detach({ threadId: payload.threadId }))
  for (const [channel, method] of [['edit-context', 'editContext'], ['edit', 'edit']]) {
    handleVersioned(ipcMain, `browser-preview:${channel}`, async (event, payload) => {
      try {
        const value = plain(payload)
        if (!allowed(event, value)) return previewFailure('browser_preview_not_allowed')
        return { ok: true, result: await manager[method](value) }
      } catch (error) { return previewFailure(error) }
    })
  }
  // Settings and any page's menu can delete browsing data; it covers every thread's browser.
  handleVersioned(ipcMain, 'browser-preview:clear-data', async (event) => {
    if (!trusted(event)) return previewFailure('browser_preview_not_allowed')
    try {
      await clearOpenBrowserData()
      await clearSavedData()
      await manager.refreshAll?.()
      return { ok: true }
    } catch (error) {
      return previewFailure(error)
    }
  })
  invoke('browser-preview:open', (payload) => manager.open({ threadId: payload.threadId, url: payload.url }))
  invoke('browser-preview:history', (payload) => manager.history({ threadId: payload.threadId, action: payload.action }))
  invoke('browser-preview:request', (payload) => manager.answerRequest({ threadId: payload.threadId, action: payload.action, requestId: payload.requestId, text: payload.text }))
  invoke('browser-preview:tab', (payload) => manager.tab({ threadId: payload.threadId, action: payload.action, tabId: payload.tabId, index: payload.index }))
  invoke('browser-preview:open-file', async (payload) => {
    const projectRoot = String(payload.projectRoot || '')
    // A file named by the app (a Changes row, a chat link) opens without the dialog, but only a page inside
    // a project the user added, by its real path too; never the single-file fallback a picked file may use.
    if (payload.filePath) {
      const projects = listProjects().map((project) => path.resolve(String(project?.path || '').trim() || '.'))
      const sameRoot = (a, b) => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b)
      const isProject = Boolean(projectRoot) && projects.some((root) => sameRoot(root, path.resolve(projectRoot)))
      const access = isProject ? classifyPathAccess(projectRoot, String(payload.filePath)) : null
      const isPage = (filePath) => BROWSER_PAGE_EXTENSIONS.has(path.extname(String(filePath || '')).toLowerCase())
      if (!access?.withinLogicalRoot || !access.withinRealRoot || !isPage(access.absolutePath) || !isPage(access.realTargetPath)) {
        throw new Error('browser_file_not_allowed')
      }
      return await manager.openLocalFile({ threadId: payload.threadId, root: access.projectRoot, relPath: path.relative(access.projectRoot, access.absolutePath) })
    }
    const picked = await dialog.showOpenDialog(getMainWindow(), {
      defaultPath: projectRoot || undefined,
      properties: ['openFile'],
      filters: [{ name: 'Web pages', extensions: ['html', 'htm', 'svg'] }, { name: 'All files', extensions: ['*'] }],
    })
    const filePath = picked?.canceled ? '' : String(picked?.filePaths?.[0] || '')
    if (!filePath) return manager.stateFor(payload.threadId)
    return await manager.openLocalFile({ threadId: payload.threadId, ...browserFileGrantRoot(projectRoot, filePath) })
  })
  // A mockup from a reply, opened as a page of its own: the browser may read that mockup's folder only.
  invoke('browser-preview:open-mockup', async (payload) => {
    const html = String(payload.html || '')
    if (!html || html.length > MAX_MOCKUP_DOCUMENT_CHARS) throw new Error('browser_file_not_allowed')
    return await manager.openLocalFile({ threadId: payload.threadId, ...await writeMockupPage(html) })
  })
  // The shown page as a picture for the thread's message box.
  invoke('browser-preview:capture', async (payload) => {
    const shot = await manager.capture({ threadId: payload.threadId })
    return shot ? { name: browserScreenshotFileName(shot.title), data: new Uint8Array(shot.data) } : null
  })
  invoke('browser-preview:save-screenshot', async (payload) => {
    const shot = await manager.capture({ threadId: payload.threadId })
    if (!shot) return manager.stateFor(payload.threadId)
    const projectRoot = String(payload.projectRoot || '')
    const target = await dialog.showSaveDialog(getMainWindow(), {
      defaultPath: path.join(projectRoot || electron.app.getPath('pictures'), browserScreenshotFileName(shot.title)),
      filters: [{ name: 'PNG image', extensions: ['png'] }],
    })
    if (!target?.canceled && target?.filePath) await fs.writeFile(target.filePath, shot.data)
    return manager.stateFor(payload.threadId)
  })
  invoke('browser-preview:viewport', (payload) => manager.changeViewport({
    threadId: payload.threadId,
    preset: payload.preset,
    width: payload.width,
    height: payload.height,
  }))
  for (const [channel, method] of [['display', 'setDisplay'], ['input', 'input'], ['frame-ack', 'ackFrame'], ['focus', 'focusPage']]) {
    onVersioned(ipcMain, `browser-preview:${channel}`, (event, payload) => {
      const value = plain(payload)
      if (allowed(event, value)) manager[method](value)
    })
  }
  // Notes on the page's elements: choose one, outline one, or bring one back into view.
  invoke('browser-preview:annotate', async (payload) => {
    const session = getBrowserToolSession({ threadId: payload.threadId })
    const annotator = session?.agentControl ? null : session?.native?.annotator
    if (payload.action === 'start') return { on: await annotator?.start() === true }
    if (payload.action === 'outline') return { on: await annotator?.outline(payload.ref) === true }
    if (payload.action === 'locate') return { box: await annotator?.locate(payload.ref) || null }
    await session?.native?.annotator?.stop()
    return { on: false }
  })
  browserToolSessionEvents.on('annotation', ({ key, annotation } = {}) => {
    const contents = getMainWindow()?.webContents
    if (contents && !contents.isDestroyed?.()) sendVersioned(contents, 'browser-preview:annotation', { threadId: key, ...annotation })
  })
  onVersioned(ipcMain, 'browser-preview:control', (event, payload) => {
    const value = plain(payload)
    if (allowed(event, value)) manager.setControl({ threadId: value.threadId, look: value.look ? plain(value.look) : null })
  })
  onVersioned(ipcMain, 'browser-preview:surface', (event, payload) => {
    const value = plain(payload)
    if (!allowed(event, value)) return
    void manager.setSurface(surfaceInWindow(getMainWindow(), {
      threadId: value.threadId,
      x: Number(value.x) || 0,
      y: Number(value.y) || 0,
      width: Number(value.width) || 0,
      height: Number(value.height) || 0,
      mode: value.mode,
      generation: Number(value.generation) || 0,
    })).catch(() => {})
  })
  return manager
}
