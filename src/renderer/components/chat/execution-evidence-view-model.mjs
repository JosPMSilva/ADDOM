import { cleanTerminalText, createEscapeState, fromFirstFullLine, stripEscapes } from '../../../common/terminal/terminal-escape-text.mjs'
import { keepOutputEnds } from '../../../common/terminal/command-output-preview.mjs'

// Section labels; a section key without its own label key uses this prefix.
const EVIDENCE_KEYS = 'core:executionStream.evidence'
// Non-command steps show their run time only from this long on.
export const SLOW_STEP_DURATION_MS = 2_000
const MAX_OUTPUT_CHARS = 4_000
const MAX_OUTPUT_LINES = 80
// Command output keeps as much as the live store holds for a tool (12,000 characters), so 80 wide
// lines still fit; the line bound applies first for ordinary output.
const MAX_OUTPUT_TAIL_CHARS = 12_000
// Controls a terminal would not print (tab and newline stay), and bidirectional overrides,
// which could disguise text; the jobs panel removes the same.
// eslint-disable-next-line no-control-regex -- removing control characters is the point
const OTHER_CONTROLS = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g

// Output arrives in chunks; consecutive chunks of one stream read as one block, as in a terminal.
// When older chunks were dropped, the first kept one may start inside a line or an escape
// sequence, so it starts at its first full line.
function groupOutputsByStream(outputs = [], { headDropped = false } = {}) {
  const groups = []
  const escapeStates = new Map()
  for (const [index, output] of outputs.entries()) {
    const stream = normalizeText(output?.stream || 'stdout').toLowerCase()
    let detail = String(output?.detail ?? '')
    if (index === 0 && headDropped) detail = fromFirstFullLine(detail)
    if (!escapeStates.has(stream)) escapeStates.set(stream, createEscapeState())
    detail = stripEscapes(escapeStates.get(stream), detail)
    const last = groups.at(-1)
    if (last?.stream === stream) last.detail += detail
    else groups.push({ stream, key: output?.eventId || index, detail })
  }
  return groups
}

function normalizeText(value = '') {
  return String(value || '').trim()
}

function isPlaceholderStatusText(value = '') {
  const text = normalizeText(value)
  if (!text) return true
  if (/^collecting provider tool input/i.test(text)) return true
  if (/^running tool$/i.test(text)) return true
  return false
}

function truncateText(value = '', maxChars = MAX_OUTPUT_CHARS) {
  const text = String(value || '')
  if (text.length <= maxChars) return text
  return `${text.slice(0, maxChars).trimEnd()}\n…`
}

function truncateLines(value = '', maxLines = MAX_OUTPUT_LINES) {
  const text = String(value || '')
  const lines = text.split('\n')
  if (lines.length <= maxLines) return truncateText(text)
  const kept = lines.slice(0, maxLines).join('\n')
  const hidden = lines.length - maxLines
  return `${truncateText(kept)}\n… ${hidden} more line${hidden === 1 ? '' : 's'}`
}

// Command output keeps its newest lines: that is where a failure or the last frame is.
function keepTail(value = '', maxLines = MAX_OUTPUT_LINES, maxChars = MAX_OUTPUT_TAIL_CHARS) {
  const text = String(value || '')
  const lines = text.split('\n')
  let tail = lines.length > maxLines ? lines.slice(-maxLines).join('\n') : text
  if (tail.length > maxChars) {
    tail = tail.slice(-maxChars)
    // The cut lands inside a line; start at the next full line rather than show a fragment.
    const newline = tail.indexOf('\n')
    if (newline >= 0 && newline < tail.length - 1) tail = tail.slice(newline + 1)
  }
  return tail.length < text.length ? `…\n${tail}` : tail
}

function pushSection(sections, {
  key,
  label,
  labelKey = `${EVIDENCE_KEYS}.${key}`,
  labelValues,
  value,
  valueKey,
  mono = true,
  truncate = true,
  keepNewest = false,
} = {}) {
  const text = normalizeText(value)
  if (!text || isPlaceholderStatusText(text)) return
  sections.push({
    key,
    label,
    // The English label stays as the fallback; the view translates labelKey (and valueKey).
    labelKey,
    ...(labelValues ? { labelValues } : {}),
    ...(valueKey ? { valueKey } : {}),
    value: !truncate ? text : (keepNewest ? keepTail(text) : (mono ? truncateLines(text) : truncateText(text))),
    mono,
  })
}

// A finished command's result is the runner's exit line plus its stdout/stderr again. When the
// step already shows that output and the exit code, the result adds nothing for the reader.
const COMMAND_RUNNER_RESULT = /^(?:(?:Tool error: Command failed with exit code|Command exited with code) (-?\d+)[^\n]*\n+)?(?=(?:stdout|stderr):\n)/

function repeatsCommandOutput(result, { kind, shownOutputs, exitCode }) {
  if (kind !== 'command' || !shownOutputs.size || exitCode === null || exitCode === undefined
    || exitCode === '' || !Number.isFinite(Number(exitCode))) return false
  const header = result.match(COMMAND_RUNNER_RESULT)
  if (!header || (header[1] !== undefined && Number(header[1]) !== Number(exitCode))) return false
  // Hint headings can also be program output. Compare the complete stream bodies
  // with the same bounded preview rules; stripping a suffix could hide a diagnostic.
  const body = result.slice(header[0].length).trimEnd()
  const blocks = [...body.matchAll(/(?:^|\n\n)(stdout|stderr):\n([\s\S]*?)(?=\n\n(?:stdout|stderr):\n|$)/g)]
  if (!blocks.length || new Set(blocks.map(block => block[1])).size !== blocks.length) return false
  return blocks.every(([, stream, text]) => {
    const shown = shownOutputs.get(stream)?.join('\n')
    const output = normalizeText(cleanTerminalText(text).replace(OTHER_CONTROLS, ''))
    return Boolean(shown && output) && (shown.includes(output)
      || shown === keepTail(output) || shown === keepTail(keepOutputEnds(output)))
  })
}

const DELEGATION_BLOCK = /^<delegation\b/u

// A search result opens with its paging line for the model ("Showing 4 match group(s) for "x" from
// offset 0 (limit=200)."). The row already names the query, so the expanded view starts at the matches.
// A command moved to the background reports its start in a note written for the model; people see
// only that it started and which job it is (the Background Jobs panel names jobs the same way).
const BACKGROUND_START_NOTE = /^Background command started \[job ([^\]\s]+)\]/u
export function backgroundStartJob(result = '') {
  return BACKGROUND_START_NOTE.exec(String(result || '').trim())?.[1] || ''
}

const SEARCH_PAGING_HEADER =/^Showing \d+ (?:match\(es\)|match group\(s\)|matching file\(s\)|file match count\(s\)) for "[^\n]*" from offset \d+ \(limit=\d+\)\.\n/u

export function searchResultForDisplay(result = '') {
  const text = String(result || '')
  const body = text.replace(SEARCH_PAGING_HEADER, '')
  return body.trim() ? body : text
}

// The delegation block is written for the model (summary counts, per-agent lines, a directive). The
// Agents group already shows each agent, so an unfinished delegation keeps only why it stopped.
function delegationBlockReasons(block = '') {
  if (/^<delegation\s+state="completed"/u.test(block)) return ''
  const errors = block.match(/<errors>\n([\s\S]*?)\n<\/errors>/u)?.[1] || ''
  const reasons = errors.split('\n')
    .filter((line) => line.startsWith('- '))
    .map((line) => line.slice(2).trim())
    .filter(Boolean)
    .join('\n')
  if (reasons) return reasons
  // No listed reason: the summary line still says how far it got.
  return block.match(/<summary>([^<]*)<\/summary>/u)?.[1]?.trim() || ''
}

// A look at background commands answers the model in data; people see each command and its output.
function readCommandCheck(result = '') {
  try {
    const { job, jobs, output } = JSON.parse(result)
    return {
      commands: (Array.isArray(jobs) ? jobs : [job]).map((entry) => entry?.command).filter(Boolean),
      output: cleanTerminalText(String(output || '')).replace(OTHER_CONTROLS, '').trim(),
    }
  } catch {
    return { commands: [], output: '' }
  }
}

export function buildExecutionEvidenceSections({
  toolKind = 'tool',
  evidence = {},
} = {}) {
  const kind = String(toolKind || 'tool').trim().toLowerCase()
  const sections = []
  // A delegation step's input is planner counters, and its result is the block written for the
  // model; the Agents group under the step shows each agent's outcome instead.
  const delegation = kind === 'agent'
  const input = delegation || kind === 'command_check' ? '' : normalizeText(evidence?.input)
  const rawResult = normalizeText(evidence?.result)
  const check = kind === 'command_check' ? readCommandCheck(rawResult) : null
  const result = delegation && DELEGATION_BLOCK.test(rawResult)
    ? delegationBlockReasons(rawResult)
    : (kind === 'search' ? searchResultForDisplay(rawResult) : check ? check.output : rawResult)
  const outputs = Array.isArray(evidence?.outputs) ? evidence.outputs : []
  const shownOutputs = new Map()

  if (kind === 'command') {
    pushSection(sections, {
      key: 'command',
      label: 'Command',
      value: input,
      truncate: false,
    })
  } else if (check) {
    check.commands.forEach((command, index) => pushSection(sections, { key: `command:${index}`, label: 'Command', value: command, truncate: false }))
  } else if (kind.startsWith('file_')) {
    pushSection(sections, { key: 'path', label: 'Path', value: input })
  } else if (kind === 'search' || kind === 'web_search' || kind === 'conversation_search') {
    pushSection(sections, { key: 'query', label: 'Query', value: input })
  } else if (kind === 'web') {
    pushSection(sections, { key: 'url', label: 'URL', value: input })
  } else if (input) {
    pushSection(sections, { key: 'input', label: 'Input', value: input })
  }

  for (const group of groupOutputsByStream(outputs, { headDropped: evidence?.outputTruncated === true })) {
    const stream = group.stream
    const label = stream === 'stderr' ? 'Stderr' : (stream === 'stdout' ? 'Output' : `Output (${stream})`)
    const previousCount = sections.length
    pushSection(sections, {
      key: `output:${group.key}`,
      label,
      labelKey: stream === 'stderr'
        ? 'core:executionStream.evidence.stderr'
        : (stream === 'stdout' ? 'core:executionStream.evidence.output' : 'core:executionStream.evidence.outputStream'),
      ...(stream === 'stderr' || stream === 'stdout' ? {} : { labelValues: { stream } }),
      value: cleanTerminalText(group.detail).replace(OTHER_CONTROLS, ''),
      keepNewest: true,
    })
    if (sections.length > previousCount) {
      // The command card tints stderr; the labels already name the stream.
      sections.at(-1).stream = stream
      shownOutputs.set(stream, [...(shownOutputs.get(stream) || []), sections.at(-1).value])
    }
  }

  if (evidence?.outputTruncated === true) {
    pushSection(sections, {
      key: 'output-retention',
      label: 'Output retention',
      labelKey: 'core:executionStream.evidence.outputRetention',
      value: 'Earlier output was omitted from this bounded preview.',
      valueKey: 'core:executionStream.evidence.outputRetentionDetail',
      mono: false,
    })
  }

  const backgroundJob = kind === 'command' ? backgroundStartJob(result) : ''
  if (backgroundJob) {
    pushSection(sections, {
      key: 'background-start',
      label: 'Result',
      labelKey: 'core:executionStream.evidence.result',
      value: `Started in the background · job ${backgroundJob}`,
      valueKey: 'core:executionStream.evidence.backgroundStarted',
      mono: false,
    })
    if (sections.at(-1)?.key === 'background-start') sections.at(-1).valueValues = { job: backgroundJob }
  } else if (result && result !== input && !repeatsCommandOutput(result, { kind, shownOutputs, exitCode: evidence?.exitCode })) {
    pushSection(sections, { key: 'result', label: 'Result', value: result, keepNewest: kind === 'command' || Boolean(check) })
  }
  if (!result && evidence?.completionMissing === true) {
    pushSection(sections, {
      key: 'result-missing',
      label: 'Result',
      labelKey: 'core:executionStream.evidence.result',
      value: 'No result was recorded for this step.',
      valueKey: 'core:executionStream.evidence.resultMissing',
      mono: false,
    })
  }

  if (
    kind === 'command'
    && evidence?.exitCode !== null
    && evidence?.exitCode !== undefined
    && evidence?.exitCode !== ''
    && Number.isFinite(Number(evidence.exitCode))
  ) {
    pushSection(sections, {
      key: 'exit-code',
      label: 'Exit code',
      labelKey: 'core:executionStream.evidence.exitCode',
      value: String(Number(evidence.exitCode)),
      mono: false,
    })
  }

  const startedAt = Number(evidence?.startedAt || 0) || 0
  const completedAt = Number(evidence?.completedAt || 0) || 0
  const hasPrimaryEvidence = sections.length > 0
  // Duration alone is not enough to make a row expandable.
  const explicitDurationMs = (
    evidence?.durationMs !== null
    && evidence?.durationMs !== undefined
    && evidence?.durationMs !== ''
    && Number.isFinite(Number(evidence.durationMs))
  ) ? Number(evidence.durationMs) : 0
  // Time spent waiting for the user's approval is not the tool's run time.
  const approvalWaitMs = Math.max(0, Number(evidence?.approvalWaitMs) || 0)
  const durationMs = explicitDurationMs > 0
    ? explicitDurationMs
    : (startedAt > 0 && completedAt > startedAt ? Math.max(0, completedAt - startedAt - approvalWaitMs) : 0)
  // A command's run time always informs; a read, search or edit takes milliseconds, so its time
  // shows only when it was slow enough to matter.
  if (hasPrimaryEvidence && durationMs > 0 && (kind === 'command' || durationMs >= SLOW_STEP_DURATION_MS)) {
    const durationLabel = durationMs >= 1000
      ? `${(durationMs / 1000).toFixed(durationMs >= 10_000 ? 0 : 1)}s`
      : `${durationMs}ms`
    pushSection(sections, {
      key: 'duration',
      label: 'Duration',
      value: durationLabel,
      mono: false,
    })
    // The view formats the number in the interface language; the English label is the fallback.
    sections.at(-1).durationMs = durationMs
  }
  if (hasPrimaryEvidence && approvalWaitMs >= 1000) {
    pushSection(sections, {
      key: 'approval_wait',
      label: 'Waited for approval',
      labelKey: `${EVIDENCE_KEYS}.approvalWait`,
      value: `${Math.round(approvalWaitMs / 1000)}s`,
      mono: false,
    })
    sections.at(-1).durationMs = approvalWaitMs
  }

  return sections
}

export function hasUsefulExecutionEvidence(sections = []) {
  if (!Array.isArray(sections) || sections.length === 0) return false
  return sections.some((section) => {
    const key = String(section?.key || '').trim().toLowerCase()
    if (key === 'duration' || key === 'approval_wait') return false
    return Boolean(normalizeText(section?.value))
  })
}
