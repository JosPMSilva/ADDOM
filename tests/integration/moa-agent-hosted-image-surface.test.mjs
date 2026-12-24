import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const originalUserDataPath = process.env.ADDOM_USER_DATA_PATH
const userDataPath = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-agent-image-surface-'))
process.env.ADDOM_USER_DATA_PATH = userDataPath

const { __resetCreateStreamWithToolsForTests, __setCreateStreamWithToolsForTests } = await import('../../src/main/api-clients/ai-provider.mjs')
const { runSingleAgent, resolveAgentProviderRuntimeSettings } = await import('../../src/main/moa/agent-runtime.mjs')
const { resolveRuntimeToolSurface } = await import('../../src/main/chat/runtime-tool-surface.mjs')
const { setSettingsPatch } = await import('../../src/main/settings.mjs')

const openaiSettings = Object.freeze({
  hostedToolsEnabled: true,
  enabledHostedTools: Object.freeze(['image_generation', 'web_search']),
  imageGenerationQuality: 'low',
  transportMode: 'responses_auto',
})
const providerRuntimeSettings = Object.freeze({ openai: openaiSettings })

test.afterEach(__resetCreateStreamWithToolsForTests)
test.after(() => {
  if (originalUserDataPath === undefined) delete process.env.ADDOM_USER_DATA_PATH
  else process.env.ADDOM_USER_DATA_PATH = originalUserDataPath
  fs.rmSync(userDataPath, { recursive: true, force: true })
})

test('managed settings exclude image generation without changing root settings or other hosted tools', () => {
  const agentSettings = resolveAgentProviderRuntimeSettings('openai', providerRuntimeSettings)
  assert.deepEqual(agentSettings.enabledHostedTools, ['web_search'])
  assert.equal(agentSettings.hostedToolsEnabled, true)
  assert.equal(agentSettings.transportMode, 'responses_stream')
  assert.deepEqual(openaiSettings.enabledHostedTools, ['image_generation', 'web_search'])
})

test('the root chat still exposes enabled native image generation', async () => {
  const surface = await resolveRuntimeToolSurface({
    providerId: 'openai', modelId: 'gpt-6-luna', mode: 'execute',
    userMessage: 'Generate a blue cube.', providerRuntimeSettings: openaiSettings,
    includeOpenAILocalRuntimeTools: false,
  })
  assert.ok(surface.resolvedToolSurface.tools.image_generation)
})

for (const canWriteFiles of [false, true]) {
  test(`the production ${canWriteFiles ? 'writer' : 'reader'} agent never requests unsupported hosted image output`, async () => {
    await setSettingsPatch({ providerAuthSettings: { openai: { authMethod: 'api_key' } } })
    let observed = false
    __setCreateStreamWithToolsForTests(async (_provider, _key, history, options) => {
      observed = true
      assert.equal(options.tools.image_generation, undefined)
      assert.deepEqual(options.providerRuntimeSettings.enabledHostedTools, ['web_search'])
      assert.ok(options.tools.read_file)
      const systemPrompt = history.find(message => message.role === 'system').content
      assert.doesNotMatch(systemPrompt, /tool access to:.*image_generation/)
      return { text: 'Image generation must be performed by the main assistant.', toolCalls: [], usage: {} }
    })
    const result = await runSingleAgent(
      { task_id: 'image-task', instruction: 'Generate a blue cube.', expected_output_format: 'summary' },
      { id: 'image-role', name: 'Image Agent', providerId: 'openai', model: 'gpt-6-luna', canWriteFiles },
      'fixture', userDataPath, () => {}, undefined,
      { providerRuntimeSettings, policy: { maxAgentCalls: 2, agentWriteAccessEnabled: true, agentWriteMode: 'staged' } },
    )
    assert.equal(observed, true)
    assert.equal(result.status, 'completed', result.error)
    assert.equal(result.agentCanWriteFiles, canWriteFiles)
    assert.match(result.output, /main assistant/)
    assert.deepEqual(openaiSettings.enabledHostedTools, ['image_generation', 'web_search'])
  })
}

for (const delivery of ['callback', 'result']) {
  test(`an unexpected image from the provider ${delivery} fails explicitly instead of succeeding empty`, async () => {
    await setSettingsPatch({ providerAuthSettings: { openai: { authMethod: 'api_key' } } })
    const imageOutput = { toolName: 'image_generation', output: { result: 'image-bytes' } }
    __setCreateStreamWithToolsForTests(async (_provider, _key, _history, options) => {
      if (delivery === 'callback') options.onProviderToolOutput?.(imageOutput)
      return { text: '', toolCalls: [], usage: { inputTokens: 3, outputTokens: 2, totalTokens: 5 },
        providerToolOutputs: delivery === 'result' ? [imageOutput] : [] }
    })
    const result = await runSingleAgent(
      { task_id: 'unexpected-image', instruction: 'Generate an image.', expected_output_format: 'summary' },
      { id: 'image-role', name: 'Image Agent', providerId: 'openai', model: 'gpt-6-luna' },
      'fixture', userDataPath, () => {}, undefined,
      { providerRuntimeSettings, policy: { maxAgentCalls: 2 } },
    )
    assert.equal(result.status, 'failed')
    assert.match(result.error, /main assistant.*generate the image/i)
    assert.equal(result.usage.totalTokens, 5)
    assert.doesNotMatch(JSON.stringify(result), /image-bytes/)
  })
}
