// On Windows the bundled ConPTY asks the terminal for its device attributes (ESC [ c) when a shell
// starts, and holds the shell's output for about three seconds until it gets an answer. A new
// session has no terminal view attached yet (and replies to replayed output are dropped), so the
// main process answers once, the way xterm.js would, and the shell starts at once.
const DEVICE_ATTRIBUTES_QUERY = '\u001b[c'
const DEVICE_ATTRIBUTES_ZERO_QUERY = '\u001b[0c'
const DEVICE_ATTRIBUTES_REPLY = '\u001b[?1;2c'
// The query comes with the shell's first output; later ones belong to programs the user runs.
const STARTUP_WINDOW_MS = 5_000

export function usesBundledConpty(platform = process.platform) {
  return platform === 'win32'
}

export function createStartupQueryResponder({ write, enabled = true, now = Date.now } = {}) {
  const startedAt = now()
  let answeredAt = null
  let duplicatePending = false
  let carry = ''

  return {
    handleOutput(chunk = '') {
      if (!enabled || typeof write !== 'function') return false
      if (answeredAt !== null && !duplicatePending) return false
      // Continue recognizing program queries while a late startup reply could still be suppressed.
      if (now() - (answeredAt ?? startedAt) > STARTUP_WINDOW_MS) return false
      const rawText = carry + String(chunk || '')
      carry = rawText.slice(-(DEVICE_ATTRIBUTES_ZERO_QUERY.length - 1))
      const text = rawText.replaceAll(DEVICE_ATTRIBUTES_ZERO_QUERY, DEVICE_ATTRIBUTES_QUERY)
      const queryIndex = text.indexOf(DEVICE_ATTRIBUTES_QUERY)
      if (queryIndex < 0) return false
      if (answeredAt !== null) {
        // A new query belongs to the foreground program, not the startup handshake.
        duplicatePending = false
        return false
      }
      answeredAt = now()
      duplicatePending = !text.includes(DEVICE_ATTRIBUTES_QUERY, queryIndex + DEVICE_ATTRIBUTES_QUERY.length)
      try {
        write(DEVICE_ATTRIBUTES_REPLY)
      } catch {
        answeredAt = null
        duplicatePending = false
        return false
      }
      return true
    },
    // A terminal view attached in time answers the same query; a second answer would reach the shell as typed text.
    isDuplicateReply(data = '') {
      if (answeredAt === null || !duplicatePending) return false
      if (now() - answeredAt > STARTUP_WINDOW_MS) return false
      if (String(data || '') !== DEVICE_ATTRIBUTES_REPLY) return false
      duplicatePending = false
      return true
    },
  }
}
