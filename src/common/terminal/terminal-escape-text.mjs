// Terminal escapes removed from command output, as text a terminal would leave on screen.
// Shared by the main process (the jobs panel, tool results) and the chat step view.

const ESC = '\u001b'
const BEL = '\u0007'
// An OSC payload (a terminal title, a link) longer than this is taken as never ended.
const MAX_OSC_CHARS = 4096
const MAX_CSI_PARAMS = 16
// Text a carriage return rewrites, as a terminal would: a progress bar keeps its last frame.
// Anchored at a line start (or just after a CR): unanchored, a long line with no CR costs
// quadratic time, seconds for one minified file.
const OVERWRITTEN_BY_CR = /^[^\n]*\r(?=[^\n])/gm

export function createEscapeState() {
  return { mode: '', params: '', oscChars: 0, cr: false }
}

/**
 * Removes terminal escapes as they arrive, keeping the state across chunks: CSI to its final
 * byte, OSC to BEL or ESC backslash (or any other ESC, as terminals do), escapes with
 * intermediates (charsets, ESC # 8) and two-character escapes (ESC 7, ESC =, ESC c).
 * Moving the cursor to the first column counts as a carriage return.
 */
export function stripEscapes(state, text) {
  // Most output has no escapes: keep it as is.
  if (!state.mode && !text.includes(ESC)) return text
  let out = ''
  for (let index = 0; index < text.length; index += 1) {
    const ch = text[index]
    const code = ch.charCodeAt(0)
    switch (state.mode) {
      case 'esc':
      case 'intermediate':
        if (ch === ESC) { state.mode = 'esc'; continue }
        if (state.mode === 'esc' && ch === '[') { state.mode = 'csi'; state.params = ''; continue }
        if (state.mode === 'esc' && ch === ']') { state.mode = 'osc'; state.oscChars = 0; continue }
        if (code >= 0x20 && code <= 0x2f) { state.mode = 'intermediate'; continue }
        state.mode = ''
        // The final byte ends the escape; anything else is shown as text.
        if (code >= 0x30 && code <= 0x7e) continue
        break
      case 'csi':
        if (code >= 0x20 && code <= 0x3f) {
          if (state.params.length < MAX_CSI_PARAMS) state.params += ch
          continue
        }
        state.mode = ''
        if (code >= 0x40 && code <= 0x7e) {
          if (ch === 'G' && ['', '0', '1'].includes(state.params)) out += '\r'
          continue
        }
        break
      case 'osc':
        if (ch === BEL) { state.mode = ''; continue }
        if (ch === ESC) { state.mode = 'osc-esc'; continue }
        state.oscChars += 1
        if (state.oscChars > MAX_OSC_CHARS) state.mode = ''
        continue
      case 'osc-esc':
        state.mode = ''
        if (ch === '\\') continue
        // Another escape ends the OSC and starts itself.
        state.mode = 'esc'
        index -= 1
        continue
      default: {
        // Plain text up to the next escape, copied in one piece.
        const next = text.indexOf(ESC, index)
        if (next < 0) return out + text.slice(index)
        out += text.slice(index, next)
        index = next
        state.mode = 'esc'
        continue
      }
    }
    if (ch === ESC) { state.mode = 'esc'; continue }
    out += ch
  }
  return out
}

/**
 * Complete command output as a terminal would leave it: escapes removed, and each line that a
 * carriage return rewrote keeps only its last frame. For output captured whole, such as a tool result.
 */
export function cleanTerminalText(text = '') {
  const plain = stripEscapes(createEscapeState(), String(text ?? '')).replace(/\r\n/g, '\n')
  return plain.includes('\r') ? removeOverwrittenFrames(plain).replace(/\r/g, '') : plain
}

/**
 * The last part of an output, cleaned. A cut tail may start inside a line or an escape
 * sequence, whose leftovers would show as text, so it starts at its first full line. A tail
 * that is all one line (a long JSON reply) is kept whole rather than shown empty.
 */
export function cleanTerminalTail(text = '', { cut = true } = {}) {
  return cleanTerminalText(cut ? fromFirstFullLine(String(text ?? '')) : String(text ?? ''))
}

/** Text after its first newline, or the whole text when nothing but blank space follows it. */
export function fromFirstFullLine(text) {
  const newline = text.indexOf('\n')
  if (newline < 0) return text
  const rest = text.slice(newline + 1)
  return rest.trim() ? rest : text
}

/** Removes the frames a carriage return overwrote on each line; a trailing CR is left as is. */
export function removeOverwrittenFrames(text) {
  return text.includes('\r') ? text.replace(OVERWRITTEN_BY_CR, '') : text
}
