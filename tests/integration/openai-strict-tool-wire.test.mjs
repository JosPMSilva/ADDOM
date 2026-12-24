import assert from 'node:assert/strict'
import test from 'node:test'
import { generateText } from 'ai'
import { createOpenAI } from '@ai-sdk/openai'

import { resolveRuntimeToolSurface } from '../../src/main/chat/runtime-tool-surface.mjs'
import { normalizeOpenAIToolSchemas } from '../../src/main/api-clients/openai-tool-schema-normalization.mjs'
import { toAISDKTools } from '../../src/main/tools/tool-definitions.mjs'

// The request body the installed SDK would send; transport stops locally.
async function captureToolWire(tools, modelId = 'gpt-5.3-codex') {
  let body
  const model = createOpenAI({ apiKey: 'local-capture-only', fetch: async (_url, init) => {
    body = JSON.parse(init.body)
    throw new Error('Local capture complete')
  } })(modelId)
  await assert.rejects(generateText({ model, messages: [{ role: 'user', content: 'Hello' }], tools, maxRetries: 0 }), /Local capture complete/)
  return body.tools
}

// The documented strict contract: every object closed and every property required.
function strictViolations(schema, at = '$') {
  if (!schema || typeof schema !== 'object' || Array.isArray(schema)) return []
  const found = []
  const types = Array.isArray(schema.type) ? schema.type : [schema.type]
  if (types.includes('object') || schema.properties) {
    if (schema.additionalProperties !== false) found.push(`${at}: additionalProperties is not false`)
    const required = new Set(schema.required || [])
    for (const key of Object.keys(schema.properties || {})) {
      if (!required.has(key)) found.push(`${at}.${key}: not required`)
    }
  }
  for (const [key, value] of Object.entries(schema.properties || {})) found.push(...strictViolations(value, `${at}.${key}`))
  for (const value of [schema.items, ...(schema.anyOf || []), ...(schema.oneOf || []), ...(schema.allOf || [])]) {
    found.push(...strictViolations(value, at))
  }
  for (const [key, value] of Object.entries(schema.$defs || {})) found.push(...strictViolations(value, `${at}.$defs.${key}`))
  return found
}

// GPT-5.3 Codex has no native tool search, so it keeps the ADDOM fallback surface.
test('every strict tool on the OpenAI fallback surface meets the strict schema contract', async () => {
  const surface = (await resolveRuntimeToolSurface({ providerId: 'openai', modelId: 'gpt-5.3-codex',
    mode: 'execute', addomTools: toAISDKTools('ask', true) })).resolvedToolSurface
  assert.equal(surface.deferredToolLoading, 'fallback')
  const wire = await captureToolWire(normalizeOpenAIToolSchemas(surface.tools))
  const violations = wire.filter(tool => tool.strict === true)
    .flatMap(tool => strictViolations(tool.parameters).map(problem => `${tool.name} ${problem}`))
  assert.deepEqual(violations, [])

  const callTool = wire.find(tool => tool.name === 'call_tool')
  assert.equal(callTool.strict, false, 'call_tool carries arbitrary arguments, so it is sent non-strict')
  assert.equal(callTool.parameters.properties.arguments.additionalProperties, true)
  assert.deepEqual(callTool.parameters.required, ['name'])
  assert.ok(wire.filter(tool => tool.strict === true).length > 10, 'the rest of the surface stays strict')
})

test('every strict function on the OpenAI native tool-search surface, namespaced ones included, meets the strict contract', async () => {
  const surface = (await resolveRuntimeToolSurface({ providerId: 'openai', modelId: 'gpt-5.4',
    mode: 'execute', addomTools: toAISDKTools('ask', true) })).resolvedToolSurface
  assert.equal(surface.deferredToolLoading, 'openai_native')
  const wire = await captureToolWire(normalizeOpenAIToolSchemas(surface.tools), 'gpt-5.4')
  const namespaced = wire.filter(tool => tool.type === 'namespace').flatMap(tool => tool.tools)
  assert.ok(namespaced.length > 0, 'deferred families go out as namespaces')
  assert.ok(namespaced.every(tool => tool.defer_loading === true))
  const violations = [...wire, ...namespaced].filter(tool => tool.strict === true)
    .flatMap(tool => strictViolations(tool.parameters).map(problem => `${tool.name} ${problem}`))
  assert.deepEqual(violations, [])
})

test('a nested open object anywhere in a schema keeps that tool non-strict', () => {
  const definition = schema => ({ inputSchema: { jsonSchema: schema } })
  const tools = normalizeOpenAIToolSchemas({
    closed: definition({ type: 'object', properties: { path: { type: 'string' } } }),
    nested: definition({ type: 'object', properties: { options: { type: 'array', items: { type: 'object', additionalProperties: {} } } } }),
    anyOfOpen: definition({ type: 'object', properties: { value: { anyOf: [{ type: 'string' }, { type: 'object', additionalProperties: true }] } } }),
  })
  assert.equal(tools.closed.strict, true)
  assert.equal(tools.nested.strict, undefined)
  assert.equal(tools.anyOfOpen.strict, undefined)
})
