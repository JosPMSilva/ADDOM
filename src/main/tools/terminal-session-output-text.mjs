import { stripVTControlCharacters } from 'node:util'
import {
  asTrimmedString,
  createTerminalSessionError,
} from './terminal-session-manager-normalizers.mjs'

export function appendTerminalOutputBuffer(session, data, { maxBufferChars, now }) {
  const chunk = String(data ?? '')
  if (!chunk) return null
  session.outputSequence += 1
  const entry = { sequence: session.outputSequence, data: chunk, at: now(), cols: session.cols, rows: session.rows }
  session.outputBuffer.push(entry)
  session.outputChars += chunk.length
  session.updatedAt = entry.at

  while (session.outputChars > maxBufferChars && session.outputBuffer.length > 1) {
    const removed = session.outputBuffer.shift()
    session.outputChars -= String(removed?.data || '').length
    session.outputTruncated = true
  }
  if (session.outputChars > maxBufferChars && session.outputBuffer.length === 1) {
    const onlyEntry = session.outputBuffer[0]
    const trimmedChunk = String(onlyEntry?.data || '').slice(-maxBufferChars)
    onlyEntry.data = trimmedChunk
    session.outputChars = trimmedChunk.length
    session.outputTruncated = true
  }
  return entry
}

export function stripTerminalAnsi(value = '') {
  const plain = stripVTControlCharacters(String(value || ''))
  // A bounded capture may stop partway through a control sequence.
  const esc = String.fromCharCode(0x1b), csi = String.fromCharCode(0x9b)
  return plain.replace(new RegExp(`(?:${esc}\\[[0-?]*[ -/]*|${csi}[0-?]*[ -/]*|${esc}\\][^${esc}]*|${esc})$`), '')
}

export function createTerminalOutputMatcher({
  pattern = '',
  text = '',
} = {}) {
  const normalizedPattern = asTrimmedString(pattern)
  const literalText = String(text ?? '')
  const hasPattern = normalizedPattern.length > 0
  const hasText = literalText.length > 0

  if (hasPattern && hasText) {
    throw createTerminalSessionError(
      'terminal_session_wait_matcher_ambiguous',
      'Specify either pattern or text, not both, when waiting for terminal output.',
    )
  }
  if (!hasPattern && !hasText) {
    throw createTerminalSessionError(
      'terminal_session_wait_matcher_missing',
      'Waiting for terminal output requires either pattern or text.',
    )
  }

  if (hasPattern) {
    let regex = null
    try {
      regex = new RegExp(normalizedPattern, 'm')
    } catch (error) {
      throw createTerminalSessionError(
        'terminal_session_wait_pattern_invalid',
        `Terminal wait pattern is invalid: ${asTrimmedString(error?.message || error) || normalizedPattern}`,
      )
    }
    return {
      matchType: 'pattern',
      pattern: normalizedPattern,
      text: '',
      matches(value = '') {
        const source = String(value || '')
        return regex.test(source)
      },
    }
  }

  return {
    matchType: 'text',
    pattern: '',
    text: literalText,
    matches(value = '') {
      return String(value || '').includes(literalText)
    },
  }
}
