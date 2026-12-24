import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { openai } from '@ai-sdk/openai'

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-mode-allowed-tools-'))
process.env.ADDOM_USER_DATA_PATH = scratch
const { closeDb } = await import('../../src/main/memory/db.mjs')
const { toAISDKTools } = await import('../../src/main/tools/tool-definitions.mjs')
const { resolveRuntimeToolSurface } = await import('../../src/main/chat/runtime-tool-surface.mjs')
const { resolveProviderModelAdapter } = await import('../../src/common/api-clients/provider-model-adapters.mjs')
const { resolveDelegationTurnPolicy } = await import('../../src/main/chat/delegation-turn-policy.mjs')
const { buildPreCallContinuityIdentity } = await import('../../src/main/chat/chat-stream-precall-round-context.mjs')
const { captureProviderRequest } = await import('../../src/main/api-clients/provider-request-capture.mjs')
const { resolveOpenAIModeAllowedTools } = await import('../../src/main/api-clients/openai-hosted-tools-runtime.mjs')
test.after(() => { closeDb(); fs.rmSync(scratch, { recursive: true, force: true }) })

const MODES = ['execute', 'plan', 'thinking']
const MODEL = 'gpt-5.6-sol'
const MESSAGES = [{ role: 'system', content: 'You are ADDOM.' }, { role: 'user', content: 'Inspect this codebase.' }]
const health = { status: 'supported' }

async function surfaceTools(mode, openaiSettings) {
  const delegation = resolveDelegationTurnPolicy({ mode })
  const surface = await resolveRuntimeToolSurface({ providerId: 'openai', modelId: MODEL, mode, userMessage: 'Inspect this codebase.',
    addomTools: toAISDKTools('ask', delegation.exposeTools, { includeTerminalSessionTools: true, terminalSessionRuntimeHealth: health }),
    terminalSessionRuntimeHealth: health, providerRuntimeSettings: { openai: openaiSettings }, vectorStoreIds: [],
    adapterProfile: resolveProviderModelAdapter('openai', MODEL, { authMethod: 'api_key' }) })
  assert.equal(surface.resolvedToolSurface.toolSurfaceKind,
    openaiSettings.enabledHostedTools.length > 1 ? 'openai_hosted' : 'addom_native')
  return surface.resolvedToolSurface.tools
}

async function capture(tools, mode, openaiSettings = {}) {
  const captured = await captureProviderRequest({ providerId: 'openai', apiKey: 'synthetic', model: MODEL, messages: MESSAGES, tools,
    providerRuntimeSettings: { openai: openaiSettings }, requestContext: { mode, toolNames: Object.keys(tools) } })
  assert.ok(captured?.body, `${mode}: a captured body`)
  return captured.body
}

const toolsetHash = tools => buildPreCallContinuityIdentity({ history: MESSAGES, activeToolDefinitions: tools, providerId: 'openai', model: MODEL })
  .toolsetHash
const choiceTypes = body => (body.tool_choice?.tools || []).map(entry => entry.name || entry.server_label || entry.type)

// shell runs in OpenAI's container and image_generation on OpenAI: ADDOM never sees those calls.
const HOSTED_WRITES = { hostedToolsEnabled: true, enabledHostedTools: ['web_search', 'shell', 'image_generation'] }

for (const [transport, transportSettings] of [['stream', { transportMode: 'responses_stream' }], ['websocket', { transportMode: 'responses_websocket_experimental' }]]) {
  // Without allowed_tools the stream sends the SDK's tool_choice "auto"; the WebSocket body has none.
  const plainChoice = body => body.tool_choice === (transport === 'stream' ? 'auto' : undefined)

  test(`${transport}: plan and thinking keep the tools list and leave hosted shell and image generation out of allowed_tools`, async () => {
    const settings = { ...HOSTED_WRITES, ...transportSettings }
    const bodies = {}
    const hashes = {}
    for (const mode of MODES) {
      const tools = await surfaceTools(mode, settings)
      bodies[mode] = await capture(tools, mode, settings)
      hashes[mode] = toolsetHash(tools)
    }
    assert.ok(plainChoice(bodies.execute))
    for (const mode of ['plan', 'thinking']) {
      assert.deepEqual(bodies[mode].tools, bodies.execute.tools, mode)
      assert.equal(hashes[mode], hashes.execute, mode)
      assert.equal(bodies[mode].tool_choice?.type, 'allowed_tools', mode)
      assert.equal(bodies[mode].tool_choice.mode, 'auto', mode)
      const allowed = choiceTypes(bodies[mode])
      for (const denied of ['shell', 'image_generation']) assert.equal(allowed.includes(denied), false, `${mode}: ${denied}`)
      // ADDOM-run tools stay allowed, writes included, so the per-call refusal can name the next step.
      for (const kept of ['read_file', 'write_file', 'plan_direction_update', 'web_search']) assert.ok(allowed.includes(kept), `${mode}: ${kept}`)
    }
  })

  test(`${transport}: with no hosted tool the mode denies, the request is byte-identical across modes`, async () => {
    const settings = { hostedToolsEnabled: true, enabledHostedTools: ['web_search'], ...transportSettings }
    const bodies = []
    for (const mode of MODES) bodies.push(await capture(await surfaceTools(mode, settings), mode, settings))
    assert.ok(plainChoice(bodies[0]))
    assert.deepEqual(bodies[1], bodies[0])
    assert.deepEqual(bodies[2], bodies[0])
  })

  test(`${transport}: a hosted MCP server and code_interpreter cannot be called in plan or thinking`, async () => {
    const tools = {
      read_file: toAISDKTools('ask', false).read_file,
      code_interpreter: openai.tools.codeInterpreter({}),
      mcp_tracker: openai.tools.mcp({ serverLabel: 'tracker', serverUrl: 'https://mcp.example.test/sse', requireApproval: 'never', allowedTools: [] }),
    }
    const execute = await capture(tools, 'execute', transportSettings)
    assert.ok(plainChoice(execute))
    for (const mode of ['plan', 'thinking']) {
      const body = await capture(tools, mode, transportSettings)
      assert.deepEqual(body.tools, execute.tools, mode)
      assert.deepEqual(body.tool_choice, { type: 'allowed_tools', mode: 'auto', tools: [{ type: 'function', name: 'read_file' }] }, mode)
    }
  })
}

test('when nothing else can be listed, the denied hosted tools leave that request instead', () => {
  const tools = { code_interpreter: openai.tools.codeInterpreter({}), tool_search: openai.tools.toolSearch({}) }
  const plan = resolveOpenAIModeAllowedTools(tools, 'plan')
  assert.equal(plan.allowedTools, null)
  assert.deepEqual(Object.keys(plan.tools), ['tool_search'])
  assert.deepEqual(plan.denied, ['code_interpreter'])
  assert.equal(resolveOpenAIModeAllowedTools(tools, 'execute'), null)
})
