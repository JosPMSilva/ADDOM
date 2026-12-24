import { SLASH_COMMANDS } from './slash-command-registry.mjs'
import { isDirectAgentCommandText } from './direct-agent-command-parser.mjs'
import { normalizeComposerRoleTargets } from '../../../common/chat/composer-role-targets.mjs'

export function getMessageSourceText(message = {}) {
  if (message.role === 'assistant' && typeof message.finalDocument?.text === 'string') return message.finalDocument.text
  if (Array.isArray(message.content))
    return message.content
      .filter((part) => part?.type === 'text')
      .map((part) => String(part.text || ''))
      .join('\n\n')
  return String(message.content || '')
}

export function restoreMessageAttachments(message = {}) {
  return (Array.isArray(message.content) ? message.content : [])
    .filter((part) => ['image', 'file', 'image_ref', 'file_ref', 'attachment'].includes(part?.type))
    .map((part, index) => {
      const kind = part.type.startsWith('image') || part.kind === 'image' ? 'image' : 'file'
      const mediaType = part.mediaType || (kind === 'image' ? 'image/png' : 'application/octet-stream')
      const data = typeof (part.image || part.data) === 'string' ? part.image || part.data : ''
      return {
        ...part,
        id: part.attachmentId || `message-attachment-${index}`,
        kind,
        mediaType,
        fileName: part.filename || part.fileName || '',
        ...(!part.attachmentId && data
          ? { dataUrl: data.startsWith('data:') ? data : `data:${mediaType};base64,${data}` }
          : {}),
      }
    })
}

const UNFINISHED_TURN_STATUSES = new Set(['cancelled', 'interrupted', 'failed', 'error', 'timeout', 'cut_off'])

// Retry is offered only when the reply did not finish: it failed, or its turn was stopped or cut short.
export function replyEndedUnfinished(message = null, turnStatus = '') {
  return message?.status === 'error' || UNFINISHED_TURN_STATUSES.has(String(turnStatus || '').trim().toLowerCase())
}

export function resolveMessageRetry(messages = [], replyId = '') {
  const rows = Array.isArray(messages) ? messages : []
  const index = rows.findIndex((row) => row.id === replyId)
  const reply = rows[index]
  if (index < 0 || reply?.role !== 'assistant' || reply.status === 'streaming') return null
  if (rows.slice(index + 1).some((row) => row.role === 'user' || row.role === 'assistant')) return null
  let promptIndex = index - 1
  while (promptIndex >= 0 && rows[promptIndex]?.role !== 'user') promptIndex -= 1
  return retryablePrompt(rows[promptIndex])
}

// For the newest turn, with or without a saved reply: a turn stopped before any text has none.
export function resolveLatestTurnRetry(messages = [], turnId = '') {
  const rows = (Array.isArray(messages) ? messages : []).filter((row) => row?.role === 'user' || row?.role === 'assistant')
  const last = rows.at(-1)
  const retry = last?.role === 'assistant' ? resolveMessageRetry(rows, last.id)
    : last?.role === 'user' ? retryablePrompt(last) : null
  const expected = String(turnId || '').trim()
  if (!retry || !expected) return retry
  // An interrupted start can exist without its request. Never substitute an older prompt.
  const bindings = [retry.prompt?.streamMeta?.turnId, last?.streamMeta?.turnId].map(value => String(value || '').trim()).filter(Boolean)
  return bindings.length && bindings.every(value => value === expected) ? retry : null
}

function retryablePrompt(prompt = null) {
  const promptText = getMessageSourceText(prompt || {}).trim()
  if (
    normalizeComposerRoleTargets(prompt?.composerRoleTargets).length > 0 || isDirectAgentCommandText(promptText) ||
    SLASH_COMMANDS.some((command) => promptText.split(/\s/, 1)[0].toLowerCase() === command.label)
  )
    return null
  if (!prompt || prompt.timelineAction || (!promptText && !restoreMessageAttachments(prompt).length)) return null
  return { prompt }
}

const DAY_MS = 24 * 60 * 60 * 1000

// One box for every item in the hover row under a message, so text, icon and spacing line up.
export const MESSAGE_ACTION_ITEM_CLASS = 'inline-flex h-6 items-center rounded-md px-1.5 text-xs leading-none text-text-tertiary'
// The time is all figures and capitals, which read larger than the lowercase labels beside it at
// the same size, so it sits one step smaller with proportional figures.
export const MESSAGE_TIME_CLASS = MESSAGE_ACTION_ITEM_CLASS.replace('text-xs', 'text-[11px]')
// An icon-only action: the same 24 px box as the copy icon.
export const MESSAGE_ACTION_ICON_BUTTON_CLASS = 'inline-flex size-6 items-center justify-center rounded-md text-text-tertiary hover:bg-surface-panel hover:text-text-primary disabled:opacity-50'

// When the user sent the message, or when the answer finished arriving.
export function getMessageTimestamp(message = {}) {
  const at = message.role === 'assistant'
    ? Number(message.streamMeta?.completedAt || 0) || Number(message.createdAt || 0)
    : Number(message.createdAt || 0)
  return Number.isFinite(at) && at > 0 ? at : 0
}

// Today shows the time, the past week the weekday, older messages the date.
export function formatMessageTime(at, { locale, now = Date.now() } = {}) {
  const date = new Date(at)
  const today = new Date(now)
  const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime()
  const format = (options) => new Intl.DateTimeFormat(locale, options).format(date)
  if (at >= startOfToday) return format({ timeStyle: 'short' })
  if (at >= startOfToday - 6 * DAY_MS) return format({ weekday: 'long', hour: 'numeric', minute: '2-digit' })
  if (date.getFullYear() === today.getFullYear()) return format({ month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
  return format({ dateStyle: 'medium', timeStyle: 'short' })
}

export function formatMessageTimeFull(at, { locale } = {}) {
  return new Intl.DateTimeFormat(locale, { dateStyle: 'full', timeStyle: 'short' }).format(new Date(at))
}
