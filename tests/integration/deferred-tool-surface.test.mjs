import test from 'node:test'
import assert from 'node:assert/strict'
import { createAnthropic } from '@ai-sdk/anthropic'
import { generateText } from 'ai'

import {
  applyDeferredToolSurface,
  resolveDeferredToolCall,
  resolveDeferredToolLoading,
  searchDeferredTools,
} from '../../src/main/chat/deferred-tool-surface.mjs'
import { runToolCallBatchForRound } from '../../src/main/chat/chat-stream-rounds.mjs'
import { recordToolStepOutcome } from '../../src/main/chat/chat-turn-events.mjs'
import { buildToolResultMessage } from '../../src/main/api-clients/ai-provider.mjs'
import { buildExecutionBriefPrompt } from '../../src/main/chat/execution-brief-prompt.mjs'
import { resolveRuntimeToolSurface } from '../../src/main/chat/runtime-tool-surface.mjs'
import { toAISDKTools } from '../../src/main/tools/tool-definitions.mjs'
import { buildAgentTools } from '../../src/main/moa/agent-runtime-helpers.mjs'
import { readCapabilityCatalogVirtualFile } from '../../src/main/tools/capability-catalog-virtual-fs.mjs'
import anthropicProviderAdapter from '../../src/main/api-clients/ai-provider-anthropic.mjs'
import { contextVisibleTools, expandAnthropicToolReferences, isDeferLoadingTool } from '../../src/main/api-clients/anthropic-tool-references.mjs'
import { countContextEnvelope } from '../../src/main/chat/continuity/context-assembly.mjs'

const SUPPORTED_TERMINALS = { status: 'supported', platform: 'linux', availableShells: [{ id: 'default', shellKind: 'bash' }, { id: 'bash', shellKind: 'bash' }] }

function allTools() {
  return toAISDKTools('ask', true, { includeTerminalSessionTools: true, terminalSessionRuntimeHealth: SUPPORTED_TERMINALS })
}

function deferredSurface({ loading = 'fallback' } = {}) {
  return applyDeferredToolSurface({ tools: allTools(), toolSurfaceKind: 'addom_native', toolSurfaceComponents: ['addom_native'] }, { loading })
}

test('chat routes defer the terminal, git, files, background, recovery, agent and skill families behind two stable loaders', async () => {
  const { resolvedToolSurface } = await resolveRuntimeToolSurface({
    providerId: 'anthropic', modelId: 'claude-opus-4-1', mode: 'execute', userMessage: 'hi',
    addomTools: allTools(), terminalSessionRuntimeHealth: SUPPORTED_TERMINALS,
  })
  // Opus 4.1 has no native tool search, so it takes the portable loaders.
  assert.equal(resolvedToolSurface.deferredToolLoading, 'fallback')
  const visible = Object.keys(resolvedToolSurface.tools)
  const deferred = Object.keys(resolvedToolSurface.deferredTools)
  assert.deepEqual(visible.slice(-2), ['tool_search', 'call_tool'])
  for (const name of ['terminal_session_open', 'terminal_session_write', 'git_status', 'rename_file', 'create_directory',
    'list_background_commands', 'rollback_file', 'agent_catalog']) {
    assert.equal(deferred.includes(name), true, name)
    assert.equal(visible.includes(name), false, name)
  }
  // git_commit is offered directly, so staging and committing take one card instead of git add through run_command.
  for (const name of ['read_file', 'write_file', 'edit_file', 'run_command', 'browser_action', 'delegate_tasks', 'git_commit']) assert.equal(visible.includes(name), true, name)
  assert.equal(resolvedToolSurface.excludedToolsWithReasons.some((row) => row.toolName === 'terminal_session_open' && row.reason === 'deferred_until_tool_search'), true)
  assert.equal(resolvedToolSurface.toolIdentityMap.terminal_session_open?.toolName || 'terminal_session_open', 'terminal_session_open')
})

// A helper agent's loop runs no tool_search or call_tool, so its short fixed list stays whole.
test('helper agent surfaces keep their git tools direct', async () => {
  const helper = (deferTools) => resolveRuntimeToolSurface({ providerId: 'ollama', modelId: 'qwen2.5-coder:latest', mode: 'execute',
    userMessage: 'Inspect the repository.', addomTools: buildAgentTools(true), ...(deferTools === false ? { deferTools } : {}) })
  const { resolvedToolSurface } = await helper(false)
  assert.equal(resolvedToolSurface.deferredToolLoading, 'off')
  for (const name of ['git_status', 'git_diff', 'git_log']) assert.equal(Boolean(resolvedToolSurface.tools[name]), true, name)
  assert.equal(Boolean(resolvedToolSurface.tools.tool_search), false)
  // The same list on a chat surface would be deferred, which is why the guard exists.
  assert.equal((await helper()).resolvedToolSurface.deferredToolLoading, 'fallback')
})

test('deferral is off for provider-owned runtimes and when it would not shrink the request', () => {
  assert.equal(resolveDeferredToolLoading({ toolSurfaceKind: 'openai_codex_app_server', toolSurfaceComponents: ['provider_owned_runtime'] }), 'off')
  assert.equal(resolveDeferredToolLoading({ toolSurfaceKind: 'none' }), 'off')
  const tools = allTools()
  const owned = applyDeferredToolSurface({ tools, toolSurfaceKind: 'openai_codex_app_server', toolSurfaceComponents: ['provider_owned_runtime'] })
  assert.equal(owned.tools, tools)
  assert.deepEqual(owned.deferredTools, {})
  const small = applyDeferredToolSurface({ tools: { read_file: tools.read_file, agent_catalog: tools.agent_catalog }, toolSurfaceKind: 'addom_native' })
  assert.deepEqual(Object.keys(small.tools), ['read_file', 'agent_catalog'])
  assert.equal(small.deferredToolLoading, 'off')
})

test('tool_search loads definitions by exact name or by keywords', () => {
  const { deferredTools } = deferredSurface()
  const selected = searchDeferredTools({ query: 'select:terminal_session_open, nope' }, deferredTools)
  assert.deepEqual(selected.matchedToolNames, ['terminal_session_open'])
  assert.match(selected.result, /^Loaded 1 deferred tool\./)
  assert.match(selected.result, /## terminal_session_open\n/)
  assert.match(selected.result, /Parameters \(JSON Schema\): \{"type":"object"/)
  assert.match(selected.result, /Not deferred tools this turn: nope\./)

  const keywords = searchDeferredTools({ query: 'background stop', max_results: 2 }, deferredTools)
  assert.equal(keywords.matchedToolNames[0], 'stop_background_command')
  assert.equal(keywords.matchedToolNames.length, 2)

  const none = searchDeferredTools({ query: 'select:read_file' }, deferredTools)
  assert.equal(none.isError, true)
  assert.match(none.result, /No deferred tool matched/)
})

test('tool_search ignores words most tools share and answers a query for a direct tool plainly', () => {
  const { deferredTools, tools } = deferredSurface()
  const directToolNames = [...Object.keys(tools), 'image_generation']
  // A live query: the direct tool's name among generic words loaded six unrelated tools.
  const asked = searchDeferredTools({ query: 'image generation tool create image prompt invoke image_generation' }, deferredTools, { directToolNames })
  assert.deepEqual(asked.matchedToolNames, [])
  assert.equal(asked.isError, false)
  assert.match(asked.result, /^image_generation is offered directly; call it by name, without tool_search or call_tool\./)
  const selected = searchDeferredTools({ query: 'select:image_generation,terminal_session_open' }, deferredTools, { directToolNames })
  assert.deepEqual(selected.matchedToolNames, ['terminal_session_open'])
  assert.match(selected.result, /image_generation is offered directly/)
  assert.doesNotMatch(selected.result, /Not deferred tools this turn/)
  // Words describing the named direct tool load nothing; a deferred tool named in full still loads.
  const both = searchDeferredTools({ query: 'create an image with image_generation, then git_status' }, deferredTools, { directToolNames })
  assert.deepEqual(both.matchedToolNames, ['git_status'])
  assert.match(both.result, /image_generation is offered directly/)
  // A name hit is not diluted by tools that only share a description word.
  const terminal = searchDeferredTools({ query: 'terminal session open tool' }, deferredTools, { directToolNames })
  assert.equal(terminal.matchedToolNames[0], 'terminal_session_open')
  assert.equal(terminal.matchedToolNames.every((name) => name.startsWith('terminal_')), true, terminal.matchedToolNames.join(', '))
})

test('call_tool unwraps to the real tool with validated input and refuses what must not run', async () => {
  const { deferredTools, tools } = deferredSurface()
  const options = { deferredTools, directToolNames: Object.keys(tools) }

  const run = await resolveDeferredToolCall({ id: 'c1', name: 'call_tool', input: { name: 'list_background_commands', arguments: {} } }, options)
  assert.equal(run.tc.name, 'list_background_commands')
  assert.equal(run.tc.wireToolName, 'call_tool')
  assert.equal(run.tc.id, 'c1')
  assert.deepEqual(run.tc.input, {})

  const stringArgs = await resolveDeferredToolCall({ id: 'c2', name: 'call_tool', input: { name: 'stop_background_command', arguments: '{"job_id":"job_1"}' } }, options)
  assert.equal(stringArgs.tc.invalid, undefined)
  assert.equal(stringArgs.tc.input.job_id, 'job_1')

  const invalid = await resolveDeferredToolCall({ id: 'c3', name: 'call_tool', input: { name: 'terminal_session_write', arguments: {} } }, options)
  assert.equal(invalid.tc.invalid, true)
  assert.equal(invalid.tc.name, 'terminal_session_write')
  assert.match(invalid.tc.error.message, /sessionId is required/)

  const refusals = [
    [{ name: 'call_tool', input: { name: 'format_disk', arguments: {} } }, /format_disk is not available for this turn\. Deferred tools: /],
    [{ name: 'call_tool', input: { name: 'read_file', arguments: { path: 'a' } } }, /read_file is offered directly/],
    [{ name: 'call_tool', input: { name: 'call_tool', arguments: {} } }, /call_tool cannot run call_tool/],
    [{ name: 'terminal_session_open', input: {}, invalid: true }, /terminal_session_open is a deferred tool\. Load it with tool_search/],
  ]
  for (const [tc, pattern] of refusals) {
    const outcome = await resolveDeferredToolCall(tc, options)
    assert.equal(outcome.tc, undefined)
    assert.equal(outcome.refusal.isError, true)
    assert.match(outcome.refusal.result, pattern)
  }

  // Without a deferred set, calls pass through untouched.
  const passthrough = { name: 'terminal_session_open', input: {} }
  assert.equal((await resolveDeferredToolCall(passthrough, { deferredTools: {} })).tc, passthrough)
})

function batchHelpers({ approvals, executions }) {
  return {
    toToolEventInput: (_toolName, input) => input,
    shouldBlockEditFileWithoutInspection: () => ({ blocked: false, message: '' }),
    recordToolStepOutcome,
    buildToolResultMessage,
    trimText: (value) => String(value ?? ''),
    extractRunCommandMeta: () => ({}),
    runDelegationToolCall: async () => ({ handled: false }),
    resolveToolApprovalForStep: async ({ tc, toolInput }) => {
      approvals.push({ name: tc.name, input: toolInput })
      return { decision: 'approved', denyReason: '' }
    },
    bumpRuntimeCount: () => {},
    takeShellWriteSnapshot: async () => null,
    detectShellWriteArtifactChanges: async () => [],
    executeOpenAILocalRuntimeTool: async () => null,
    isOpenAILocalRuntimeToolName: () => false,
    executeTool: async (_projectFolder, name, input) => {
      executions.push({ name, input })
      return { result: `ran ${name}` }
    },
    resolveToolWriteArtifactMeta: async () => null,
    getBaseRevisionId: () => '',
    buildMissingDependencyInstallHint: () => '',
    isAbortError: () => false,
    extractPrefixedMetaFromResultText: () => '',
    recordInspectedPathForTurn: () => {},
  }
}

async function runBatch(toolCalls, { history = [], loop = { cancelled: false, abortController: new AbortController() }, loading = 'fallback', mode = 'execute' } = {}) {
  const { tools, deferredTools } = deferredSurface({ loading })
  const approvals = []
  const executions = []
  const turnToolResults = []
  const errorDiagnostics = {}
  await runToolCallBatchForRound({
    toolCalls, loop, mode, settings: {}, projectFolder: process.cwd(), providerId: 'anthropic', model: 'claude-haiku-5-5',
    activeThreadId: 'thread_deferred', activeTurnId: 'turn_deferred', history, turnToolResults, errorDiagnostics,
    activeToolDefinitions: tools, deferredToolDefinitions: deferredTools, tools,
    send: () => {}, persistTimelineEvent: () => {}, sendTurnState: () => {}, emitTurnRuntimeDiagnostics: () => {},
    requestFanoutConfirmation: async () => null,
    helpers: batchHelpers({ approvals, executions }),
  })
  return { approvals, executions, turnToolResults, history, errorDiagnostics, loop }
}

function toolResultParts(history) {
  return history.filter((message) => message.role === 'tool').flatMap((message) => message.content)
}

test('an unwrapped call_tool runs approval and execution on the real tool and answers under call_tool', async () => {
  const { approvals, executions, history, turnToolResults } = await runBatch([
    { id: 'call_1', name: 'call_tool', input: { name: 'stop_background_command', arguments: { job_id: 'job_7' } } },
  ])
  assert.deepEqual(approvals.map((row) => row.name), ['stop_background_command'])
  assert.equal(approvals[0].input.job_id, 'job_7')
  assert.deepEqual(executions.map((row) => row.name), ['stop_background_command'])
  const [part] = toolResultParts(history)
  assert.equal(part.toolCallId, 'call_1')
  assert.equal(part.toolName, 'call_tool')
  assert.match(part.output.value, /ran stop_background_command/)
  assert.equal(turnToolResults[0].canonicalToolName || turnToolResults[0].toolName, 'stop_background_command')
})

test('Plan mode refuses a write reached through call_tool, as it refuses the direct call', async () => {
  const { approvals, executions, history } = await runBatch([
    { id: 'p1', name: 'call_tool', input: { name: 'delete_file', arguments: { path: 'notes.txt' } } },
    { id: 'p2', name: 'call_tool', input: { name: 'rename_file', arguments: { old_path: 'notes.txt', new_path: 'old.txt' } } },
  ], { mode: 'plan' })
  assert.equal(approvals.length, 0)
  assert.equal(executions.length, 0)
  const parts = toolResultParts(history)
  assert.deepEqual(parts.map((part) => part.toolCallId), ['p1', 'p2'])
  for (const part of parts) assert.match(part.output.value, /plan/i)
})

test('tool_search, refusals and schema failures never reach approval or execution', async () => {
  const { approvals, executions, history, errorDiagnostics, loop } = await runBatch([
    { id: 's1', name: 'tool_search', input: { query: 'select:terminal_session_open' } },
    { id: 'r1', name: 'call_tool', input: { name: 'format_disk', arguments: {} } },
    { id: 'r2', name: 'terminal_session_open', input: {}, invalid: true, error: { name: 'NoSuchToolError', message: 'unknown tool' } },
    { id: 'v1', name: 'call_tool', input: { name: 'terminal_session_write', arguments: { data: 'ls' } } },
  ])
  assert.equal(approvals.length, 0)
  assert.equal(executions.length, 0)
  const parts = toolResultParts(history)
  assert.deepEqual(parts.map((part) => [part.toolCallId, part.toolName]), [
    ['s1', 'tool_search'], ['r1', 'call_tool'], ['r2', 'terminal_session_open'], ['v1', 'call_tool'],
  ])
  assert.equal(parts[0].output.type, 'text')
  assert.match(parts[0].output.value, /## terminal_session_open/)
  assert.match(parts[1].output.value, /format_disk is not available/)
  assert.match(parts[2].output.value, /is a deferred tool/)
  assert.match(parts[3].output.value, /terminal_session_write were rejected by the input schema/)
  assert.deepEqual([...loop.discoveredDeferredToolNames], ['terminal_session_open'])
  assert.equal(errorDiagnostics.deferredToolSearchCount, 1)
  assert.equal(errorDiagnostics.deferredToolRefusalCount, 2)
})

test('after compaction drops earlier tool_search results, deferred tools stay listed and callable', async () => {
  // The listing is part of the stable brief and call_tool resolves against the live set, not the history.
  const { tools, deferredTools } = deferredSurface()
  const brief = buildExecutionBriefPrompt({ mode: 'execute', permissionMode: 'ask', modelSupportsTools: true,
    activeTools: tools, deferredTools, toolSurfaceKind: 'addom_native', asParts: true })
  assert.match(brief.stable, /Deferred tools: load definitions with tool_search, then run them with call_tool\./)
  assert.match(brief.stable, /- Terminal sessions: terminal_session_list, terminal_session_open, /)
  assert.match(brief.stable, /- Recovery: rollback_file, git_checkout_file, read_artifact_revision, apply_artifact_revision/)
  // Skills and terminal rules still apply to deferred families.
  assert.match(brief.stable, /terminal-sessions \(addom:\/\/skills\/terminal-sessions\/SKILL\.md\)/)

  const compactedHistory = [{ role: 'user', content: 'Summary of earlier work: a dev server runs in job_3.' }]
  const { executions, history } = await runBatch([
    { id: 'after_1', name: 'call_tool', input: { name: 'stop_background_command', arguments: { job_id: 'job_3' } } },
  ], { history: compactedHistory })
  assert.deepEqual(executions.map((row) => row.input.job_id), ['job_3'])
  assert.equal(toolResultParts(history)[0].toolName, 'call_tool')
})

test('capability pages tell the model how to load deferred tools', async () => {
  // Catalog pages escape Markdown underscores.
  const read = async (page) => (await readCapabilityCatalogVirtualFile({ path: `addom://capabilities/${page}.md` })).replace(/\\_/g, '_')
  const terminal = await read('terminal-sessions')
  assert.match(terminal, /When tool_search is offered, these tools are deferred: load with tool_search \("select:<name>"\); its result says how to run them\./)
  // A page with direct tools names only its deferred ones.
  const git = await read('git')
  assert.match(git, /When tool_search is offered, git_status, git_diff, git_log, git_checkout_file are deferred/)
  const files = await read('files')
  assert.match(files, /When tool_search is offered, read_artifact_revision, delete_file, rename_file, create_directory, rollback_file, apply_artifact_revision are deferred/)
  const browser = await read('browser')
  assert.doesNotMatch(browser, /deferred/)
})

test('Anthropic models with tool search send deferred tools with defer_loading and only the tool_search loader', async () => {
  const native = (await resolveRuntimeToolSurface({
    providerId: 'anthropic', modelId: 'claude-haiku-5-5', mode: 'execute', userMessage: 'hi', addomTools: allTools(), terminalSessionRuntimeHealth: SUPPORTED_TERMINALS,
  })).resolvedToolSurface
  assert.equal(native.deferredToolLoading, 'anthropic_native')
  assert.equal(Object.hasOwn(native.tools, 'tool_search'), true)
  assert.equal(Object.hasOwn(native.tools, 'call_tool'), false)
  for (const name of Object.keys(native.deferredTools)) {
    assert.equal(isDeferLoadingTool(native.tools[name]), true, name)
    assert.equal(isDeferLoadingTool(native.deferredTools[name]), false, name)
  }
  assert.equal(isDeferLoadingTool(native.tools.read_file), false)
  assert.match(native.tools.tool_search.description, /called directly by its name/)

  assert.equal(resolveDeferredToolLoading(native, { providerId: 'anthropic', modelId: 'claude-sonnet-4-5-20250929' }), 'anthropic_native')
  assert.equal(resolveDeferredToolLoading(native, { providerId: 'anthropic', modelId: 'claude-opus-4-1' }), 'fallback')
  assert.equal(resolveDeferredToolLoading(native, { providerId: 'anthropic', modelId: 'claude-next-unknown' }), 'fallback')
  assert.equal(resolveDeferredToolLoading(native, { providerId: 'openrouter', modelId: 'anthropic/claude-haiku-5-5' }), 'fallback')
  assert.equal(resolveDeferredToolLoading({ toolSurfaceKind: 'openai_codex_app_server', toolSurfaceComponents: ['provider_owned_runtime'] },
    { providerId: 'anthropic', modelId: 'claude-haiku-5-5' }), 'off')
})

test('native tool_search answers with tool references and deferred tools are called by name', async () => {
  const { deferredTools, tools } = deferredSurface({ loading: 'anthropic_native' })
  const search = searchDeferredTools({ query: 'select:terminal_session_open,stop_background_command' }, deferredTools, { loading: 'anthropic_native' })
  assert.deepEqual(search.toolReferences, ['terminal_session_open', 'stop_background_command'])
  assert.match(search.result, /^Loaded 2 deferred tools: terminal_session_open, stop_background_command\. Call them directly by name\./)
  assert.match(search.result, /## terminal_session_open\n/)
  assert.equal(searchDeferredTools({ query: 'select:read_file' }, deferredTools, { loading: 'anthropic_native' }).toolReferences, undefined)

  const options = { deferredTools, directToolNames: Object.keys(tools), loading: 'anthropic_native' }
  const direct = { id: 'd1', name: 'stop_background_command', input: { job_id: 'job_1' } }
  assert.equal((await resolveDeferredToolCall(direct, options)).tc, direct)

  const { approvals, executions, history } = await runBatch([
    { id: 's1', name: 'tool_search', input: { query: 'select:stop_background_command' } },
    { id: 'd1', name: 'stop_background_command', input: { job_id: 'job_1' } },
  ], { loading: 'anthropic_native' })
  assert.deepEqual(approvals.map((row) => row.name), ['stop_background_command'])
  assert.deepEqual(executions.map((row) => row.name), ['stop_background_command'])
  const [searchPart, callPart] = toolResultParts(history)
  // History keeps the portable text; only the reference list is extra.
  assert.equal(searchPart.output.type, 'text')
  assert.deepEqual(searchPart.toolReferences, ['stop_background_command'])
  assert.equal(callPart.toolName, 'stop_background_command')
  assert.equal(Object.hasOwn(callPart, 'toolReferences'), false)
})

function toolSearchHistory(names) {
  return [
    { role: 'user', content: 'stop the server' },
    { role: 'assistant', content: [{ type: 'tool-call', toolCallId: 's1', toolName: 'tool_search', input: { query: `select:${names.join(',')}` } }] },
    buildToolResultMessage('s1', 'tool_search', `Loaded ${names.length} deferred tools.`, false, { toolReferences: names }),
  ]
}

test('only a request that sends the referenced tools deferred turns the result into tool references', () => {
  const native = deferredSurface({ loading: 'anthropic_native' }).tools
  const history = toolSearchHistory(['stop_background_command'])
  const [, , expanded] = expandAnthropicToolReferences(history, native)
  assert.deepEqual(expanded.content[0].output, { type: 'content', value: [
    { type: 'custom', providerOptions: { anthropic: { type: 'tool-reference', toolName: 'stop_background_command' } } },
  ] })
  // Fallback tools, other providers, or a reference the request no longer sends deferred: the text stays.
  assert.equal(expandAnthropicToolReferences(history, deferredSurface().tools), history)
  const missing = toolSearchHistory(['stop_background_command', 'retired_tool'])
  assert.equal(expandAnthropicToolReferences(missing, native)[2].content[0].output.type, 'text')
  const normalized = anthropicProviderAdapter.normalizeMessages({ messages: history, modelId: 'claude-haiku-5-5', tools: native })
  assert.equal(normalized.at(-1).content[0].output.type, 'content')
  assert.equal(anthropicProviderAdapter.normalizeMessages({ messages: history, modelId: 'claude-haiku-5-5' }).at(-1).content[0].output.type, 'text')
})

test('the Anthropic request carries defer_loading on deferred tools and tool_reference blocks in results', async () => {
  let body = null
  const model = createAnthropic({
    apiKey: 'test-key',
    fetch: async (_url, init) => {
      body = JSON.parse(init.body)
      return new Response(JSON.stringify({ id: 'msg_defer', type: 'message', role: 'assistant', model: 'claude-haiku-5-5',
        content: [{ type: 'text', text: 'ok' }], stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } }),
      { status: 200, headers: { 'content-type': 'application/json' } })
    },
  })('claude-haiku-5-5')
  const { tools } = deferredSurface({ loading: 'anthropic_native' })
  const messages = anthropicProviderAdapter.normalizeMessages({ messages: toolSearchHistory(['stop_background_command']), modelId: 'claude-haiku-5-5', tools })
  await generateText({ model, messages, tools, maxOutputTokens: 16 })

  const sent = Object.fromEntries(body.tools.map((tool) => [tool.name, tool]))
  assert.equal(sent.stop_background_command.defer_loading, true)
  assert.equal(sent.tool_search.defer_loading, undefined)
  assert.equal(sent.read_file.defer_loading, undefined)
  assert.equal(body.tools.some((tool) => tool.cache_control && tool.defer_loading), false)
  const result = body.messages.flatMap((message) => message.content).find((block) => block.type === 'tool_result')
  assert.deepEqual(result.content, [{ type: 'tool_reference', tool_name: 'stop_background_command' }])
})

test('context estimates count deferred tools only after a tool_search result loads them', () => {
  const { tools } = deferredSurface({ loading: 'anthropic_native' })
  const eager = Object.fromEntries(Object.entries(tools).filter(([, definition]) => !isDeferLoadingTool(definition)))
  const loadedOne = { ...eager, stop_background_command: tools.stop_background_command }
  const plain = [{ role: 'user', content: 'hi' }]
  assert.deepEqual(Object.keys(contextVisibleTools(tools, plain)), Object.keys(eager))
  assert.equal(countContextEnvelope(plain, tools), countContextEnvelope(plain, eager))
  const loaded = toolSearchHistory(['stop_background_command'])
  assert.deepEqual(Object.keys(contextVisibleTools(tools, loaded)), Object.keys(loadedOne))
  assert.equal(countContextEnvelope(loaded, tools), countContextEnvelope(loaded, loadedOne))
})

test('the native brief says to call loaded tools by name', () => {
  const { tools, deferredTools } = deferredSurface({ loading: 'anthropic_native' })
  const eager = Object.fromEntries(Object.entries(tools).filter(([, definition]) => !isDeferLoadingTool(definition)))
  const brief = buildExecutionBriefPrompt({ mode: 'execute', permissionMode: 'ask', modelSupportsTools: true,
    activeTools: eager, deferredTools, deferredToolLoading: 'anthropic_native', toolSurfaceKind: 'addom_native', asParts: true })
  assert.match(brief.stable, /Deferred tools: load definitions with tool_search, then call them directly by name\./)
  assert.doesNotMatch(brief.stable, /call_tool/)
  assert.match(brief.stable, /- Terminal sessions: terminal_session_list, terminal_session_open, /)
})
