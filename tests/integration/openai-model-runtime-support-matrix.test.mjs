import test from 'node:test'
import assert from 'node:assert/strict'

import { resolveOpenAIModelRuntimeSupport } from '../../src/common/api-clients/openai-model-runtime-support.mjs'

const CASES = [
  ['gpt-6-astra', { shell: true, apply_patch: true, web_search: true, file_search: true, code_interpreter: true, image_generation: true, mcp: true }],
  ['gpt-6-sol', { shell: true, apply_patch: true, web_search: true, file_search: true, code_interpreter: true, image_generation: true, mcp: true }],
  ['gpt-6-luna', { shell: true, apply_patch: true, web_search: true, file_search: true, code_interpreter: true, image_generation: true, mcp: true }],
  ['gpt-5.6-sol', { shell: true, apply_patch: true, web_search: true, file_search: true, code_interpreter: true, image_generation: true, mcp: true }],
  ['gpt-5.6-terra', { shell: true, apply_patch: true, web_search: true, file_search: true, code_interpreter: true, image_generation: true, mcp: true }],
  ['gpt-6.3-astra', { shell: true, apply_patch: true, web_search: true, file_search: true, code_interpreter: true, image_generation: true, mcp: true }],
  ['gpt-5.5', { shell: true, apply_patch: true, web_search: true, file_search: true, code_interpreter: true, image_generation: true, mcp: true }],
  ['gpt-5.4', { shell: true, apply_patch: true, web_search: true, file_search: true, code_interpreter: true, image_generation: true, mcp: true }],
  ['gpt-5.2', { shell: false, apply_patch: false, web_search: false, file_search: false, code_interpreter: false, image_generation: false, mcp: false }],
]

test('openai reasoning effort options match the exact curated model family', () => {
  const expectations = new Map([
    ['gpt-6-astra', ['low', 'medium', 'high', 'xhigh', 'max']],
    ['gpt-6-sol', ['none', 'low', 'medium', 'high', 'xhigh', 'max']],
    ['gpt-6-luna', ['none', 'low', 'medium', 'high', 'xhigh', 'max']],
    ['gpt-5.6-sol', ['none', 'low', 'medium', 'high', 'xhigh', 'max']],
    ['gpt-5.6-terra', ['none', 'low', 'medium', 'high', 'xhigh', 'max']],
    ['gpt-6.3-astra', ['low', 'medium', 'high', 'xhigh', 'max']],
    ['gpt-5.5', ['none', 'low', 'medium', 'high', 'xhigh']],
    ['gpt-5.4', ['none', 'low', 'medium', 'high', 'xhigh']],
    ['gpt-5.2', []],
  ])

  for (const [modelId, expected] of expectations) {
    assert.deepEqual(
      resolveOpenAIModelRuntimeSupport(modelId).reasoningEffortOptions,
      expected,
      modelId,
    )
  }
})

test('openai runtime support derives hosted tools from the evidence-backed API contract', () => {
  for (const [modelId, expected] of CASES) {
    const support = resolveOpenAIModelRuntimeSupport(modelId)
    assert.equal(support.hostedToolSupport.shell, expected.shell, `${modelId}: shell`)
    assert.equal(support.hostedToolSupport.apply_patch, expected.apply_patch, `${modelId}: apply_patch`)
    assert.equal(support.hostedToolSupport.web_search, expected.web_search, `${modelId}: web_search`)
    assert.equal(support.hostedToolSupport.file_search, expected.file_search, `${modelId}: file_search`)
    assert.equal(support.hostedToolSupport.code_interpreter, expected.code_interpreter, `${modelId}: code_interpreter`)
    assert.equal(support.hostedToolSupport.image_generation, expected.image_generation, `${modelId}: image_generation`)
    assert.equal(support.hostedToolSupport.mcp, expected.mcp, `${modelId}: mcp`)
  }
})

