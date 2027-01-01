import { serializeMessageNotes } from '../../../common/chat/message-notes.mjs'

let composerSegmentSequence = 0

function nextComposerSegmentId(prefix = 'composer_seg') {
  composerSegmentSequence += 1
  return `${prefix}_${Date.now()}_${composerSegmentSequence.toString(36)}`
}

function sanitizeLanguage(value) {
  if (value === null || value === undefined) return 'plaintext'
  const raw = String(value).trim().toLowerCase()
  if (!raw) return ''
  return raw.replace(/[^a-z0-9_+.-]/g, '').slice(0, 40) || ''
}

function withLabel(segment, label) {
  const name = String(label || '').trim()
  return name ? { ...segment, label: name } : segment
}

export function createTextComposerSegment(text = '', id = '', label = '') {
  return withLabel({
    id: String(id || '').trim() || nextComposerSegmentId('composer_text'),
    type: 'text',
    text: String(text || ''),
  }, label)
}

export function createCodeComposerSegment({ language = 'plaintext', code = '', label = '' } = {}, id = '') {
  return withLabel({
    id: String(id || '').trim() || nextComposerSegmentId('composer_code'),
    type: 'code',
    language: sanitizeLanguage(language),
    code: String(code || ''),
  }, label)
}

/**
 * A note on an element of the browser's page. `text` is what the user wrote; the rest says what it is
 * about, as the page read when the note was made.
 */
export function createPageNoteBlock({ text = '', address = '', element = '', elementName = '', key = '', ref = '' } = {}, id = '') {
  return {
    id: String(id || '').trim() || nextComposerSegmentId('page_note'),
    type: 'page_note',
    text: String(text || ''),
    address: String(address || ''),
    element: String(element || ''),
    elementName: String(elementName || ''),
    key: String(key || ''),
    ref: String(ref || ''),
  }
}

/** A passage quoted from a reply. `text` is the user's note on it, which may be empty. */
export function createReplyQuoteBlock({ quote = '', text = '' } = {}, id = '') {
  return {
    id: String(id || '').trim() || nextComposerSegmentId('reply_quote'),
    type: 'reply_quote',
    quote: String(quote || ''),
    text: String(text || ''),
  }
}

/** Blocks that go together after the draft, not among the pastes before it. */
export const isNoteBlock = (block) => block?.type === 'page_note' || block?.type === 'reply_quote'

export const createTextComposerBlock = createTextComposerSegment
export const createCodeComposerBlock = createCodeComposerSegment

function longestBacktickRun(text = '') {
  let max = 0
  const value = String(text || '')
  const matches = value.match(/`+/g) || []
  for (const run of matches) {
    if (run.length > max) max = run.length
  }
  return max
}

function serializeCodeFence(segment) {
  const code = String(segment?.code || '')
  const language = sanitizeLanguage(segment?.language)
  const fenceLength = Math.max(3, longestBacktickRun(code) + 1)
  const fence = '`'.repeat(fenceLength)
  return `${fence}${language}\n${code}\n${fence}`
}

function separatorBetweenSerializedSegments(previousSegment, nextSegment, previousChunk, nextChunk) {
  if (!previousSegment || !nextSegment) return ''
  const prevType = String(previousSegment.type || '')
  const nextType = String(nextSegment.type || '')
  const prevValue = String(previousChunk || '')
  const nextValue = String(nextChunk || '')
  const prevEndsWithNewline = /\r?\n$/.test(prevValue)
  const nextStartsWithNewline = /^\r?\n/.test(nextValue)

  // Two text chips are two pastes: a blank line keeps them apart.
  if (prevType === 'text' && nextType === 'text') return prevEndsWithNewline || nextStartsWithNewline ? '' : '\n\n'

  if (prevType === 'code' && nextType === 'code') {
    return '\n\n'
  }
  if (prevType === 'text' && nextType === 'code') {
    return prevEndsWithNewline ? '' : '\n\n'
  }
  if (prevType === 'code' && nextType === 'text') {
    return nextStartsWithNewline ? '' : '\n\n'
  }
  return ''
}

function mergeAdjacentTextSegments(segments = [], mergeText = true) {
  const merged = []
  for (const segment of segments) {
    if (!segment) continue
    if (segment.type === 'text') {
      const text = String(segment.text || '')
      const prev = merged[merged.length - 1]
      if (mergeText && prev?.type === 'text') {
        prev.text = `${String(prev.text || '')}${text}`
      } else {
        merged.push(createTextComposerSegment(text, segment.id, segment.label))
      }
      continue
    }
    if (segment.type === 'code') {
      merged.push(createCodeComposerSegment({
        language: segment.language,
        code: segment.code,
        label: segment.label,
      }, segment.id))
    }
    if (isNoteBlock(segment)) merged.push(segment)
  }
  return merged
}

function normalizeSegmentInput(segment) {
  if (!segment || typeof segment !== 'object') return null
  if (segment.type === 'code') {
    return createCodeComposerSegment({
      language: segment.language,
      code: segment.code,
      label: segment.label,
    }, segment.id)
  }
  if (segment.type === 'page_note') return createPageNoteBlock(segment, segment.id)
  if (segment.type === 'reply_quote') return createReplyQuoteBlock(segment, segment.id)
  return createTextComposerSegment(segment.text, segment.id, segment.label)
}

/** `mergeAdjacentText: false` keeps each text segment apart: composer chips are separate pastes. */
export function normalizeComposerSegments(input = [], options = {}) {
  const {
    ensureTextSegment = true,
    ensureTrailingTextSegment = true,
    mergeAdjacentText = true,
  } = options

  const list = Array.isArray(input)
    ? input.map(normalizeSegmentInput).filter(Boolean)
    : []

  let normalized = mergeAdjacentTextSegments(list, mergeAdjacentText)

  if (normalized.length === 0 && ensureTextSegment) {
    return [createTextComposerSegment('')]
  }

  if (ensureTextSegment && ensureTrailingTextSegment && normalized.length > 0) {
    const last = normalized[normalized.length - 1]
    const hasAnyText = normalized.some((segment) => segment.type === 'text')
    if (!hasAnyText || last?.type !== 'text') {
      normalized = [...normalized, createTextComposerSegment('')]
    }
  }

  return normalized
}

export const normalizeComposerBlocks = normalizeComposerSegments

export function serializeComposerSegments(input = [], options = {}) {
  const {
    trimOuterWhitespace = true,
  } = options

  const segments = normalizeComposerSegments(input, {
    ensureTextSegment: false,
    ensureTrailingTextSegment: false,
    mergeAdjacentText: false,
  })

  const parts = []
  let previousSegment = null
  let previousChunk = ''
  for (const segment of segments) {
    if (!segment || isNoteBlock(segment)) continue
    let chunk = ''
    if (segment.type === 'code') {
      chunk = serializeCodeFence(segment)
    } else {
      const text = String(segment.text || '')
      if (text.length === 0) continue
      chunk = text
    }
    const separator = separatorBetweenSerializedSegments(previousSegment, segment, previousChunk, chunk)
    if (separator) parts.push(separator)
    parts.push(chunk)
    previousSegment = segment
    previousChunk = chunk
  }

  const joined = parts.join('')
  return trimOuterWhitespace ? joined.trim() : joined
}

export const serializeComposerBlocks = serializeComposerSegments

export function serializeComposerBlocksAndDraft(params = {}) {
  const input = params && typeof params === 'object' ? params : {}
  const hasBlocksKey = Object.prototype.hasOwnProperty.call(input, 'blocks')
  const hasDraftTextKey = Object.prototype.hasOwnProperty.call(input, 'draftText')
  const blocks = hasBlocksKey ? input.blocks : undefined
  const composerBlocks = input.composerBlocks
  const draftText = hasDraftTextKey ? input.draftText : undefined
  const composerDraftText = input.composerDraftText
  const trimOuterWhitespace = input.trimOuterWhitespace !== false

  const normalizedInputBlocks = Array.isArray(blocks)
    ? blocks
    : (Array.isArray(composerBlocks) ? composerBlocks : [])
  const serializedBlocks = serializeComposerBlocks(normalizedInputBlocks, { trimOuterWhitespace: false })
  const trailingDraft = String(draftText ?? composerDraftText ?? '')

  let combined = serializedBlocks
  if (trailingDraft) {
    const needsBoundary = (
      combined.length > 0
      && !/[\s\n]$/.test(combined)
      && !/^[\s\n]/.test(trailingDraft)
    )
    combined += needsBoundary ? `\n\n${trailingDraft}` : trailingDraft
  }
  const notes = serializeMessageNotes(normalizedInputBlocks)
  if (notes) combined = combined.trim() ? `${combined}\n\n${notes}` : notes

  return trimOuterWhitespace ? combined.trim() : combined
}
