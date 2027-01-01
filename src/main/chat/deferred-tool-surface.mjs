import { jsonSchema } from 'ai'

import { validateToolInput } from '../tools/tool-input-validator.mjs'
import { resolveAnthropicToolSearchSupport, resolveOpenAIToolSearchSupport } from '../../common/api-clients/model-registry-tool-search-data.mjs'
import { canonicalizeRequestedModel } from '../../common/api-clients/ai-provider-model-utils.mjs'
import { isDeferLoadingTool, withAnthropicDeferLoading } from '../api-clients/anthropic-tool-references.mjs'
import {
  buildOpenAIToolSearchTool, isOpenAIDeferLoadingTool, isOpenAIHostedMcpTool, isOpenAIToolSearchTool,
  openAIToolSearchTransportAllowed, withOpenAIDeferLoading,
} from '../api-clients/openai-tool-search.mjs'

export const TOOL_SEARCH_TOOL_NAME = 'tool_search'
export const CALL_TOOL_TOOL_NAME = 'call_tool'

// Tool families the model loads on demand. browser_action stays core. Git reads and Files are used
// only in their own workflows; run_command and write_file cover most of them. git_commit stays
// core: offered only on demand, models staged through run_command instead.
export const DEFERRED_TOOL_FAMILIES = Object.freeze([
  Object.freeze({ title: 'Terminal sessions', tools: Object.freeze([
    'terminal_session_list', 'terminal_session_open', 'terminal_session_read_snapshot',
    'terminal_session_wait_for_output', 'terminal_session_attach', 'terminal_session_write',
    'terminal_session_resize', 'terminal_session_signal', 'terminal_session_close',
  ]) }),
  Object.freeze({ title: 'Git', tools: Object.freeze(['git_status', 'git_diff', 'git_log']) }),
  Object.freeze({ title: 'Files', tools: Object.freeze(['rename_file', 'delete_file', 'create_directory']) }),
  Object.freeze({ title: 'Background commands', tools: Object.freeze(['list_background_commands', 'stop_background_command']) }),
  Object.freeze({ title: 'Recovery', tools: Object.freeze(['rollback_file', 'git_checkout_file', 'read_artifact_revision', 'apply_artifact_revision']) }),
  Object.freeze({ title: 'Agents', tools: Object.freeze(['agent_catalog', 'send_message', 'interrupt_agent']) }),
  Object.freeze({ title: 'Curated skills', tools: Object.freeze(['list_curated_skills', 'install_curated_skill']) }),
  Object.freeze({ title: 'Charts', tools: Object.freeze(['chart_guide']) }),
  Object.freeze({ title: 'Mockups', tools: Object.freeze(['mockup_guide']) }),
  // Leaving a plan is rare and comes on the user's word; the brief names it in every mode.
  Object.freeze({ title: 'Plans', tools: Object.freeze(['plan_drop']) }),
  // The user's instruction files change on the user's word, which can be a lasting rule said in
  // passing. With the tool loaded only on demand, models followed such rules in the thread but
  // never saved them.
  Object.freeze({ title: 'Instructions', tools: Object.freeze(['update_instructions']),
    note: 'also when the user states a lasting rule or preference in passing' }),
  Object.freeze({ title: 'Automations', tools: Object.freeze(['automations']),
    note: 'for anything the user wants done later, repeatedly or on a schedule, or to change that' }),
])

const FAMILY_BY_TOOL_NAME = new Map(DEFERRED_TOOL_FAMILIES.flatMap((family) => family.tools.map((name) => [name, family])))
const NATIVE_LOADING = new Set(['anthropic_native', 'openai_native'])

// Namespace a family goes under where the provider groups deferred tools (OpenAI Responses).
export function deferredToolFamilyNamespace(family) {
  return `addom_${String(family?.title || '').toLowerCase().replace(/[^a-z0-9]+/g, '_')}`
}
const DEFAULT_SEARCH_RESULTS = 5
const MAX_SEARCH_RESULTS = 10

const TOOL_SEARCH_PARAMETERS = Object.freeze({
  type: 'object',
  properties: {
    query: {
      type: 'string',
      description: '"select:name1,name2" loads those tools by exact name; other text matches tool names and descriptions.',
    },
    max_results: { type: 'integer', minimum: 1, maximum: MAX_SEARCH_RESULTS, description: `Most tools to return (default ${DEFAULT_SEARCH_RESULTS}).` },
  },
  required: ['query'],
  additionalProperties: false,
})

const CALL_TOOL_PARAMETERS = Object.freeze({
  type: 'object',
  properties: {
    name: { type: 'string', description: 'Exact name of a deferred tool.' },
    arguments: { type: 'object', description: 'Arguments that follow the definition tool_search returned.', additionalProperties: true },
  },
  required: ['name'],
  additionalProperties: false,
})

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function validationFailure(toolName, message) {
  return { success: false, error: Object.assign(new Error(`Invalid input for ${toolName}: ${message}`), { code: 'invalid_tool_input', toolName }) }
}

function validateToolSearchInput(value) {
  if (!isPlainObject(value) || typeof value.query !== 'string' || !value.query.trim()) return validationFailure(TOOL_SEARCH_TOOL_NAME, 'query is required.')
  const maxResults = value.max_results
  if (maxResults !== undefined && maxResults !== null && (!Number.isInteger(maxResults) || maxResults < 1 || maxResults > MAX_SEARCH_RESULTS)) {
    return validationFailure(TOOL_SEARCH_TOOL_NAME, `max_results must be an integer from 1 to ${MAX_SEARCH_RESULTS}.`)
  }
  return { success: true, value: { query: value.query, ...(Number.isInteger(maxResults) ? { max_results: maxResults } : {}) } }
}

function validateCallToolInput(value) {
  if (!isPlainObject(value) || typeof value.name !== 'string' || !value.name.trim()) return validationFailure(CALL_TOOL_TOOL_NAME, 'name is required.')
  const args = value.arguments ?? {}
  if (!isPlainObject(args)) return validationFailure(CALL_TOOL_TOOL_NAME, 'arguments must be an object.')
  return { success: true, value: { name: value.name.trim(), arguments: args } }
}

export function buildDeferredToolLoaders({ loading = 'fallback' } = {}) {
  // OpenAI runs its own hosted tool_search; a loaded tool is then called directly by name.
  if (loading === 'openai_native') return { [TOOL_SEARCH_TOOL_NAME]: buildOpenAIToolSearchTool() }
  const toolSearch = {
    [TOOL_SEARCH_TOOL_NAME]: {
      description: loading === 'anthropic_native'
        ? 'Load the full definitions of deferred tools named in the execution brief. A loaded tool is then called directly by its name.'
        : 'Load the full definitions of deferred tools named in the execution brief. Then run a loaded tool with call_tool.',
      inputSchema: jsonSchema(TOOL_SEARCH_PARAMETERS, { validate: validateToolSearchInput }),
    },
  }
  if (loading === 'anthropic_native') return toolSearch
  return {
    ...toolSearch,
    [CALL_TOOL_TOOL_NAME]: {
      description: 'Run a deferred tool by its exact name. Its arguments follow the definition tool_search returned; validation and approvals apply as for any tool.',
      inputSchema: jsonSchema(CALL_TOOL_PARAMETERS, { validate: validateCallToolInput }),
    },
  }
}

function definitionSize(definition = {}) {
  return String(definition?.description || '').length + JSON.stringify(definition?.inputSchema?.jsonSchema ?? {}).length
}

// Deferral needs ADDOM-run tool calls; provider-owned runtimes keep their own tool list.
// Anthropic models with tool search load deferred tools natively (defer_loading + tool_reference),
// OpenAI API-key models with tool search through the hosted tool_search when the turn reaches the
// stream transport; every other route uses the tool_search/call_tool fallback. The ChatGPT plan route
// rejects the hosted tool_search (only web_search and function/custom tools), so it uses the fallback.
export function resolveDeferredToolLoading(selection = {}, { providerId = '', modelId = '', runtimeSettings = null, authMethod = '' } = {}) {
  const kind = String(selection?.toolSurfaceKind || '').trim().toLowerCase()
  const components = Array.isArray(selection?.toolSurfaceComponents) ? selection.toolSurfaceComponents : []
  if (!kind || kind === 'none' || components.includes('provider_owned_runtime')) return 'off'
  const provider = String(providerId || '').trim().toLowerCase()
  const model = String(modelId || '').trim()
  if (provider === 'anthropic' && model && (resolveAnthropicToolSearchSupport(provider, model)
    || resolveAnthropicToolSearchSupport(provider, canonicalizeRequestedModel(provider, model).effectiveModelId))) return 'anthropic_native'
  if (provider === 'openai' && authMethod !== 'chatgpt_plan' && model && resolveOpenAIToolSearchSupport(provider, model)
    && openAIToolSearchTransportAllowed(model, runtimeSettings)) return 'openai_native'
  return 'fallback'
}

const ROOT_ONLY_DEFERRED_TOOLS = new Set(['send_message', 'interrupt_agent'])

export function applyDeferredToolSurface(selection = {}, { loading = resolveDeferredToolLoading(selection) } = {}) {
  const tools = isPlainObject(selection?.tools) ? selection.tools : {}
  const unchanged = { ...selection, deferredTools: {}, deferredToolLoading: 'off' }
  if (loading !== 'fallback' && !NATIVE_LOADING.has(loading)) return unchanged
  const hasRootDelegation = Object.prototype.hasOwnProperty.call(tools, 'delegate_tasks')
  const coreTools = {}
  const deferredTools = {}
  for (const [name, definition] of Object.entries(tools)) {
    const isDeferred = FAMILY_BY_TOOL_NAME.has(name) && (hasRootDelegation || !ROOT_ONLY_DEFERRED_TOOLS.has(name))
    if (isDeferred) deferredTools[name] = definition
    else coreTools[name] = definition
  }
  const loaders = buildDeferredToolLoaders({ loading })
  // Deferral must shrink the request: never trade a small family for the loader tools.
  const deferredSize = Object.values(deferredTools).reduce((sum, definition) => sum + definitionSize(definition), 0)
  const loaderSize = Object.values(loaders).reduce((sum, definition) => sum + definitionSize(definition), 0)
  // Hosted MCP servers are deferred whole by OpenAI's tool_search, so they alone justify it.
  const hostedMcp = loading === 'openai_native' && Object.values(coreTools).some(isOpenAIHostedMcpTool)
  if (deferredSize <= loaderSize && !hostedMcp) return unchanged
  // Native: the API needs every deferred definition in the request; defer_loading keeps them out of context.
  const nativeDeferred = loading === 'anthropic_native'
    ? Object.fromEntries(Object.entries(deferredTools).map(([name, definition]) => [name, withAnthropicDeferLoading(definition)]))
    : loading === 'openai_native' ? openAINamespacedDeferred(deferredTools) : {}
  return {
    ...selection,
    tools: { ...coreTools, ...loaders, ...nativeDeferred },
    deferredTools,
    deferredToolLoading: loading,
    ...(Object.prototype.hasOwnProperty.call(selection, 'toolSurfaceVisibleCount')
      ? { toolSurfaceVisibleCount: Object.keys(coreTools).length + Object.keys(loaders).length }
      : {}),
    excludedToolsWithReasons: [
      ...(Array.isArray(selection?.excludedToolsWithReasons) ? selection.excludedToolsWithReasons : []),
      ...Object.keys(deferredTools).map((toolName) => ({ toolName, reason: 'deferred_until_tool_search' })),
    ],
  }
}

function openAINamespacedDeferred(deferredTools = {}) {
  return Object.fromEntries(listDeferredToolFamilies(deferredTools).flatMap((family) => {
    // Every tool in a namespace must carry the same description, or the SDK refuses the request.
    const namespace = { name: deferredToolFamilyNamespace(family), description: `ADDOM ${family.title.toLowerCase()} tools: ${family.tools.join(', ')}.` }
    return family.tools.map((name) => [name, withOpenAIDeferLoading(deferredTools[name], namespace)])
  }))
}

export function listDeferredToolFamilies(deferredTools = {}) {
  const available = isPlainObject(deferredTools) ? deferredTools : {}
  return DEFERRED_TOOL_FAMILIES
    .map((family) => ({ title: family.title, tools: family.tools.filter((name) => Object.prototype.hasOwnProperty.call(available, name)),
      ...(family.note ? { note: family.note } : {}) }))
    .filter((family) => family.tools.length > 0)
}

function formatToolDefinition(name, definition) {
  return [
    `## ${name}`,
    String(definition?.description || '').trim(),
    `Parameters (JSON Schema): ${JSON.stringify(definition?.inputSchema?.jsonSchema ?? {})}`,
  ].filter(Boolean).join('\n')
}

const words = (text) => String(text || '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)

// Keyword search ranks like BM25 at its simplest: a name or family hit outweighs a description
// hit, a term most descriptions contain carries no weight, and a weak match is not loaded
// beside a strong one. A query naming a direct tool is told to call it.
export function searchDeferredTools({ query = '', max_results: maxResults } = {}, deferredTools = {}, { loading = 'fallback', directToolNames = [] } = {}) {
  const available = isPlainObject(deferredTools) ? deferredTools : {}
  const names = Object.keys(available)
  const direct = new Set((Array.isArray(directToolNames) ? directToolNames : []).filter((name) => !names.includes(name)))
  let namedDirect = []
  const limit = Number.isInteger(maxResults) ? Math.min(MAX_SEARCH_RESULTS, Math.max(1, maxResults)) : DEFAULT_SEARCH_RESULTS
  const text = String(query || '').trim()
  let matches = []
  let missing = []
  if (text.toLowerCase().startsWith('select:')) {
    const requested = [...new Set(text.slice('select:'.length).split(',').map((name) => name.trim()).filter(Boolean))]
    matches = requested.filter((name) => names.includes(name)).slice(0, MAX_SEARCH_RESULTS)
    namedDirect = requested.filter((name) => direct.has(name))
    missing = requested.filter((name) => !names.includes(name) && !direct.has(name))
  } else {
    const raw = text.toLowerCase().split(/[\s,]+/).filter(Boolean)
    namedDirect = [...direct].filter((name) => raw.includes(name.toLowerCase()))
    // A query that names a direct tool is about that tool: its other words describe it and must not
    // load deferred tools by a shared word. Deferred tools it names in full still load with it.
    if (namedDirect.length) {
      matches = names.filter((name) => raw.includes(name.toLowerCase())).slice(0, limit)
    } else {
      const terms = [...new Set(raw.flatMap(words))]
      const rows = names.map((name, order) => ({ name, order, nameWords: words(name),
        title: words(FAMILY_BY_TOOL_NAME.get(name)?.title), description: new Set(words(available[name]?.description)) }))
      const common = new Set(terms.filter((term) => rows.length > 1 && rows.filter((row) => row.description.has(term)).length * 2 > rows.length))
      const scored = rows
        .map((row) => ({ ...row, score: terms.reduce((sum, term) => sum
          + (row.nameWords.includes(term) ? 3 : 0)
          + (row.title.includes(term) ? 2 : 0)
          + (!common.has(term) && row.description.has(term) ? 1 : 0), 0) }))
        // One description word out of several query words is chance, not a match.
        .filter((row) => row.score > 1 || (row.score === 1 && terms.length === 1))
      const top = Math.max(0, ...scored.map((row) => row.score))
      matches = scored
        .filter((row) => row.score * 2 >= top)
        .sort((a, b) => b.score - a.score || a.order - b.order)
        .slice(0, limit)
        .map((row) => row.name)
    }
  }
  const lines = []
  const directLine = namedDirect.length ? `${namedDirect.join(', ')} ${namedDirect.length === 1 ? 'is' : 'are'} offered directly; call ${namedDirect.length === 1 ? 'it' : 'them'} by name, without tool_search or call_tool.` : ''
  if (directLine && matches.length === 0) {
    lines.push(directLine)
  } else if (matches.length > 0 && loading === 'anthropic_native') {
    lines.push(`Loaded ${matches.length} deferred tool${matches.length === 1 ? '' : 's'}: ${matches.join(', ')}. Call them directly by name.`)
  } else if (matches.length > 0) {
    lines.push(`Loaded ${matches.length} deferred tool${matches.length === 1 ? '' : 's'}. Run one with call_tool {"name": "<tool>", "arguments": {...}}.`)
  } else {
    lines.push(`No deferred tool matched "${text}". Deferred tools: ${names.join(', ') || 'none'}.`)
  }
  if (directLine && matches.length > 0) lines.push(directLine)
  if (missing.length > 0) lines.push(`Not deferred tools this turn: ${missing.join(', ')}.`)
  for (const name of matches) lines.push('', formatToolDefinition(name, available[name]))
  return {
    result: lines.join('\n'),
    matchedToolNames: matches,
    // Native requests answer with tool_reference blocks; the text stays for history and other routes.
    ...(loading === 'anthropic_native' && matches.length > 0 ? { toolReferences: matches } : {}),
    isError: matches.length === 0 && namedDirect.length === 0,
  }
}

function refusal(result, canonicalToolName) {
  return { result, canonicalToolName, isError: true }
}

/**
 * Classifies a provider tool call against the deferred set.
 * Returns { tc } to run (unwrapped for call_tool), { search } for tool_search,
 * or { refusal } for calls that must not run.
 */
// Native loading sends the deferred definitions with defer_loading; the fallback sends none of them.
export function deferredToolLoadingInRequest(activeToolDefinitions = {}) {
  const definitions = Object.values(activeToolDefinitions || {})
  if (definitions.some(isDeferLoadingTool)) return 'anthropic_native'
  if (definitions.some((definition) => isOpenAIDeferLoadingTool(definition) || isOpenAIToolSearchTool(definition))) return 'openai_native'
  return 'fallback'
}

export async function resolveDeferredToolCall(tc = {}, { deferredTools = {}, directToolNames = [], loading = 'fallback' } = {}) {
  const available = isPlainObject(deferredTools) ? deferredTools : {}
  const deferredNames = Object.keys(available)
  if (deferredNames.length === 0) return { tc }
  const name = String(tc?.name || '').trim()
  // Native deferred tools are in the request (defer_loading), so the model calls them by name.
  // OpenAI's tool_search runs on the provider side and never reaches ADDOM's executor.
  if (loading === 'openai_native') return { tc }
  if (loading === 'anthropic_native') {
    if (tc?.invalid !== true && name === TOOL_SEARCH_TOOL_NAME) return { search: searchDeferredTools(tc?.input ?? tc?.args ?? {}, available, { loading, directToolNames }) }
    return { tc }
  }
  if (Object.prototype.hasOwnProperty.call(available, name)) {
    return { refusal: refusal(`Tool error: ${name} is a deferred tool. Load it with tool_search ("select:${name}"), then run it with call_tool. The call was not executed.`, name) }
  }
  if (tc?.invalid === true) return { tc }
  const input = tc?.input ?? tc?.args ?? {}
  if (name === TOOL_SEARCH_TOOL_NAME) return { search: searchDeferredTools(input, available, { directToolNames }) }
  if (name !== CALL_TOOL_TOOL_NAME) return { tc }

  const innerName = String(input?.name || '').trim()
  let innerArgs = input?.arguments ?? {}
  if (typeof innerArgs === 'string') {
    try { innerArgs = JSON.parse(innerArgs) } catch { /* rejected below */ }
  }
  if (innerName === CALL_TOOL_TOOL_NAME || innerName === TOOL_SEARCH_TOOL_NAME) {
    return { refusal: refusal(`Tool error: call_tool cannot run ${innerName}. Call ${innerName} directly. The call was not executed.`, CALL_TOOL_TOOL_NAME) }
  }
  if ((Array.isArray(directToolNames) ? directToolNames : []).includes(innerName)) {
    return { refusal: refusal(`Tool error: ${innerName} is offered directly; call it by name instead of through call_tool. The call was not executed.`, innerName) }
  }
  if (!Object.prototype.hasOwnProperty.call(available, innerName)) {
    return { refusal: refusal(`Tool error: ${innerName || '(no name)'} is not available for this turn. Deferred tools: ${deferredNames.join(', ')}. The call was not executed.`, innerName || CALL_TOOL_TOOL_NAME) }
  }
  const unwrapped = { ...tc, name: innerName, input: innerArgs, wireToolName: CALL_TOOL_TOOL_NAME }
  delete unwrapped.args
  if (!isPlainObject(innerArgs)) {
    return { tc: { ...unwrapped, invalid: true, rawInput: input?.arguments, error: { name: 'InvalidToolInputError', message: 'arguments must be a JSON object.' } } }
  }
  const validate = available[innerName]?.inputSchema?.validate
  const validation = typeof validate === 'function' ? await validate(innerArgs) : validateToolInput(innerName, innerArgs)
  if (validation?.success === false) {
    return { tc: { ...unwrapped, invalid: true, rawInput: innerArgs, error: { name: 'InvalidToolInputError', message: String(validation.error?.message || validation.error || 'invalid arguments') } } }
  }
  return { tc: { ...unwrapped, input: validation?.value ?? innerArgs } }
}

// Records tool_search results and call_tool refusals; neither runs a tool.
export function recordDeferredToolStep({
  tc = {}, outcome = {}, loop = null, recordToolStepOutcome = () => {}, errorDiagnostics = null,
  stepId = '', stepSequence = 0, stepStartedAt = 0, activeThreadId = '', activeTurnId = '', ...rest
} = {}) {
  const matched = Array.isArray(outcome.matchedToolNames) ? outcome.matchedToolNames : []
  if (loop && typeof loop === 'object' && matched.length > 0) {
    if (!(loop.discoveredDeferredToolNames instanceof Set)) loop.discoveredDeferredToolNames = new Set()
    for (const name of matched) loop.discoveredDeferredToolNames.add(name)
  }
  if (errorDiagnostics && typeof errorDiagnostics === 'object') {
    const key = tc?.name === TOOL_SEARCH_TOOL_NAME ? 'deferredToolSearchCount' : 'deferredToolRefusalCount'
    errorDiagnostics[key] = (Number(errorDiagnostics[key]) || 0) + 1
  }
  const finishedAt = Date.now()
  const toolInput = tc?.input ?? tc?.args ?? {}
  recordToolStepOutcome({
    ...rest, tc, toolInput, toolEventInput: toolInput, result: outcome.result, isError: outcome.isError === true,
    decision: 'approved', stepId, sequence: stepSequence, startedAt: stepStartedAt, finishedAt,
    durationMs: Math.max(0, finishedAt - stepStartedAt), threadId: activeThreadId, turnId: activeTurnId, errorDiagnostics,
    canonicalToolName: outcome.canonicalToolName || String(tc?.name || ''), toolExecutionPath: 'pre_execution',
    ...(Array.isArray(outcome.toolReferences) ? { toolReferences: outcome.toolReferences } : {}),
  })
}
