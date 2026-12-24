// Line-based three-way merge for staged agent revisions. Two agents that started from the same file
// and changed different lines both keep their changes; overlapping edits are reported, never guessed.
// Lines compare without their line ending (agents often write LF into CRLF files); the result uses
// the line ending that dominates the file on disk.

import { lineKey, matchLines, splitLines } from '../../common/text/line-matching.mjs'

function dominantEol(lines = []) {
  let crlf = 0
  let lf = 0
  for (const line of lines) {
    if (line.endsWith('\r\n')) crlf += 1
    else if (line.endsWith('\n')) lf += 1
  }
  return crlf > lf ? '\r\n' : '\n'
}

function sameKeys(left, right) {
  return left.length === right.length && left.every((line, index) => line === right[index])
}

/**
 * Merges `theirs` (the staged revision) into `ours` (the file on disk), both derived from `base`.
 * Returns { ok: true, content } or { ok: false, reason, conflicts: [{ startLine, endLine }] }
 * with 1-based line ranges in `ours`.
 */
export function mergeThreeWayLines({ base = '', ours = '', theirs = '' } = {}) {
  const oursRaw = splitLines(ours)
  const theirsRaw = splitLines(theirs)
  const baseKeys = splitLines(base).map(lineKey)
  const oursKeys = oursRaw.map(lineKey)
  const theirsKeys = theirsRaw.map(lineKey)
  const oursMatches = matchLines(baseKeys, oursKeys)
  const theirsMatches = matchLines(baseKeys, theirsKeys)
  if (!oursMatches || !theirsMatches) return { ok: false, reason: 'too_large', conflicts: [] }

  const output = []
  const conflicts = []
  let baseIndex = 0
  let oursIndex = 0
  let theirsIndex = 0
  const settle = (baseStop, oursStop, theirsStop) => {
    const baseChunk = baseKeys.slice(baseIndex, baseStop)
    const oursChunk = oursKeys.slice(oursIndex, oursStop)
    const theirsChunk = theirsKeys.slice(theirsIndex, theirsStop)
    if (sameKeys(oursChunk, baseChunk)) output.push(...theirsRaw.slice(theirsIndex, theirsStop))
    else if (sameKeys(theirsChunk, baseChunk) || sameKeys(oursChunk, theirsChunk)) {
      output.push(...oursRaw.slice(oursIndex, oursStop))
    } else {
      conflicts.push({ startLine: oursIndex + 1, endLine: Math.max(oursIndex + 1, oursStop) })
    }
  }
  for (let index = 0; index < baseKeys.length; index += 1) {
    const oursAt = oursMatches[index]
    const theirsAt = theirsMatches[index]
    if (oursAt < 0 || theirsAt < 0) continue
    settle(index, oursAt, theirsAt)
    output.push(oursRaw[oursAt])
    baseIndex = index + 1
    oursIndex = oursAt + 1
    theirsIndex = theirsAt + 1
  }
  settle(baseKeys.length, oursKeys.length, theirsKeys.length)
  if (conflicts.length > 0) return { ok: false, reason: 'overlapping_changes', conflicts }
  const eol = dominantEol(oursRaw.length > 0 ? oursRaw : theirsRaw)
  return {
    ok: true,
    content: output.map((line, index) => (
      line.endsWith('\n') || index < output.length - 1 ? lineKey(line) + eol : line
    )).join(''),
  }
}
