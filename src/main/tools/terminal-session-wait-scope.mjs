import { createScreenTerminal, joinScreenRows, readScreenRows, writeScreenChunks } from '../../common/terminal/terminal-screen-text.mjs'
import { createReadSnapshot, toPublicSession } from './terminal-session-snapshots.mjs'

function toSequence(value) {
  const number = Math.trunc(Number(value))
  return Number.isFinite(number) && number > 0 ? number : 0
}

// The command lines ADDOM typed for the model, as the shell echoes them back.
function submittedCommandLines(submit = null) {
  return String(submit?.text || '')
    .split(/[\r\n]+/u)
    .map((line) => line.trim())
    .filter(Boolean)
}

// Remember what the model submitted and the output sequence at that moment, so a wait that
// follows matches the command's output instead of the command line or an earlier run.
export function recordModelSubmit(session, text = '', { actor = '', submitted = false } = {}) {
  if (actor !== 'model' || !(submitted || /[\r\n]/u.test(text))) return
  session.lastModelSubmit = {
    sequence: toSequence(session.outputSequence),
    text: `${session.pendingModelInput || ''}${text}`,
  }
}

// Removes the echo of each submitted line, in order, and a command line still being echoed at
// the cursor. Matching ADDOM's own typed text against the screen, not the output's wording.
function withoutCommandEcho(lines = [], commandLines = []) {
  const kept = [...lines]
  let from = 0
  let pending = ''
  for (const command of commandLines) {
    const index = kept.findIndex((line, lineIndex) => lineIndex >= from && line.includes(command))
    if (index < 0) {
      pending = command
      break
    }
    kept.splice(index, 1)
    from = index
  }
  const cursorLine = String(kept.at(-1) || '').trimEnd()
  if (pending && cursorLine && kept.length > from) {
    for (let length = Math.min(pending.length, cursorLine.length); length >= Math.min(3, pending.length); length -= 1) {
      if (cursorLine.endsWith(pending.slice(0, length))) {
        kept.pop()
        break
      }
    }
  }
  return kept
}

// Two headless screens per wait. Both take the output up to the cursor; then the live one takes
// the later chunks and the baseline one only their resizes, so both reflow the old output the
// same way and are compared at one geometry. A row is fresh when it differs from the baseline
// row at the same place; a marker on the cursor row of each screen lines them up, counting the
// rows that scrolled out of the scrollback since. If a marker scrolled out, every baseline row
// is gone and the whole screen is fresh.
function createFreshLineTracker(session, matchAfterSequence) {
  let terminal = null
  let baseline = null
  let marker = null
  let baselineMarker = null
  let written = 0
  let disposed = false

  const resizeBaseline = (cols, rows) => baseline?.resize(cols, rows)
  const writeChunks = async (chunks) => {
    if (disposed || chunks.length === 0) return
    written = chunks.reduce((last, chunk) => Math.max(last, toSequence(chunk?.sequence)), written)
    await writeScreenChunks(terminal, chunks, { onResize: resizeBaseline })
  }

  const freshLines = async () => {
    if (disposed) return []
    if (!terminal) {
      // Reflowing the cursor row too keeps the baseline's last row, where its cursor stays,
      // wrapped like the same row on the live screen, where the cursor moves on.
      const options = { ...toPublicSession(session), reflowCursorLine: true }
      const before = session.outputBuffer.filter((entry) => toSequence(entry?.sequence) <= matchAfterSequence)
      terminal = createScreenTerminal(session.outputBuffer[0] || {}, options)
      baseline = createScreenTerminal(session.outputBuffer[0] || {}, options)
      await Promise.all([writeChunks(before), writeScreenChunks(baseline, before)])
      if (disposed) return []
      marker = terminal.registerMarker(0)
      baselineMarker = baseline.registerMarker(0)
      written = Math.max(written, matchAfterSequence)
    }
    await writeChunks(session.outputBuffer.filter((entry) => toSequence(entry?.sequence) > written))
    if (disposed) return []
    const lined = (entry) => entry && !entry.isDisposed && entry.line >= 0
    const shift = lined(marker) && lined(baselineMarker) ? baselineMarker.line - marker.line : Infinity
    const baselineRows = Number.isFinite(shift) ? readScreenRows(baseline).map((row) => row.text) : []
    const rows = readScreenRows(terminal).map((row, index) => ({
      ...row,
      fresh: !(index + shift >= 0 && index + shift < baselineRows.length && baselineRows[index + shift] === row.text),
    }))
    const lines = []
    for (const row of rows) {
      if (row.wrapped && lines.length > 0) {
        const line = lines[lines.length - 1]
        line.rows.push(row)
        line.fresh ||= row.fresh
      } else {
        lines.push({ rows: [row], fresh: row.fresh })
      }
    }
    return lines.filter((line) => line.fresh).map((line) => joinScreenRows(line.rows)[0])
  }

  const dispose = () => {
    disposed = true
    terminal?.dispose()
    baseline?.dispose()
  }
  return { freshLines, dispose }
}

// A wait matches only screen text that arrived after its cursor: the rendered lines that are
// new or changed since the screen at the cursor, without the echo of a command the model
// submitted after it. Without a cursor, the cursor is the model's last submit (also when that
// came before any output). An explicit 0, or no cursor and no submit, keeps the whole screen.
export function createTerminalWaitCapture(session, { sinceSequence, maxChars, mode, matcher, now = Date.now } = {}) {
  const explicit = sinceSequence !== undefined && sinceSequence !== null && sinceSequence !== ''
  const submit = session.lastModelSubmit || null
  const matchAfterSequence = explicit ? toSequence(sinceSequence) : toSequence(submit?.sequence)
  const scoped = explicit ? matchAfterSequence > 0 : Boolean(submit)
  const commandLines = submit && toSequence(submit.sequence) >= matchAfterSequence ? submittedCommandLines(submit) : []
  const tracker = scoped ? createFreshLineTracker(session, matchAfterSequence) : null
  const readSnapshot = () => createReadSnapshot(session, { sinceSequence, maxChars, mode, capturedAt: now() })

  const readFreshText = async () => {
    if (!session.outputBuffer.some((entry) => toSequence(entry?.sequence) > matchAfterSequence)) return ''
    return withoutCommandEcho(await tracker.freshLines(), commandLines).join('\n')
  }

  // A scoped wait renders the returned screen only when it ends: on a match, or when `final`
  // (timeout, session end). Captures share one screen, so they run one at a time, and output
  // that arrives while a check is still queued is covered by that check.
  const run = async (final) => {
    const whole = tracker ? null : await readSnapshot()
    const matchText = whole ? whole.output.text : await readFreshText()
    const matched = matcher ? matcher.matches(matchText) : false
    return { matched, matchText, snapshot: whole || (matched || final || !matcher ? await readSnapshot() : null) }
  }
  let queue = Promise.resolve()
  let queuedCheck = null
  const capture = ({ final = false } = {}) => {
    if (!final && queuedCheck) return queuedCheck
    const next = queue.then(() => {
      if (!final) queuedCheck = null
      return run(final)
    })
    queue = next.catch(() => {})
    if (!final) queuedCheck = next
    return next
  }

  return { capture, matchAfterSequence, dispose: () => tracker?.dispose() }
}
