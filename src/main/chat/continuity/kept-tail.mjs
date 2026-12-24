// The tail of latest messages kept verbatim beside a summary.
export const KEPT_TAIL_TOKENS = 15_000
// The longest tail kept beside a summary is this share of the compaction point (the trigger, or the
// input limit when it is lower), so the context after a compaction leaves room to work before the
// next one: 12k at a 100k trigger; at 125k and more the 15k keep applies unchanged.
export const KEPT_TAIL_SHARE = 0.12

// The tail also gives way to what the request carries anyway after a compaction: with
// `baselineTokens` (the system rows, tool schemas and held requests, plus the summary's earlier
// parts) the baseline and the tail together stay within KEPT_CONTEXT_SHARE of the compaction point,
// so a large fixed part still leaves room to work. The tail keeps at least KEPT_TAIL_FLOOR_TOKENS
// (or its share, when that is smaller) so the latest steps stay in view.
export const KEPT_CONTEXT_SHARE = 0.45
export const KEPT_TAIL_FLOOR_TOKENS = 4_000

// Single source of truth for the envelope estimate safety margin (also re-exported by context-assembly.mjs).
export const ENVELOPE_ESTIMATE_MARGIN = 1.15
export const keptTailRawAllowance = (keep = KEPT_TAIL_TOKENS) =>
  keep > 0 ? Math.max(1, Math.floor(keep / ENVELOPE_ESTIMATE_MARGIN)) : 0

// Cap the number of replayed entries kept in <latest-messages> on a single long turn so clipped
// 1,250-char tool outputs never pile up into 70–90 stubs and inflate the post-compaction floor.
// Applied strictly to replayed messages (not raw DB telemetry rows), retaining ~18 tool steps.
export const KEPT_TAIL_MAX_MESSAGES = 36

export const keptTailBudget = (inputLimitTokens, triggerTokens = 0, baselineTokens = 0) => {
  const point = Math.min(...[inputLimitTokens, triggerTokens].filter(tokens => tokens > 0))
  if (!Number.isFinite(point)) return KEPT_TAIL_TOKENS
  const share = Math.min(KEPT_TAIL_TOKENS, Math.floor(point * KEPT_TAIL_SHARE))
  if (!(baselineTokens > 0)) return share
  return Math.min(share, Math.max(KEPT_TAIL_FLOOR_TOKENS, Math.floor(point * KEPT_CONTEXT_SHARE) - Math.ceil(baselineTokens)))
}

const newestWithin = (entries, size, keep) => {
  let total = 0, start = entries.length
  while (start > 0) {
    const next = total + size(entries[start - 1])
    if (next > keep) break
    total = next
    start--
  }
  return { start, total }
}

// Index of the first entry kept verbatim; `entries.length` keeps nothing.
export function keptTailStart(entries, { size, isUser, keep = KEPT_TAIL_TOKENS, maxMessages = KEPT_TAIL_MAX_MESSAGES }) {
  const messageFloor = maxMessages > 0 ? Math.max(0, entries.length - maxMessages) : 0
  const { start, total } = newestWithin(entries, size, keep)
  if (start === 0) {
    for (let i = entries.length - 1; i > 0; i--) {
      if (isUser(entries[i])) return Math.max(i, messageFloor)
    }
    if (entries.length <= 3) return entries.length
    const half = newestWithin(entries, size, Math.floor(keep / 2))
    if (half.total === 0) return entries.length - 1
    return Math.max(half.start, Math.ceil(entries.length / 2), messageFloor)
  }
  if (total === 0) return entries.length
  const boundedStart = Math.max(start, messageFloor)
  for (let i = boundedStart; i < entries.length; i++) if (isUser(entries[i])) return i
  // On a single long turn (no user boundary anywhere after index 0), smooth the transition between
  // total <= keep (which keeps <= keep/2) and total >= 1.5 * keep (which keeps up to keep).
  const hasLaterUser = entries.some((entry, idx) => idx > 0 && isUser(entry))
  if (!hasLaterUser) {
    const halfKeep = Math.floor(keep / 2)
    const totalAll = entries.reduce((sum, entry) => sum + size(entry), 0)
    if (totalAll > keep && totalAll < keep + halfKeep) {
      let smoothKeep = Math.max(halfKeep, totalAll - halfKeep)
      // Preserve a single oversized newest output (and its paired call) if it already fit `keep`,
      // without letting earlier unrelated steps jump to the full `keep` allowance.
      let largeIdx = -1
      for (let i = entries.length - 1; i >= boundedStart; i--) {
        if (size(entries[i]) > halfKeep) {
          largeIdx = i
          break
        }
      }
      if (largeIdx >= boundedStart) {
        const pairStart = Math.max(boundedStart, largeIdx - 1)
        const pairSuffix = entries.slice(pairStart).reduce((sum, entry) => sum + size(entry), 0)
        if (pairSuffix <= keep) smoothKeep = Math.max(smoothKeep, pairSuffix)
      }
      const smooth = newestWithin(entries, size, smoothKeep)
      if (smooth.total === 0) return entries.length - 1
      return Math.max(smooth.start, messageFloor)
    }
  }
  return boundedStart
}
