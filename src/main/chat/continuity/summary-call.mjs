import { randomUUID } from 'node:crypto'
import { createStreamWithTools } from '../../api-clients/ai-provider.mjs'
import { resolveProviderContextLimitError } from '../provider-context-limit-error.mjs'
import { priceReportedTokenUsage } from '../chat-cost-estimator.mjs'
import { resolveScopedProviderRuntimeSettings } from '../chat-stream-provider-runtime-settings.mjs'
import { hostedSearchTexts } from '../../api-clients/openai-hosted-search-history.mjs'
import { resolveSummaryReasoningEffort } from './summary-reasoning-effort.mjs'
import { estimateTextTokens } from '../token-utils.mjs'
import { isRefusedStop } from '../../../common/chat/refused-reply.mjs'
import { openAIInputCapTokens } from '../../../common/api-clients/openai-input-cap.mjs'
import { isApplicationNoticeMessage, isCheckpointRow, isWakeTurnOpenerMessage, markSummaryRequestRow } from '../../../common/chat/turn-user-message.mjs'
import { withoutTurnContext } from '../../api-clients/openai-turn-instructions.mjs'
import { isHistoryExecutionContext } from '../../../common/chat/history-execution-context.mjs'
import { contextHash, countContextEnvelope, ENVELOPE_ESTIMATE_MARGIN } from './context-assembly.mjs'
import { mapProviderContextUsage } from '../context-usage-provider-mapping.mjs'
import { summaryProviderFailure } from './summary-provider-failure.mjs'
import { isCompactionDeadlineError, summaryCallProgress } from './compaction-job-deadline.mjs'

// The summary call. The request is the envelope it is given (a recorded thread's segment: the
// sources since the last summary section), plus the prompt as the last user message. When that
// does not fit, the history goes as one text transcript shortened oldest first. A merge is the
// same call over the sections instead. A reply without the template gets one nudge, then the
// job fails. The plan-state rule: a summary keeps plans as decisions with their state, and the
// chat mode always comes from the host.

// The least of the window kept free for the summary itself.
const SUMMARY_HEADROOM = 16_000
// Below this much output room the route is not asked for a summary at all.
const MIN_SUMMARY_OUTPUT = 256
// After each "too long" rejection the next attempt aims at this share of the first rejected estimate.
export const TOO_LONG_RETRY_AIMS = Object.freeze([0.85, 0.7, 0.5, 0.35])
// How far one exchange of the transcript is shortened, in order: whole; tool outputs clipped;
// tool outputs removed and inputs clipped; only the user's text, clipped; omitted.
const OUTPUTS_CLIPPED = 1, OUTPUTS_REMOVED = 2, USER_ONLY = 3, OMITTED = 4
const TRANSCRIPT_LEVELS = [0, OUTPUTS_CLIPPED, OUTPUTS_REMOVED, USER_ONLY, OMITTED]
// Characters kept, from the start and end, of a clipped tool input, tool output or user message.
const TRANSCRIPT_CLIP = 2_000
const COMPLETE = new Set(['stop', 'end_turn', 'stop_sequence', 'completed'])
const MAX_RATE_LIMIT_WAIT_MS = 60000

// The provider's count of the whole prompt of one summary call, cached input included.
export function summaryPromptTokens(providerId, usage) {
  if (!usage) return 0
  const tokens = mapProviderContextUsage({ providerId, usage, requestScope: 'full_request' }).providerInputTokens
  return Number.isSafeInteger(tokens) && tokens > 0 ? tokens : 0
}
// Waits before the second and third attempt: a failed summary ends the turn, so a brief provider fault gets time to clear.
const RETRY_WAITS_MS = [2000, 4000]

export const SUMMARY_FORMAT = `Write the summary in Markdown under exactly these headings, in this order. Leave a heading out only when nothing belongs under it.

## Goal
One or two sentences: what the user wants done.

## User constraints
- Requirements, preferences, limits and scope the user set, or "(none)".

## Decisions made
- What was decided, and why, or "(none)".

## Progress
The parts of the goal, sorted by state.
### Done
- Finished parts, or "(none)".

### In progress
- Parts being worked on now, or "(none)".

### Blocked
- Parts that cannot move, and what stops them, or "(none)".

## Next steps
1. What to do next, in order, or "(none)".

## Key files
Up to 15 files or folders the next assistant must open to continue, most important first. Leave out the working directory itself and files only read in passing; include paths outside it when they matter. Write "(none)" when there are none.
- \`[path]\`: [why it matters; for a module built or changed in this work, its key exported symbols and types in one short clause]

## Facts to keep
- Facts the work depends on that the next assistant could not easily find again, or "(none)".`

const SUMMARY_RULES = `Rules:
- Short, single-line bullets. No paragraphs, no nested lists.
- Point to things rather than restating code bodies; keep the exact names of exported symbols and types of modules built or changed in this work, so the next assistant can use them without reading the files again.
- Copy file paths, symbols, commands, error messages, URLs and identifiers exactly.
- Keep only the user's questions and requests that are still open, in the user's exact words. Drop those that later messages answered or settled.
- Keep the state of changes: uncommitted, committed, pushed, under review or merged.
- Record plans (directions, drafts, revisions, reviews, approvals) as decisions with their state: the draft at revision 7 is under the user's review, not approved for implementation. A draft or proposed plan is never a next step to implement unless the user approved it. ADDOM sets the chat mode: never say which mode the work continues in, or treat a mode switch as decided.
- Do not mention summarizing or compaction.`

// The assistant's notes (task_list_write) are its own claims, written from what it had read, and
// ADDOM does not check them. When the prompt said the notes were right, a summary kept a misread note over the file text in its own view. So a source
// in the conversation wins; a note still corrects the assistant's own earlier words. When asked to say where a note differed, it listed "unresolved" conflicts, and the model later ran dozens of searches to settle them. The summary keeps one version and states no conflict.
// A note is model-written and may quote file text, so a tag in it cannot close the block early.
const NOTES_TAG = /<\s*\/?\s*assistant-notes\s*>/gi
export function summaryNotesSection(notes = []) {
  const lines = (Array.isArray(notes) ? notes : []).map((note) => String(note || '').replace(NOTES_TAG, '').trim()).filter(Boolean)
  if (!lines.length) return ''
  return [
    'The assistant keeps these notes outside the conversation, written from what it had read when it wrote them; ADDOM does not check them. '
      + 'Where a note disagrees with a source in the conversation (a file, a tool output or the user\'s words), keep the source\'s version. '
      + 'Where a note corrects something the assistant itself said earlier, follow the note.',
    '<assistant-notes>', ...lines.map((line) => `- ${line}`), '</assistant-notes>',
  ].join('\n')
}

// A summary forked from the chat's own request has the earlier summary in view, inside
// <earlier-conversation>: that part is already summarized, so only what follows it is written.
export const SEGMENT_ONLY_RULE = 'The <earlier-conversation> block above is already summarized: do not repeat, rewrite or restate it. '
  + 'Summarize only the messages after </earlier-conversation>; the user\'s requests before it give the goal.'

// The summary is always written fresh from the messages in view, never as an update of an earlier
// summary: with an earlier summary in view, the model copied its lines forward and missed values
// that changed later.
export function buildSummaryPrompt(notes = [], { segmentOnly = false } = {}) {
  const notesSection = summaryNotesSection(notes)
  return [
    'Summarize the conversation above so that another assistant can pick up the work from this summary alone.',
    ...(segmentOnly ? [SEGMENT_ONLY_RULE] : []),
    'Cover only what the user and the assistant said and did. Leave out the setup the assistant received rather than heard from the user, such as repository conventions, instruction files and environment details: the next assistant gets current copies of those.',
    SUMMARY_FORMAT, SUMMARY_RULES, ...(notesSection ? [notesSection] : []),
    'Do not call tools or carry on with the task.',
    'Reply with the summary only: no introduction, explanation or closing remarks.',
  ].join('\n\n')
}

// A newer part replaces a value only where it says the value changed; a mere mention keeps the
// older value.
export const MERGE_CHANGE_RULE = 'Where a newer part says a value changed, the newer value replaces the older one. A value a newer part only mentions, without saying it changed, does not replace an older value; keep the older value.'

// The merge gets no notes. Each part was written with the notes in view, next to its sources; the
// merge sees only the parts, so a note written before the newest steps read as the assistant
// correcting itself and put the progress back: 4 of 6 test merges with the notes carried stale
// progress, none of 6 without. The merged summary replaces the parts at every merge, so it must not
// grow with the conversation: Haiku's merged summaries grew from 9.8k to 24.9k characters over one
// long build, each merge carrying every older step forward. Finished work collapses to one line per
// milestone.
export const MERGE_LENGTH_RULE = 'Condense as you merge: the merged summary must be no longer than the longest part, and at most about 1,500 words. '
  + 'Collapse finished work into one line per milestone under Done (what was done and where, not how); drop intermediate steps, '
  + 'inventories, per-module implementation details of completed milestones, and details that later work superseded. '
  + 'Under Decisions made and Facts to keep, retain only architectural choices, active constraints, unresolved values, and non-obvious invariants still needed for upcoming work — not an exhaustive log of finished code internals. '
  + 'Keep every active user constraint, open question and next step that still holds.'
export function buildMergePrompt() {
  return [
    'Above are summaries of consecutive parts of one conversation, oldest first. Write one summary that replaces them all, so that another assistant can pick up the work from it alone.',
    MERGE_CHANGE_RULE,
    'Drop what a newer part settles or replaces.',
    MERGE_LENGTH_RULE,
    SUMMARY_FORMAT,
    SUMMARY_RULES,
    'Reply with the summary only. Do not call tools.',
  ].join('\n\n')
}

// The merge request: the user's requests for the goal, then the sections, oldest first. Summaries
// only, never raw output, so the call is small.
export function mergeEnvelope({ sections = [], requests = [] } = {}) {
  const asks = requests.map(text => String(text || '').trim()).filter(Boolean)
  const parts = sections.map((section, index) => `<part n="${index + 1}">\n${String(section?.text || '').trim()}\n</part>`).join('\n\n')
  return [...(asks.length ? [{ role: 'user', content: `The user's requests, for the goal:\n\n${asks.join('\n\n')}` }] : []),
    { role: 'user', content: parts }]
}

export function mergeSections({ sections = [], requests = [], ...options } = {}) {
  return summarizeContext({
    ...options,
    envelope: mergeEnvelope({ sections, requests }),
    tools: {},
    asText: false,
    prompt: buildMergePrompt(),
  })
}

export const SUMMARY_FORMAT_REMINDER = 'Reply with the summary as text, under the exact headings given above. Do not call tools.'

const HEADINGS = SUMMARY_FORMAT.split('\n').filter(line => line.startsWith('##'))
// A heading may carry a trailing colon ("## Goal:").
export const summaryHasSections = text => String(text || '').split('\n')
  .some(line => HEADINGS.includes(line.trim().replace(/\s*:$/, '')))

// Whether this route can be asked for a summary at all.
export function summaryRouteAvailable({ providerId, model, apiKey, authMethod }) {
  return !!providerId && !!model && (!!apiKey || authMethod === 'chatgpt_plan' || ['ollama', 'lmstudio'].includes(providerId))
}

const isSystemRow = row => ['system', 'developer'].includes(row?.role)
const isSummaryRow = row => row?.addomContext?.kind === 'checkpoint_summary'
// An ADDOM notice (an instruction-file change, a command's results, a finished job) is sent in the user
// role but is not the user speaking: it stays in the exchange it arrived in, unless it opened a wake turn.
const isNoticeRow = row => row?.role === 'user' && isApplicationNoticeMessage(row)
const isRequestRow = row => row?.role === 'user' && !(Array.isArray(row.content) && row.content.some(p => p?.type === 'tool-result'))
  && (!isNoticeRow(row) || isWakeTurnOpenerMessage(row))

// `value` cut to TRANSCRIPT_CLIP characters from its start and end, never splitting a surrogate pair.
function clip(value) {
  if (value.length <= TRANSCRIPT_CLIP) return value
  const chars = Array.from(value)
  if (chars.length <= TRANSCRIPT_CLIP) return value
  const half = TRANSCRIPT_CLIP / 2
  return `${chars.slice(0, half).join('')}\n(${chars.length - TRANSCRIPT_CLIP} characters left out)\n${chars.slice(-half).join('')}`
}

export function toolOutputText(output) {
  if (output == null) return ''
  if (typeof output === 'string') return output
  const { type, value } = output
  if (type === 'content' && Array.isArray(value)) return value.map(item => item?.type === 'text' ? item.text
    : `(attached ${item?.mediaType || item?.type || 'content'})`).join('\n')
  if (typeof value === 'string') return value
  return JSON.stringify(value ?? output) ?? ''
}

// One request message as transcript lines at a shortening level; empty for what that level leaves out.
export function transcriptLines(message, level) {
  if (isSystemRow(message) || level === OMITTED) return ''
  const user = isRequestRow(message)
  if (level >= USER_ONLY && !user) return ''
  const speaker = isNoticeRow(message) ? 'ADDOM notice' : message.role === 'user' ? 'User' : 'Assistant'
  const parts = typeof message.content === 'string' ? [{ type: 'text', text: message.content }] : Array.isArray(message.content) ? message.content : []
  const outputLine = (label, output) => level >= OUTPUTS_REMOVED ? `${label}: (left out)` : `${label}: ${level >= OUTPUTS_CLIPPED ? clip(output) : output}`
  const searches = level >= USER_ONLY ? [] : hostedSearchTexts(message).map(text => outputLine('Tool output', text))
  return [...searches, ...parts.flatMap(part => {
    if (part?.type === 'text') {
      if (!part.text) return []
      return [`${speaker}: ${level >= USER_ONLY ? clip(part.text) : part.text}`]
    }
    if (level >= USER_ONLY) return []
    if (['image', 'file'].includes(part?.type)) return [`(${part.mediaType || part.mimeType || part.type} left out)`]
    if (part?.type === 'tool-call') {
      const input = typeof part.input === 'string' ? part.input : JSON.stringify(part.input) ?? ''
      return [`Tool call: ${part.toolName}(${level >= OUTPUTS_REMOVED ? clip(input) : input})`]
    }
    if (part?.type !== 'tool-result') return []
    const label = /error/.test(String(part.output?.type || '')) ? 'Tool error' : 'Tool output'
    return [outputLine(label, toolOutputText(part.output))]
  })].join('\n')
}

// The history as text: the system rows stay in front, as does an earlier summary row when the
// envelope has one (a thread without records sends its whole history), and the
// rest becomes one user message whose exchanges are shortened oldest first, one level
// at a time, until it fits `target`. Every exchange reaches a level before any reaches
// the next, and the newest exchange is never omitted. Null when even that does not fit.
export function transcriptRequest(envelope, target, countMessages = messages => countContextEnvelope(messages, {})) {
  const lead = envelope.filter(row => isSystemRow(row) || isSummaryRow(row))
  const exchanges = envelope.filter(row => !isSystemRow(row) && !isSummaryRow(row))
    .reduce((groups, row) => {
      if (isRequestRow(row) || !groups.length) groups.push([row])
      else groups.at(-1).push(row)
      return groups
    }, [])
    .map(group => TRANSCRIPT_LEVELS.map(level => group.map(row => transcriptLines(row, level)).filter(Boolean).join('\n')))
    .filter(renders => renders[0])
  if (!exchanges.length) return null
  const note = omitted => omitted ? `(${omitted} older ${omitted === 1 ? 'exchange' : 'exchanges'} left out)\n\n` : ''
  // Sized on the margin the envelope count applies, so the whole request lands near `target`.
  const size = text => text ? Math.ceil(estimateTextTokens(JSON.stringify(text)) * ENVELOPE_ESTIMATE_MARGIN) + 1 : 0
  const room = target - countMessages(lead) - estimateTextTokens(note(exchanges.length))
  const levels = exchanges.map(() => 0), newest = exchanges.length - 1
  let total = exchanges.reduce((sum, renders) => sum + size(renders[0]), 0)
  for (const level of TRANSCRIPT_LEVELS.slice(1)) {
    for (let index = 0; index < exchanges.length && total > room; index++) {
      if (index === newest && !exchanges[index][level]) continue
      total += size(exchanges[index][level]) - size(exchanges[index][levels[index]])
      levels[index] = level
    }
  }
  if (total > room) return null
  const omitted = levels.filter((level, index) => !exchanges[index][level]).length
  const text = exchanges.map((renders, index) => renders[levels[index]]).filter(Boolean).join('\n\n')
  return [...lead, { role: 'user', content: note(omitted) + text }]
}

// The chat's tools as schemas only: the definitions stay in the cached prefix and a
// tool call in a summary reply is never run.
const schemaTools = tools => Object.fromEntries(Object.entries(tools || {}).map(([name, t]) => {
  const rest = { ...t }; delete rest.execute
  return [name, rest]
}))

export async function summarizeContext({ envelope = [], tools = {}, modelLimits = {},
  providerId = '', model = '', apiKey = '', authMethod = 'api_key', abortSignal = null, compactionJob = null, summarizer = createStreamWithTools,
  onSummaryUsage = null, onSummaryWait = null, retryWait = ms => new Promise(resolve => setTimeout(resolve, ms)), spendingAlertUsd = null,
  providerRuntimeSettings = null, reasoningEffort = 'provider_default', threadId = '', turnId = '', projectId = '', asText = false, taskNotes = [], prompt: promptOverride = '',
  envelopeTokensAtMost = null, fork = null, fallbackEnvelope = null } = {}) {
  const assertActive = () => { abortSignal?.throwIfAborted(); compactionJob?.assertActive() }
  assertActive()
  // fork: `envelope` is the chat's own request on this route, sent as it is with the chat's request
  // context, so the provider reads it from its prompt cache; `fallbackEnvelope` (the segment) is
  // sent instead when the fork does not fit, and as the text transcript of a "too long" retry.
  const live = fork && typeof fork === 'object' && Array.isArray(envelope) && envelope.length ? envelope : null
  // The turn context ADDOM appends to a request reads as setup, and the prompt says to leave setup
  // out, so a request carrying it could be dropped from the summary. ADDOM's prior-turn notes
  // repeat the recorded tool calls and results already in the history. The fork keeps both: they
  // are part of the cached request, and its prompt names the turn's request.
  envelope = (live ? (Array.isArray(fallbackEnvelope) ? fallbackEnvelope : []) : envelope)
    .filter(row => !isHistoryExecutionContext(row)).map(withoutTurnContext)
  const window = Number(modelLimits.inputTokens)
  // OpenAI's input cap holds for a summary request as for a chat request, whatever ceiling
  // the caller passed (openai-input-cap.mjs).
  const routeCeiling = String(providerId).toLowerCase() === 'openai' ? Math.min(window, openAIInputCapTokens(model, authMethod)) : window
  const ceiling = Number(modelLimits.inputCeilingTokens) > 0 ? Math.min(routeCeiling, Number(modelLimits.inputCeilingTokens)) : routeCeiling
  const outputCap = Number(modelLimits.outputTokens) > 0 ? Number(modelLimits.outputTokens) : Infinity
  if (!(window > 0)) return { status: 'blocked', reason: 'summary_route_unavailable' }
  if (!summaryRouteAvailable({ providerId, model, apiKey, authMethod })) return { status: 'blocked', reason: 'summary_route_unavailable' }
  const prompt = promptOverride || buildSummaryPrompt(taskNotes)
  const forkPrompt = live ? promptOverride || buildSummaryPrompt(taskNotes, { segmentOnly: live.some(isCheckpointRow) }) : prompt
  // Sizes are the envelope estimate, which errs high. When the caller measured this envelope
  // (or one it is part of) on this route, a request that sends the envelope as is counts at
  // most that measurement plus what follows it: a segment of a chat the provider counted at
  // 240k is not sent as a transcript because encrypted reasoning estimates high.
  const estimate = (messages, callTools = {}) => countContextEnvelope(messages, callTools,
    { providerId, model, authMethod, providerRuntimeSettings })
  const measuredEnvelope = Number.isSafeInteger(envelopeTokensAtMost) && envelopeTokensAtMost > 0 ? envelopeTokensAtMost : null
  const base = messages => [live, envelope].find(rows => rows && messages.length >= rows.length && rows.every((row, index) => messages[index] === row))
  const size = (messages, callTools = {}) => {
    const estimated = estimate(messages, callTools)
    const rows = measuredEnvelope && base(messages)
    if (!rows) return estimated
    return Math.min(estimated, measuredEnvelope + (messages.length > rows.length ? estimate(messages.slice(rows.length)) : 0))
  }
  const overhead = estimateTextTokens(forkPrompt) + estimateTextTokens(SUMMARY_FORMAT_REMINDER) + 64
  const requestTools = schemaTools(tools)
  const count = (messages, withTools) => size(messages, withTools ? requestTools : {})
  // Some providers count the output room asked for into the window, so a refused request is sent again
  // with less of it, and a shortened one does not hand the freed tokens back to it.
  let resendOutputCap = Infinity
  const outputFor = (messages, callTools) => Math.max(0, Math.floor(Math.min(outputCap, resendOutputCap, window - size(messages, callTools))))
  // The largest request that still leaves SUMMARY_HEADROOM of the window (or the route's
  // whole output, when smaller) for the summary.
  const room = Math.min(ceiling, window - Math.min(SUMMARY_HEADROOM, outputCap))
  // The request to send: unchanged when it fits, else the text transcript aimed at
  // `target`. The transcript sizes exchanges by their text; the whole request is
  // then counted as dispatched and the target lowered by any overshoot.
  const choose = (target, text) => {
    if (!text && live && count(live, true) + overhead <= room) return { messages: live, tools: requestTools, path: 'envelope', fork: true, prompt: forkPrompt }
    if (!text && count(envelope, true) + overhead <= room) return { messages: envelope, tools: requestTools, path: 'envelope', prompt }
    for (let aim = target, tries = 0; tries < 4; tries++) {
      const transcript = transcriptRequest(envelope, aim, messages => count(messages, false))
      if (!transcript) return null
      const over = count(transcript, false) - target
      if (over <= 0) return { messages: transcript, tools: {}, path: 'transcript', prompt }
      aim -= Math.max(over, Math.ceil(aim * 0.02)) + 64
    }
    return null
  }
  let request = choose(room - overhead, asText)
  if (!request) return { status: 'failed', reason: 'summary_input_exceeds_window' }
  // A route that cannot write even a short summary is not asked for one.
  if (outputFor([...request.messages, markSummaryRequestRow({ role: 'user', content: request.prompt })], request.tools) < MIN_SUMMARY_OUTPUT) {
    return { status: 'blocked', reason: 'summary_limits_unavailable' }
  }
  const chatRuntimeSettings = resolveScopedProviderRuntimeSettings(providerId, providerRuntimeSettings)
  const chatEffort = String(chatRuntimeSettings?.reasoningEffort || '').trim() || 'provider_default'
  const effort = resolveSummaryReasoningEffort({ providerId, model, authMethod, reasoningEffort, chatEffort })
  providerRuntimeSettings = effort !== 'provider_default' ? { ...chatRuntimeSettings, reasoningEffort: effort } : chatRuntimeSettings
  // A fork keeps the chat's effort on every route: the effort is rendered ahead of the prompt, so a
  // changed one misses the cache the fork is sent for (platform.claude.com prompt caching, "What
  // invalidates the cache"; aistudio.google.com/docs/caching, a changed thinking_level breaks the
  // whole prefix; developers.openai.com/api/docs/guides/prompt-caching, "Keep the top-level
  // reasoning.effort at its original value"; all read 2026-12-01). A short summary is not worth a
  // cold prefix. Only a segment request, which reads no chat cache, runs at the summary effort.
  const keepsChatEffort = request => !!request.fork
  // A fork sends the chat's OpenAI stored state: an API-key chat replays its reasoning as item
  // references, which only a stored request carries (developers.openai.com Responses create,
  // `store`, and the reasoning items cookbook, read 2026-12-03). Never the chat's response chain:
  // the summary reads the whole request and must not continue the chat's stored responses.
  const forkOpenAIContext = Object.fromEntries(Object.entries(fork?.requestContext?.openai || {})
    .filter(([key]) => key !== 'previousResponseId' && key !== 'conversationId'))
  const ledger = { jobId: `compaction_${randomUUID()}`, path: request.path, calls: 0, tokens: 0, costUsd: authMethod === 'chatgpt_plan' ? null : 0,
    measuredInputTokens: 0, measuredOutputTokens: 0, cachedInputTokens: 0, cacheHits: 0, elapsedMs: 0, attempts: [], authMethod, forked: !!request.fork,
    ...(measuredEnvelope ? { envelopeTokensAtMost: measuredEnvelope } : {}) }
  compactionJob?.observeLedger?.(ledger)
  const started = Date.now()
  const finish = result => ({ ...result, ledger: Object.assign(ledger, { path: request?.path || ledger.path, forked: !!request?.fork, elapsedMs: Date.now() - started, wallTimeMs: Date.now() - started,
    spendingAlert: Number.isFinite(spendingAlertUsd) && spendingAlertUsd > 0 && ledger.costUsd != null && ledger.costUsd >= spendingAlertUsd }) })
  // One model call; a passing fault is sent up to twice more after a short wait or the
  // provider's retry-after. Auth, billing, quota, local prompt validation errors and a rate
  // limit longer than a minute are terminal. Returns the reply, { tooLong, inputTokens } or { failure }.
  const call = async (stage, messages, callTools, forked = false) => {
    for (let attempt = 0; attempt < 3; attempt++) {
      assertActive()
      const inputTokens = size(messages, callTools)
      const maxOutputTokens = outputFor(messages, callTools)
      // The size the call was sent at, its bare estimate and the provider's count of it.
      const record = { stage, attempt: attempt + 1, providerId, model, authMethod,
        inputEstimateTokens: inputTokens, requestEstimateTokens: estimate(messages, callTools), promptInputTokens: 0, outputReserveTokens: maxOutputTokens,
        stopReason: null, rawStopReason: null, inputTokens: 0, outputTokens: 0, cachedInputTokens: 0, startedAt: Date.now(), elapsedMs: 0, state: 'failed' }
      ledger.attempts.push(record); ledger.calls++
      let result
      const progress = summaryCallProgress(record, compactionJob)
      try {
        const callEffort = keepsChatEffort({ fork: forked }) ? chatEffort : effort
        result = await summarizer(providerId, apiKey, messages, { model, tools: callTools, maxOutputTokens, abortSignal,
          providerRuntimeSettings: keepsChatEffort({ fork: forked }) ? chatRuntimeSettings : providerRuntimeSettings,
          // The chat thread id serves only the prompt-cache key; the turn id lets host
          // context keep the place and snapshot the chat sent. A fork replays the chat's Turn State
          // copies without a new one.
          // Thinking mode keeps OpenAI's allowed_tools restriction, which leaves its cache intact
          // (developers.openai.com Prompt Caching 201, read 2026-12-01).
          requestContext: { ...(forked ? { ...fork.requestContext, turnStateReplay: true } : {}), mode: 'thinking',
            inlineCompletion: true,
            threadId: threadId || (forked ? String(fork?.requestContext?.threadId || '') : ''),
            turnId: turnId || (forked ? String(fork?.requestContext?.turnId || '') : ''),
            projectId, reasoningEffort: callEffort,
            openai: { ...(forked ? forkOpenAIContext : {}), reasoningEffort: callEffort }, anthropic: { reasoningEffort: callEffort } } }, progress, progress)
      } catch (error) {
        progress.finish()
        record.elapsedMs = Date.now() - record.startedAt
        if (abortSignal?.aborted || error?.name === 'AbortError' || isCompactionDeadlineError(error)) throw error
        const failure = record.providerFailure = summaryProviderFailure(error)
        if (resolveProviderContextLimitError(error)) return { tooLong: true, inputTokens, maxOutputTokens }
        if (attempt === 2 || ['auth', 'billing', 'quota', 'local_invalid_request'].includes(failure.category)
          || failure.category === 'rate_limit' && failure.retryAfterMs > MAX_RATE_LIMIT_WAIT_MS) return { failure }
        const waitMs = Math.max(RETRY_WAITS_MS[attempt], failure.retryAfterMs || 0), waitStart = Date.now()
        const waiting = failure.category === 'rate_limit' ? { version: 1, jobId: ledger.jobId, providerId, model, stage, attempt: attempt + 1,
          state: 'waiting', waitMs, retryAfterMs: failure.retryAfterMs || 0, startedAt: waitStart, retryAt: waitStart + waitMs } : null
        if (waiting) { record.rateLimitWait = waiting; await onSummaryWait?.(waiting) }
        assertActive()
        await retryWait(waitMs, abortSignal)
        assertActive()
        if (waiting) { record.rateLimitWait = { ...waiting, state: 'resumed' }; await onSummaryWait?.(record.rateLimitWait) }
        continue
      }
      progress.finish()
      record.elapsedMs = Date.now() - record.startedAt
      record.stopReason = String(result?.stopReason || '').slice(0, 64); record.rawStopReason = String(result?.rawStopReason || '').slice(0, 64)
      record.inputTokens = Math.max(0, Number(result?.usage?.inputTokens) || 0); record.outputTokens = Math.max(0, Number(result?.usage?.outputTokens) || 0)
      record.cachedInputTokens = Math.max(0, Number(result?.usage?.cachedInputTokens) || 0)
      record.promptInputTokens = summaryPromptTokens(providerId, result?.usage)
      ledger.measuredInputTokens += record.inputTokens; ledger.measuredOutputTokens += record.outputTokens
      // The tokens the provider counted, not the reserve the call was sent with.
      ledger.tokens = ledger.measuredInputTokens + ledger.measuredOutputTokens
      ledger.cachedInputTokens += record.cachedInputTokens; if (record.cachedInputTokens > 0) ledger.cacheHits++
      const cost = priceReportedTokenUsage({ providerId, model, authMethod, serviceTier: result?.providerResponseMeta?.serviceTier, usage: result?.usage })
      ledger.costUsd = cost.costAvailable && ledger.costUsd != null ? ledger.costUsd + cost.costUsd : null
      await onSummaryUsage?.({ providerId, authMethod, model: result?.providerResponseMeta?.modelId || model, usage: result?.usage,
        usageId: `${ledger.jobId}:${ledger.calls}`, serviceTier: result?.providerResponseMeta?.serviceTier })
      assertActive()
      record.state = COMPLETE.has(record.stopReason.toLowerCase()) ? 'complete' : 'incomplete'
      return { text: String(result?.text || '').trim(), complete: record.state === 'complete',
        refused: [record.stopReason, record.rawStopReason].some(isRefusedStop), requestHash: contextHash({ providerId, model, stage, messages }) }
    }
  }
  // A reply that ignores the template gets one reminder before it counts as a failure.
  const send = async ({ messages, tools: callTools, prompt: requestPrompt, fork: forked = false }) => {
    const prompted = [...messages, markSummaryRequestRow({ role: 'user', content: requestPrompt })]
    let reply = await call('summary', prompted, callTools, forked)
    if (reply.tooLong || reply.failure) return reply
    if (reply.complete && summaryHasSections(reply.text)) return reply
    if (reply.refused) return { ...reply, unusable: 'summary_completion_unverified' }
    reply = await call('nudge', [...prompted, markSummaryRequestRow({ role: 'user', content: SUMMARY_FORMAT_REMINDER })], callTools, forked)
    if (reply.tooLong || reply.failure) return reply
    if (reply.complete && summaryHasSections(reply.text)) return reply
    return { ...reply, unusable: reply.complete ? 'summary_template_missing' : 'summary_completion_unverified' }
  }
  let rejected = null
  for (let rejections = 0; ;) {
    const reply = await send(request)
    if (reply.failure) return finish({ status: 'failed', reason: 'summary_provider_failed', providerFailure: reply.failure })
    if (reply.unusable) return finish({ status: 'failed', reason: reply.unusable, ...(reply.refused ? { refused: true } : {}) })
    if (!reply.tooLong) return finish({ status: 'ready', text: reply.text, path: request.path })
    // The same request with the least output room comes first: it loses nothing.
    if (reply.maxOutputTokens > SUMMARY_HEADROOM) {
      resendOutputCap = SUMMARY_HEADROOM
      continue
    }
    // A "too long" rejection means the estimate ran low: resend as text aimed at a
    // shrinking share of the first rejected estimate, then give up.
    const step = TOO_LONG_RETRY_AIMS[rejections++]
    if (step === undefined) return finish({ status: 'failed', reason: 'summary_input_exceeds_window' })
    rejected ??= reply.inputTokens
    request = choose(Math.floor(rejected * step), true)
    if (!request) return finish({ status: 'failed', reason: 'summary_input_exceeds_window' })
  }
}
