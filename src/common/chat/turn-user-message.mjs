// Messages the user sends while a turn is running. Where the turn can take them, they are
// read before its next model step; otherwise they wait in a per-thread queue and start
// their own turn when the running one completes.

export const MAX_QUEUED_TURN_MESSAGES = 5
// Only a message added into a running turn is capped. A queued message starts its own
// turn, so it keeps its full text like any other request.
export const MAX_TURN_MESSAGE_CHARS = 20_000
export const MAX_TURN_MESSAGE_ATTACHMENTS = 16

// Prefix of the model-facing text. It tells the model the request changed mid-turn and
// marks the message so it is never taken for the request that opened the turn.
export const TURN_USER_MESSAGE_MODEL_LABEL = '[Message from the user, sent while you were working on this turn]'

// Delivery results returned to the renderer.
// pending: held for the next step of the running turn.
// delivered: handed to the provider runtime, which reads it at its next step.
// not_accepted: the turn cannot take it (finishing, stopping, unsupported, full, or too long); queue it.
export const TURN_MESSAGE_STATUS = Object.freeze({
  pending: 'pending',
  delivered: 'delivered',
  notAccepted: 'not_accepted',
})

export function normalizeTurnMessageText(value = '') {
  return String(value ?? '').trim()
}

function normalizeAttachmentKind(attachment = {}, mediaType = '') {
  const kind = String(attachment?.kind || attachment?.type || '').trim().toLowerCase()
  if (kind === 'image' || kind === 'file') return kind
  return String(mediaType || '').startsWith('image/') ? 'image' : 'file'
}

export function normalizeTurnMessageAttachments(attachments = [], { allowInlineData = true } = {}) {
  if (!Array.isArray(attachments) || attachments.length === 0) return []
  const out = []
  for (const raw of attachments) {
    if (out.length >= MAX_TURN_MESSAGE_ATTACHMENTS) break
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue
    const attachmentId = String(raw.attachmentId || '').trim().slice(0, 256)
    const dataUrl = allowInlineData && !attachmentId ? String(raw.dataUrl || '').trim() : ''
    const inlineImage = allowInlineData && !attachmentId ? String(raw.image || '').trim() : ''
    const inlineData = allowInlineData && !attachmentId ? String(raw.data || '').trim() : ''
    const mediaType = String(raw.mediaType || raw.mimeType || '').trim().toLowerCase().slice(0, 160)
    const fileName = String(raw.fileName || raw.filename || '').trim().slice(0, 260)
    const previewUrl = String(raw.previewUrl || '').trim().slice(0, 512)
    const kind = normalizeAttachmentKind(raw, mediaType)
    if (!attachmentId && !dataUrl && !inlineImage && !inlineData && !fileName) continue
    const id = String(raw.id || attachmentId || `att-${out.length + 1}`).trim().slice(0, 256)
    out.push({
      id,
      ...(attachmentId ? { attachmentId } : {}),
      kind,
      mediaType: mediaType || (kind === 'image' ? 'image/png' : 'application/octet-stream'),
      ...(fileName ? { fileName } : {}),
      ...(previewUrl ? { previewUrl } : {}),
      ...(raw.inlineTextValid === true ? { inlineTextValid: true } : {}),
      ...(dataUrl ? { dataUrl } : {}),
      ...(inlineImage ? { image: inlineImage } : {}),
      ...(inlineData ? { data: inlineData } : {}),
    })
  }
  return out
}

export function summarizeTurnMessageAttachments(attachments = []) {
  const list = normalizeTurnMessageAttachments(attachments)
  if (list.length === 0) return ''
  const imageCount = list.filter((entry) => entry.kind === 'image').length
  const fileCount = list.length - imageCount
  if (fileCount === 0) return `[${imageCount} image${imageCount === 1 ? '' : 's'} attached]`
  if (imageCount === 0) return `[${fileCount} file${fileCount === 1 ? '' : 's'} attached]`
  return `[${list.length} attachments (${imageCount} image${imageCount === 1 ? '' : 's'}, ${fileCount} file${fileCount === 1 ? '' : 's'})]`
}

function stripDataUrlPrefix(rawValue = '') {
  const raw = String(rawValue || '').trim()
  const match = /^data:([^;,]+)?(?:;[^,]*)?,([\s\S]*)$/i.exec(raw)
  if (!match) return { mediaType: '', data: raw }
  return { mediaType: String(match[1] || '').trim().toLowerCase(), data: String(match[2] || '').trim() }
}

export function buildTurnMessageAttachmentParts(attachments = []) {
  const normalized = normalizeTurnMessageAttachments(attachments)
  const parts = []
  for (const entry of normalized) {
    const mediaType = entry.mediaType || (entry.kind === 'image' ? 'image/png' : 'application/octet-stream')
    if (entry.attachmentId) {
      parts.push({
        type: entry.kind === 'image' ? 'image' : 'file',
        attachmentId: entry.attachmentId,
        kind: entry.kind,
        mediaType,
        ...(entry.fileName ? { filename: entry.fileName } : {}),
        ...(entry.previewUrl ? { previewUrl: entry.previewUrl } : {}),
      })
      continue
    }
    if (entry.kind === 'image') {
      const parsed = entry.dataUrl ? stripDataUrlPrefix(entry.dataUrl) : { mediaType, data: entry.image || '' }
      if (!parsed.data) continue
      parts.push({
        type: 'image',
        image: parsed.data,
        mediaType: parsed.mediaType || mediaType || 'image/png',
        ...(entry.fileName ? { filename: entry.fileName } : {}),
      })
      continue
    }
    const parsed = entry.dataUrl ? stripDataUrlPrefix(entry.dataUrl) : { mediaType, data: entry.data || '' }
    if (!parsed.data) continue
    parts.push({
      type: 'file',
      data: parsed.data,
      mediaType: parsed.mediaType || mediaType || 'application/octet-stream',
      ...(entry.fileName ? { filename: entry.fileName } : {}),
    })
  }
  return parts
}

// Whether a message may join the running turn; a longer one waits in the queue instead.
export function fitsRunningTurn(text = '') {
  return normalizeTurnMessageText(text).length <= MAX_TURN_MESSAGE_CHARS
}

export function formatTurnUserMessageForModel(text = '') {
  const body = normalizeTurnMessageText(text)
  return body ? `${TURN_USER_MESSAGE_MODEL_LABEL}\n${body}` : ''
}

export function formatTurnUserMessagePartsForModel(text = '', attachmentParts = []) {
  const body = normalizeTurnMessageText(text)
  const parts = Array.isArray(attachmentParts) ? attachmentParts.filter(Boolean) : []
  if (parts.length === 0) return formatTurnUserMessageForModel(body)
  const headerText = body ? `${TURN_USER_MESSAGE_MODEL_LABEL}\n${body}` : TURN_USER_MESSAGE_MODEL_LABEL
  return [{ type: 'text', text: headerText }, ...parts.map(part => part.pdfText ? { type: 'text', text: part.pdfText } : part)]
}

function firstText(content) {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  const part = content.find((entry) => String(entry?.type || '').trim().toLowerCase() === 'text')
  return String(part?.text ?? '')
}

// Prefix of the note ADDOM adds when a background command the agent started has ended.
export const BACKGROUND_JOB_NOTICE_LABEL = '[ADDOM notice, not a message from the user: background commands you started have ended]'

// The same note for delegated agents.
export const BACKGROUND_HELPER_NOTICE_LABEL = '[ADDOM notice, not a message from the user: background helpers you started have ended]'

// A live message sent by a running agent to the root chat.
export const AGENT_MESSAGE_NOTICE_LABEL = '[ADDOM notice, not a message from the user: an agent sent you a message]'

export function isBackgroundJobNoticeContent(content) {
  const text = firstText(content)
  return text.startsWith(BACKGROUND_JOB_NOTICE_LABEL)
    || text.startsWith(BACKGROUND_HELPER_NOTICE_LABEL)
    || text.startsWith(AGENT_MESSAGE_NOTICE_LABEL)
}

// History metadata that marks a user-role row ADDOM added itself (a job notice), not the user.
export const APPLICATION_NOTICE_KIND = 'application_notice'

/** A row ADDOM added for the model: never the user's request, objective or constraint. */
export function isApplicationNoticeMessage(message) {
  return message?.addomHistory?.kind === APPLICATION_NOTICE_KIND || isBackgroundJobNoticeContent(message?.content)
}

// Timeline actions of the turns ADDOM starts itself when background work ends (a wake turn).
// continue_helpers: the user took the waiting results of a paused wake; the turn still opens on ADDOM's notice.
const WAKE_TIMELINE_ACTIONS = new Set(['command_finished', 'helpers_finished', 'continue_helpers'])

export function isWakeTimelineAction(action) {
  return WAKE_TIMELINE_ACTIONS.has(String(action ?? '').trim())
}

/** Marks the row that opens a wake turn as ADDOM's notice: not a user request, but its turn's opener. */
export function markWakeTurnOpener(message, timelineAction) {
  if (!message || !isWakeTimelineAction(timelineAction)) return message
  return { ...message, addomHistory: { ...message.addomHistory, kind: APPLICATION_NOTICE_KIND, timelineAction: String(timelineAction).trim() } }
}

/** The opening row of a wake turn. It carries its turn's context like a request does, yet asks nothing new. */
export function isWakeTurnOpenerMessage(message) {
  return message?.role === 'user' && message?.addomHistory?.kind === APPLICATION_NOTICE_KIND
    && isWakeTimelineAction(message?.addomHistory?.timelineAction)
}

// A user-role message added during a turn (a message the user sent while it ran, or an ADDOM
// job notice). It never opens a turn, so turn context and cache breakpoints stay on the request.
export function isTurnUserMessageContent(content) {
  const text = firstText(content)
  return text.startsWith(TURN_USER_MESSAGE_MODEL_LABEL) || isBackgroundJobNoticeContent(text)
}

// A row a compaction summary request adds after the chat's own messages (its prompt, a reminder,
// the recorded events, the check). It never opens a turn: the turn context stays on the chat's own
// opener, so the summary request keeps the chat's prefix.
export function markSummaryRequestRow(message) {
  return { ...message, addomSummaryRequest: true }
}

export function isSummaryRequestRow(message) {
  return message?.addomSummaryRequest === true
}

// The checkpoint a compacted request opens with. It is a user-role row, but
// never the user's request.
export function isCheckpointRow(message) {
  return message?.addomContext?.kind === 'checkpoint_summary'
}
