const APP_VERSION_ARG_PREFIX = '--addom-app-version='
const INITIAL_APPEARANCE_ARG_PREFIX = '--addom-initial-appearance='
const INITIAL_BACKGROUND_TONE_ARG_PREFIX = '--addom-initial-background-tone='
// Dark and light tone ids; the renderer re-validates against the presets.
const INITIAL_BACKGROUND_TONES = new Set([
  'obsidian', 'charcoal', 'graphite', 'slate', 'ash', 'smoke',
  'porcelain', 'paper', 'linen', 'mist', 'stone', 'pebble',
])

function readVersionFromProcessArgs() {
  const argv = Array.isArray(process?.argv) ? process.argv : []
  for (const entry of argv) {
    const value = String(entry || '')
    if (!value.startsWith(APP_VERSION_ARG_PREFIX)) continue
    const version = value.slice(APP_VERSION_ARG_PREFIX.length).trim()
    if (version) return version
  }
  return ''
}

function resolveAppVersion() {
  const envVersion = String(process?.env?.npm_package_version || '').trim()
  if (envVersion) return envVersion
  const argvVersion = readVersionFromProcessArgs()
  if (argvVersion) return argvVersion
  return '0.3.1-beta'
}

function resolveInitialAppearance() {
  const argv = Array.isArray(process?.argv) ? process.argv : []
  for (const entry of argv) {
    const value = String(entry || '')
    if (!value.startsWith(INITIAL_APPEARANCE_ARG_PREFIX)) continue
    const appearance = value.slice(INITIAL_APPEARANCE_ARG_PREFIX.length).trim().toLowerCase()
    if (appearance === 'light' || appearance === 'dark') return appearance
  }
  return 'dark'
}

function resolveInitialBackgroundTone() {
  const argv = Array.isArray(process?.argv) ? process.argv : []
  for (const entry of argv) {
    const value = String(entry || '')
    if (!value.startsWith(INITIAL_BACKGROUND_TONE_ARG_PREFIX)) continue
    const tone = value.slice(INITIAL_BACKGROUND_TONE_ARG_PREFIX.length).trim().toLowerCase()
    if (INITIAL_BACKGROUND_TONES.has(tone)) return tone
  }
  return ''
}

function asTrimmedString(value) {
  return String(value ?? '').trim()
}

function asString(value) {
  return String(value ?? '')
}

function asPlainObject(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {}
}

function notifyRendererOption(options = {}) {
  return asPlainObject(options).notifyRenderer === false ? { notifyRenderer: false } : {}
}

function isPlainObject(value) {
  return value && typeof value === 'object' && !Array.isArray(value)
}

function asBoolean(value) {
  return value === true
}

function asOptionalRoundedNumber(value) {
  const n = Number(value)
  if (!Number.isFinite(n)) return undefined
  return Math.round(n)
}

function asStringArray(value) {
  if (!Array.isArray(value)) return []
  return value
    .map((entry) => asTrimmedString(entry))
    .filter(Boolean)
}

function sanitizeOpenAIAssetPayload(value) {
  const source = asPlainObject(value)
  const sanitized = { ...source }
  delete sanitized.apiKey
  return sanitized
}

function normalizeChatTurnOptions(value) {
  const source = asPlainObject(value)
  const openai = asPlainObject(source.openai)
  const command = asPlainObject(source.command)
  const nextOpenAI = {}
  const nextCommand = {}
  const requiredAgentDelegation = normalizeRequiredAgentDelegation(source.requiredAgentDelegation)
  const processingMode = asTrimmedString(source.processingMode).toLowerCase()
  const planAction = normalizePlanAction(source.planAction)

  if (openai.forceManualCompaction === true) nextOpenAI.forceManualCompaction = true
  if (openai.commandOnly === true) nextOpenAI.commandOnly = true

  if (command.disableTools === true) nextCommand.disableTools = true

  const nextTurnOptions = {}
  if (processingMode === 'standard' || processingMode === 'fast') {
    nextTurnOptions.processingMode = processingMode
  }
  if (Object.keys(nextOpenAI).length > 0) nextTurnOptions.openai = nextOpenAI
  if (Object.keys(nextCommand).length > 0) nextTurnOptions.command = nextCommand
  if (requiredAgentDelegation) nextTurnOptions.requiredAgentDelegation = requiredAgentDelegation
  if (planAction) nextTurnOptions.planAction = planAction
  const requiredCommand = normalizeRequiredCommand(source.requiredCommand)
  if (requiredCommand) nextTurnOptions.requiredCommand = requiredCommand
  const timelineAction = asTrimmedString(source.timelineAction).toLowerCase()
  if (['synthesize_direction', 'draft_plan', 'revise_plan', 'implement_plan', 'terminate_plan', 'helpers_finished', 'command_finished', 'continue_helpers'].includes(timelineAction)) nextTurnOptions.timelineAction = timelineAction
  const retryOfTurnId = asTrimmedString(source.retryOfTurnId).slice(0, 160)
  if (retryOfTurnId) nextTurnOptions.retryOfTurnId = retryOfTurnId
  return nextTurnOptions
}

// Same limits as src/main/chat/required-command-input.mjs.
function normalizeRequiredCommand(value) {
  const source = asPlainObject(value)
  const kind = asTrimmedString(source.kind).toLowerCase()
  if (kind === 'pipeline') {
    const pipelineId = asTrimmedString(source.pipelineId).slice(0, 120)
    return pipelineId ? { kind, pipelineId, context: asTrimmedString(source.context).slice(0, 4000) } : null
  }
  if (kind === 'council') {
    const instruction = asTrimmedString(source.instruction).slice(0, 12000)
    return instruction ? { kind, instruction } : null
  }
  return null
}

function normalizePlanAction(value) {
  const source = asPlainObject(value)
  const kind = asTrimmedString(source.kind).toLowerCase()
  if (kind !== 'synthesize_direction' && kind !== 'draft_plan' && kind !== 'revise_plan') return null
  const planId = asTrimmedString(source.planId).slice(0, 128)
  const requestId = asTrimmedString(source.requestId).slice(0, 160)
  const expectedRevision = Number(source.expectedRevision)
  const expectedDirectionRevision = Number(source.expectedDirectionRevision)
  const expectedAnswerRevision = Number(source.expectedAnswerRevision)
  if (!planId || !Number.isInteger(expectedRevision) || !Number.isInteger(expectedDirectionRevision)) return null
  if (kind === 'synthesize_direction' && (!requestId || !Number.isInteger(expectedAnswerRevision))) return null
  if (kind === 'revise_plan' && !requestId) return null
  // A Revise plan sends its review comments, a Change direction the words that asked for it.
  const reviewNotes = kind === 'revise_plan' || kind === 'synthesize_direction' ? normalizeReviewNotes(source.reviewNotes) : []
  return {
    kind,
    planId,
    ...(requestId ? { requestId } : {}),
    expectedRevision,
    expectedDirectionRevision,
    ...(Number.isInteger(expectedAnswerRevision) ? { expectedAnswerRevision } : {}),
    ...(reviewNotes.length > 0 ? { reviewNotes } : {}),
  }
}

// Same bounds as normalizeTimelineReviewNotes (src/common/chat/timeline-user-action.mjs).
function clipReviewNoteText(value, maxLength) {
  const normalized = asTrimmedString(value).replace(/\s+/g, ' ')
  return normalized.length > maxLength ? `${normalized.slice(0, maxLength - 1).trimEnd()}\u2026` : normalized
}

function normalizeReviewNotes(value) {
  return (Array.isArray(value) ? value : [])
    .map((note) => ({
      instruction: clipReviewNoteText(asPlainObject(note).instruction, 400),
      excerpt: clipReviewNoteText(asPlainObject(note).excerpt ?? asPlainObject(note).blockText, 80),
    }))
    .filter((note) => note.instruction)
    .slice(0, 20)
}

function normalizeRequiredAgentDelegation(value) {
  const source = asPlainObject(value)
  const route = asTrimmedString(source.route).toLowerCase()
  const normalizedRoute = route === 'orchestrated_single' || route === 'orchestrated_fanout'
    ? route
    : ''
  const tasks = Array.isArray(source.tasks)
    ? source.tasks.slice(0, 100).map((task, index) => {
      const row = asPlainObject(task)
      const instruction = asTrimmedString(row.instruction).slice(0, 12_000)
      const agentRoleId = asTrimmedString(row.agentRoleId).slice(0, 160)
      const agentRole = asTrimmedString(row.agentRole).slice(0, 240)
      if (!instruction || (!agentRoleId && !agentRole)) return null
      return {
        task_id: (asTrimmedString(row.task_id) || `task_${index + 1}`).slice(0, 160),
        agentRoleId,
        agentRole,
        instruction,
        injected_context: (
          asTrimmedString(row.injected_context)
          || 'User-selected agent task. Inspect the current project with the available read/search tools.'
        ).slice(0, 4_000),
        expected_output_format: (
          asTrimmedString(row.expected_output_format)
          || 'Return a concise, actionable result in natural Markdown with file references when relevant.'
        ).slice(0, 1_000),
      }
    }).filter(Boolean)
    : []
  if (tasks.length === 0) return null
  return {
    route: normalizedRoute || (tasks.length === 1 ? 'orchestrated_single' : 'orchestrated_fanout'),
    tasks,
  }
}

function requireNonEmptyString(value, label = 'value') {
  if (typeof value !== 'string') {
    throw new TypeError(`${label} must be a string`)
  }
  const normalized = value.trim()
  if (!normalized) {
    throw new TypeError(`${label} is required`)
  }
  return normalized
}

function normalizeHttpUrl(value) {
  const raw = requireNonEmptyString(value, 'url')
  let parsed
  try {
    parsed = new URL(raw)
  } catch {
    throw new TypeError('url must be a valid URL')
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new TypeError('url must use http or https')
  }
  return parsed.toString()
}

function normalizeUpdateInstallPreflight(value) {
  const source = isPlainObject(value) ? value : null
  if (!source
    || !Number.isSafeInteger(source.dirtyTabCount)
    || source.dirtyTabCount < 0
    || source.dirtyTabCount > 10_000
    || !Number.isFinite(source.capturedAt)
    || source.capturedAt < 0) {
    return null
  }
  return {
    dirtyTabCount: source.dirtyTabCount,
    capturedAt: source.capturedAt,
  }
}

module.exports = {
  readVersionFromProcessArgs,
  resolveAppVersion,
  resolveInitialAppearance,
  resolveInitialBackgroundTone,
  asTrimmedString,
  asString,
  asPlainObject,
  notifyRendererOption,
  isPlainObject,
  asBoolean,
  asOptionalRoundedNumber,
  asStringArray,
  sanitizeOpenAIAssetPayload,
  normalizeChatTurnOptions,
  requireNonEmptyString,
  normalizeHttpUrl,
  normalizeUpdateInstallPreflight,
}
