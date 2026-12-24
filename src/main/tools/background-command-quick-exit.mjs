import { stripTerminalAnsi } from './terminal-session-output-text.mjs'
import { cleanTerminalTail, cleanTerminalText } from '../../common/terminal/terminal-escape-text.mjs'

export const QUICK_EXIT_TAIL_MAX_CHARS = 600
export const QUICK_EXIT_TAIL_MAX_LINES = 12

/** The last lines of one captured stream, capped by lines and characters. */
export function quickExitStreamTail(state, {
  maxChars = QUICK_EXIT_TAIL_MAX_CHARS,
  maxLines = QUICK_EXIT_TAIL_MAX_LINES,
} = {}) {
  // A capped stream keeps its head in `text`; its tail lives in `tailPreview`.
  const fromTail = Boolean(state?.truncated && state?.tailPreview)
  const cleaned = fromTail ? cleanTerminalTail(state.tailPreview) : cleanTerminalText(state?.text)
  const normalized = stripTerminalAnsi(cleaned).trimEnd()
  if (!normalized.trim()) return ''
  const lines = normalized.split('\n')
  let tail = lines.slice(Math.max(0, lines.length - maxLines)).join('\n')
  if (tail.length > maxChars) tail = `…${tail.slice(tail.length - maxChars)}`
  else if (lines.length > maxLines || state?.truncated) tail = `…\n${tail}`
  return tail
}

/**
 * The report for a background command that exited with code 0 before startup
 * completed: it names the exit code and a short tail of what it printed.
 */
export function formatBackgroundQuickExitReport({ label = '', code = 0, stdout = null, stderr = null } = {}) {
  const exitCode = Number.isFinite(code) ? code : 'unknown'
  const header = `Background command completed quickly (${label}), exit code ${exitCode}. It is not running in the background.`
  const blocks = [['stderr', stderr], ['stdout', stdout]]
    .map(([name, state]) => {
      const tail = quickExitStreamTail(state)
      return tail ? `${name} (tail):\n${tail}` : ''
    })
    .filter(Boolean)
  return blocks.length ? `${header}\n\n${blocks.join('\n\n')}` : `${header}\n\nNo output captured.`
}
