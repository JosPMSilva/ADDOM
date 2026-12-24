import useAppStore from '../../store/useAppStore.js'
import { CHAT_COMPANION_PREVIEW } from './chat-companion-state.mjs'
import { isMarkdownDocumentPath } from './evidence-file-navigation.mjs'
import { setBrowserPendingAddress, setBrowserPendingFile, setBrowserPendingMockup } from './browser-pending-address.mjs'

export const FILE_MENU_SEPARATOR = 'separator'

// Pages a browser shows; the main process opens only these, and only inside a project.
const BROWSER_PAGE_EXTENSIONS = new Set(['html', 'htm', 'svg'])

function extensionOf(filePath = '') {
  const name = String(filePath || '').trim().split(/[\\/]/).pop() || ''
  const dot = name.lastIndexOf('.')
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : ''
}

export function isBrowserPagePath(filePath = '') {
  return BROWSER_PAGE_EXTENSIONS.has(extensionOf(filePath))
}

/** The project-relative path joined to its project folder; an absolute path stays as it is. */
export function projectAbsolutePath(projectFolder = '', filePath = '') {
  const file = String(filePath || '').trim()
  if (!file) return ''
  if (/^(?:[a-z]:[\\/]|[\\/])/i.test(file)) return file
  const root = String(projectFolder || '').trim().replace(/[\\/]+$/, '')
  if (!root) return ''
  const separator = root.includes('\\') ? '\\' : '/'
  return `${root}${separator}${file.replace(/^\.[\\/]/, '').replace(/[\\/]/g, separator)}`
}

function parentFolder(absolutePath = '') {
  const value = String(absolutePath || '')
  const index = Math.max(value.lastIndexOf('/'), value.lastIndexOf('\\'))
  return index > 0 ? value.slice(0, index) : ''
}

/**
 * The open actions for one file, first the way its type reads best: a Markdown file in the document viewer,
 * a web page in ADDOM's browser or the system browser, anything else in the editor. Then where it lives.
 * The Changes rows and chat file links show this same list, so a file opens the same way from both.
 */
export function buildFileOpenItems({ filePath = '', t, document = false, artifacts = false } = {}) {
  const say = (key, defaultValue) => t(`core:${key}`, { defaultValue })
  const editor = { id: 'editor', icon: 'code', label: say('chat.fileChanges.actions.openInEditor', 'Open in editor') }
  const lead = []
  if (document && isMarkdownDocumentPath(filePath)) {
    lead.push({ id: 'document', icon: 'book-open', label: say('chat.fileChanges.actions.openInDocumentViewer', 'Open in document viewer') }, editor)
  } else if (isBrowserPagePath(filePath)) {
    lead.push(
      { id: 'browser', icon: 'globe', label: say('chat.fileOpen.browser', 'Open in ADDOM’s browser') },
      { id: 'system-browser', icon: 'arrow-square-out', label: say('chat.fileOpen.systemBrowser', 'Open in system browser') },
      editor,
    )
  } else {
    lead.push(editor)
  }
  return [
    ...lead,
    FILE_MENU_SEPARATOR,
    { id: 'folder', icon: 'folder-open', label: say('chat.attachments.actions.showInFolder', 'Show in folder') },
    { id: 'copy', icon: 'copy', label: say('chat.fileChanges.actions.copyPath', 'Copy path') },
    ...(artifacts ? [{ id: 'artifacts', icon: 'squares-four', label: say('chat.fileChanges.actions.openArtifacts', 'Open artifacts') }] : []),
  ]
}

/** Opens a project page in this thread's browser pane, waiting for the pane to attach when it is new. */
export function openPageInAddomBrowser({ threadId = '', projectFolder = '', filePath = '' } = {}) {
  const thread = String(threadId || '').trim()
  const absolutePath = projectAbsolutePath(projectFolder, filePath)
  if (!thread || !absolutePath || !isBrowserPagePath(absolutePath)) return
  const app = useAppStore.getState()
  const attached = (app.chatCompanionViews || []).some((view) => view.type === CHAT_COMPANION_PREVIEW && view.threadId === thread)
  if (attached) {
    void window.addom?.browserPreview?.openFile?.(thread, projectFolder, absolutePath)?.catch?.(() => {})
    app.openChatCompanionPreview?.(thread)
    return
  }
  setBrowserPendingFile(thread, { projectRoot: projectFolder, filePath: absolutePath })
  app.openChatCompanionPreview?.(thread)
}

function openInThreadBrowser(threadId, openNow, openOnceAttached) {
  const app = useAppStore.getState()
  const attached = (app.chatCompanionViews || []).some((view) => view.type === CHAT_COMPANION_PREVIEW && view.threadId === threadId)
  if (attached) void openNow(window.addom?.browserPreview)?.catch?.(() => {})
  else openOnceAttached()
  app.openChatCompanionPreview?.(threadId)
}

/** A page served by this computer, such as a dev server. */
export function isPageOnThisComputer(url = '') {
  try {
    const { hostname, protocol } = new URL(url)
    return /^https?:$/.test(protocol) && /^(localhost|.+\.localhost|127(\.\d+){3}|\[::1\])$/.test(hostname)
  } catch {
    return false
  }
}

/** Opens a web address in this thread's browser pane, waiting for the pane to attach when it is new. */
export function openAddressInAddomBrowser(threadId = '', address = '') {
  openInThreadBrowser(threadId, (api) => api?.open?.(threadId, address), () => setBrowserPendingAddress(threadId, address))
}

/** Opens a mockup's whole document as a page in this thread's browser pane. */
export function openMockupInAddomBrowser(threadId = '', html = '') {
  if (!threadId || !html) return
  openInThreadBrowser(threadId, (api) => api?.openMockup?.(threadId, html), () => setBrowserPendingMockup(threadId, html))
}

/** Runs one of the shared actions that need no surface of their own; returns false for the rest. */
export function runSharedFileOpenAction(id, { projectFolder = '', filePath = '', threadId = '' } = {}) {
  const absolutePath = projectAbsolutePath(projectFolder, filePath)
  if (id === 'browser') {
    openPageInAddomBrowser({ threadId, projectFolder, filePath })
    return true
  }
  if (id === 'system-browser') {
    if (absolutePath) void window.addom?.shell?.openProjectPage?.(absolutePath)?.catch?.(() => {})
    return true
  }
  if (id === 'folder') {
    const folder = parentFolder(absolutePath)
    if (folder) void window.addom?.shell?.openPath?.(folder)?.catch?.(() => {})
    return true
  }
  return false
}
