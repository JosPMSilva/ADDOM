import { messagePreview } from '../../../common/chat/message-notes.mjs'
import { getMessageSourceText, restoreMessageAttachments } from './chat-message-actions.mjs'

/** The user's own messages in a chat, newest first. A message sent again right away counts once. */
export function collectPrompts(messages = []) {
  const prompts = []
  for (const message of (Array.isArray(messages) ? messages : []).toReversed()) {
    if (message?.role !== 'user' || message.timelineAction || message.automation) continue
    const text = getMessageSourceText(message)
    const attachments = restoreMessageAttachments(message)
    if (!text.trim() && !attachments.length) continue
    const previous = prompts.at(-1)
    if (previous && previous.text === text && !attachments.length && !previous.attachments.length) continue
    prompts.push({ id: message.id, text, attachments, roleTargets: message.composerRoleTargets || [], createdAt: Number(message.createdAt || 0) || 0 })
  }
  return prompts
}

/** One line that stands for a message in a list. */
export function promptPreview({ text = '', attachments = [] } = {}) {
  return messagePreview(text)
    || attachments.map((entry) => entry.fileName).filter(Boolean).join(', ')
}

/** Messages that hold every word of the search, in any order and case. */
export function searchPrompts(prompts = [], query = '') {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  return prompts.filter((prompt) => {
    const haystack = `${prompt.text} ${prompt.attachments.map((entry) => entry.fileName).join(' ')}`.toLowerCase()
    return words.every((word) => haystack.includes(word))
  })
}

/** An arrow press that may walk the history: no modifier, and the caret at the end of the text. */
export function historyDirection(event = {}) {
  if (event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) return ''
  const direction = event.key === 'ArrowUp' ? 'older' : event.key === 'ArrowDown' ? 'newer' : ''
  const node = event.target
  if (!direction || !node) return direction
  return node.selectionStart === node.selectionEnd && node.selectionEnd === String(node.value || '').length ? direction : ''
}

/**
 * The message an arrow press leads to: 'start' is the box as it was before the walk, and null means
 * there is nothing further that way.
 */
export function stepPrompt(prompts = [], shownId = null, direction = 'older') {
  const index = shownId === null ? -1 : prompts.findIndex((prompt) => prompt.id === shownId)
  if (direction === 'older') return prompts[index + 1] || null
  if (shownId === null) return null
  return prompts[index - 1] || 'start'
}
