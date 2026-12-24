import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveRuntimeToolSurface } from '../../src/main/chat/runtime-tool-surface.mjs'
import { resolveProviderModelAdapter } from '../../src/common/api-clients/provider-model-adapters.mjs'
import { toAISDKTools } from '../../src/main/tools/tool-definitions.mjs'
import { listBuiltInCapabilityToolSummaries } from '../../src/main/tools/capability-catalog-builtins.mjs'

test('capability descriptions agree that ordinary Execute tools are available by default', () => {
  const summaries = listBuiltInCapabilityToolSummaries()
  for (const name of ['browser_action', 'git_diff', 'apply_artifact_revision', 'terminal_session_open', 'list_background_commands']) {
    assert.equal(summaries.find(row => row.name === name)?.defaultExposure, 'default_visible', name)
  }
})

test('Execute capabilities survive empty requests, follow-ups and translated requests without history heuristics', async () => {
  for (const [providerId, modelId] of [['openai', 'gpt-6-luna'], ['anthropic', 'claude-haiku-5-5'], ['ollama', 'qwen2.5-coder:latest']]) {
    let baseline
    for (const userMessage of ['', 'Where is it?', 'send it again', 'Verifique o resultado', 'Open a browser, move a file and inspect git']) {
      const { resolvedToolSurface: surface } = await resolveRuntimeToolSurface({
        providerId, modelId, mode: 'execute', userMessage,
        addomTools: toAISDKTools('ask', true, { includeTerminalSessionTools: true }),
        adapterProfile: resolveProviderModelAdapter(providerId, modelId),
        terminalSessionRuntimeHealth: { status: 'supported' },
      })
      for (const name of ['browser_action', 'fetch_page', 'git_diff', 'rename_file', 'delete_file', 'apply_artifact_revision', 'terminal_session_open', 'terminal_session_write', 'list_background_commands', 'stop_background_command']) {
        // Deferred tools stay callable through call_tool.
        assert.ok(surface.tools[name] || surface.deferredTools[name], `${providerId}: ${name} missing for ${JSON.stringify(userMessage)}`)
      }
      const names = [...Object.keys(surface.tools), ...Object.keys(surface.deferredTools)].sort()
      if (baseline) assert.deepEqual(names, baseline, providerId)
      baseline = names
    }
  }
})

