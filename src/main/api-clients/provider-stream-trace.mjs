// What one provider stream attempt received, for the dev log when a step stalls or is retried.
// A function call's arguments stream without drawing anything until the call completes. Past a hard
// cap they stop counting as progress, so a call that never ends still meets the idle limit, while a
// large file write can finish. A long run of whitespace is a runaway that ends the attempt at once,
// so the step reconnects (strict JSON output can loop on whitespace; OpenAI Structured Outputs
// guide, read 2026-11-12).
export const TOOL_ARGUMENT_PROGRESS_CAP_CHARS = 128_000
export const TOOL_ARGUMENT_WHITESPACE_RUN_CHARS = 1_000
const QUIET_REPORT_MS = 60_000

export function createProviderStreamTrace({ providerId = '', modelId = '', attempt = 1, log = console.info,
  now = Date.now, setInterval: every = setInterval, clearInterval: stop = clearInterval } = {}) {
  const startedAt = now()
  const counts = {}
  const argumentChars = new Map()
  // The largest call's tool name, opening and latest text, so a runaway argument shows what it is.
  const toolNames = new Map()
  const argumentHead = new Map()
  const argumentTail = new Map()
  const whitespaceRun = new Map()
  let lastType = ''
  let lastAt = startedAt
  let lastVisibleAt = startedAt
  const summary = () => {
    const at = now()
    const [largestId, largest] = [...argumentChars.entries()].reduce((a, b) => (b[1] > a[1] ? b : a), ['', 0])
    const call = largestId ? ` tool=${toolNames.get(largestId) || '?'} head=${JSON.stringify(argumentHead.get(largestId) || '')} tail=${JSON.stringify(argumentTail.get(largestId) || '')}` : ''
    return `provider=${providerId} model=${modelId} attempt=${attempt} elapsed=${Math.round((at - startedAt) / 1000)}s `
      + `last=${lastType || 'none'} ${Math.round((at - lastAt) / 1000)}s ago, visible ${Math.round((at - lastVisibleAt) / 1000)}s ago `
      + `chunks=${JSON.stringify(counts)} tool_argument_chars=${largest}${call}`
  }
  const timer = every(() => {
    if (now() - lastVisibleAt >= QUIET_REPORT_MS) log(`[stream-trace] streaming without visible output: ${summary()}`)
  }, QUIET_REPORT_MS)
  timer?.unref?.()
  // True once one function call's arguments end in a long run of whitespace.
  const isRunaway = (chunk = {}) => chunk?.type === 'tool-input-delta'
    && (whitespaceRun.get(String(chunk.id || chunk.toolCallId || '')) || 0) > TOOL_ARGUMENT_WHITESPACE_RUN_CHARS
  return {
    note(chunk = {}) {
      const type = String(chunk?.type || '')
      if (!type || type === 'raw') return
      counts[type] = (counts[type] || 0) + 1
      lastType = type
      lastAt = now()
      if (type === 'text-delta' || type === 'reasoning-delta' || type === 'tool-call') lastVisibleAt = lastAt
      if (type === 'tool-input-start') toolNames.set(String(chunk.id || chunk.toolCallId || ''), String(chunk.toolName || ''))
      if (type === 'tool-input-delta') {
        const id = String(chunk.id || chunk.toolCallId || ''), delta = String(chunk.delta ?? chunk.inputTextDelta ?? '')
        argumentChars.set(id, (argumentChars.get(id) || 0) + delta.length)
        if ((argumentHead.get(id) || '').length < 300) argumentHead.set(id, ((argumentHead.get(id) || '') + delta).slice(0, 300))
        argumentTail.set(id, ((argumentTail.get(id) || '') + delta).slice(-300))
        const trailing = delta.length - delta.trimEnd().length
        whitespaceRun.set(id, trailing === delta.length ? (whitespaceRun.get(id) || 0) + trailing : trailing)
      }
    },
    isRunaway,
    // False once one function call's arguments pass the cap, or for a runaway.
    countsAsProgress(chunk = {}) {
      if (chunk?.type !== 'tool-input-delta') return true
      return (argumentChars.get(String(chunk.id || chunk.toolCallId || '')) || 0) <= TOOL_ARGUMENT_PROGRESS_CAP_CHARS
        && !isRunaway(chunk)
    },
    report(error) {
      log(`[stream-trace] attempt ended with ${String(error?.code || error?.name || 'error')}: ${summary()}`)
    },
    stop() { stop(timer) },
  }
}
