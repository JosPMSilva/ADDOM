const MESSAGE_SURFACE = '[data-ui="chat-message"], .final-answer-document, [data-ui="agent-authored-brief"], [data-text-selection-surface]'
const EDITABLE_SURFACE = 'input, textarea, [contenteditable]:not([contenteditable="false"]), [role="textbox"]'
const UNAVAILABLE_SURFACE = '[inert], [aria-hidden="true"], [hidden]'

export function readChatTextSelection({ root, target, selection, keyboard = false, threadId = '' } = {}) {
  if (!root || !selection?.rangeCount || selection.isCollapsed) return null
  const element = target?.nodeType === 1 ? target : target?.parentElement
  if (element?.closest(EDITABLE_SURFACE) || element?.closest(UNAVAILABLE_SURFACE)) return null
  const anchor = selection.anchorNode?.nodeType === 1 ? selection.anchorNode : selection.anchorNode?.parentElement
  const focus = selection.focusNode?.nodeType === 1 ? selection.focusNode : selection.focusNode?.parentElement
  if (!root.contains(selection.anchorNode) || !root.contains(selection.focusNode)) return null
  for (const endpoint of [anchor, focus]) {
    if (!endpoint?.closest(MESSAGE_SURFACE) || endpoint.closest(EDITABLE_SURFACE) || endpoint.closest(UNAVAILABLE_SURFACE)) return null
    const owner = endpoint.closest('[data-selection-thread-id]')?.getAttribute('data-selection-thread-id')
    if (owner && owner !== threadId) return null
  }
  if (!keyboard && !element?.closest(MESSAGE_SURFACE)) return null
  const text = selection.toString()
  if (!text.trim()) return null
  const range = selection.getRangeAt(0)
  if (!keyboard && !range.intersectsNode(element)) return null
  const rect = range.getBoundingClientRect()
  if (!rect.width || !rect.height) return null
  return { text, point: { x: rect.left, y: rect.bottom } }
}

export function chatSelectionDraft(text, threadId) {
  if (typeof text !== 'string' || !text.trim() || !threadId) return null
  // Literal text blocks preserve code/indentation and append without reparsing or replacing the draft.
  return { threadId, mode: 'append', source: 'chat_selection', focusComposer: true,
    composerBlocks: [{ type: 'text', text }] }
}
