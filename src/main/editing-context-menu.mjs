import { correctSpellingContextSelection } from '../common/ui/editing-context-selection.mjs'
import { validateExternalHttpUrl } from './utils/shell-open-guards.mjs'

/**
 * Items for a link under the pointer in the browser panel: open it in the user's own browser
 * (web addresses only) and copy its address. `link` supplies the labels and both actions.
 */
export function buildLinkContextMenuItems(linkURL = '', link = null) {
  const url = String(linkURL || '').trim()
  if (!url || !link) return []
  const labels = link.strings?.() || {}
  const external = validateExternalHttpUrl(url)
  return [
    {
      label: labels.openLinkExternal || 'Open link in your browser',
      enabled: external.ok === true,
      click: () => { if (external.ok) void link.openExternal?.(external.url) },
    },
    { label: labels.copyLinkAddress || 'Copy link address', click: () => link.copy?.(url) },
    { type: 'separator' },
  ]
}

// Electron does not provide an editing context menu automatically. Native roles operate on
// the focused control, including its normal paste event (attachments, selection and undo).
export function installEditingContextMenu(window, Menu, { contents = window.webContents, browser = false, canShow = () => true, link = null } = {}) {
  let request = 0
  contents.on('context-menu', async (_event, params) => {
    const current = ++request
    if (window.isDestroyed() || !canShow()) return
    if (!params.isEditable && !browser && !params.editFlags?.canCopy) return
    const flags = params.editFlags || {}
    let corrected = false
    if (params.isEditable && params.menuSourceType === 'mouse' && params.misspelledWord
      && Number.isFinite(params.x) && Number.isFinite(params.y)) {
      try {
        const frame = params.frame || contents
        corrected = await frame.executeJavaScript(`(${correctSpellingContextSelection})(${JSON.stringify({ x: params.x, y: params.y, word: params.misspelledWord })})`)
      } catch { /* A navigating frame retains Chromium's normal editing behavior. */ }
    }
    if (current !== request || window.isDestroyed() || contents.isDestroyed?.() || !canShow()) return
    const item = (role, flag) => ({ role, enabled: flags[flag] === true })
    const linkItems = browser ? buildLinkContextMenuItems(params.linkURL, link) : []
    const editingItems = params.isEditable ? [
      item('undo', 'canUndo'), item('redo', 'canRedo'), { type: 'separator' },
      { ...item('cut', 'canCut'), enabled: !corrected && flags.canCut === true },
      { ...item('copy', 'canCopy'), enabled: !corrected && flags.canCopy === true },
      item('paste', 'canPaste'), { type: 'separator' }, item('selectAll', 'canSelectAll'),
    ] : [item('copy', 'canCopy'), item('selectAll', 'canSelectAll')]
    const template = [...linkItems, ...editingItems]
    // Native roles act on the requesting page, including a focused preview frame.
    contents.focus?.()
    Menu.buildFromTemplate(template).popup({ window, ...(params.frame ? { frame: params.frame } : {}) })
  })
}
