import test from 'node:test'
import assert from 'node:assert/strict'

import {
  __testGeminiToolSchemaNormalization,
  normalizeGeminiToolSchemas,
} from '../../src/main/api-clients/gemini-tool-schema-normalization.mjs'
import { toAISDKTools } from '../../src/main/tools/tool-definitions.mjs'

test('Gemini schema normalization rewrites nullable array fields into anyOf schemas that preserve items', () => {
  const tools = toAISDKTools('ask', true)
  const normalized = normalizeGeminiToolSchemas(tools)
  const searchSchema = normalized.search_code?.inputSchema?.jsonSchema
  const fileExtensions = searchSchema?.properties?.file_extensions
  const questionSchema = normalized.question_user?.inputSchema?.jsonSchema
  const options = questionSchema?.properties?.options

  assert.equal(Array.isArray(fileExtensions?.type), false)
  assert.equal(Array.isArray(fileExtensions?.anyOf), true)
  assert.equal(fileExtensions.anyOf[0]?.type, 'array')
  assert.deepEqual(fileExtensions.anyOf[0]?.items, { type: 'string' })
  assert.equal(fileExtensions.anyOf[1]?.type, 'null')

  assert.equal(Array.isArray(options?.type), false)
  assert.equal(Array.isArray(options?.anyOf), true)
  assert.equal(options.anyOf[0]?.type, 'array')
  assert.equal(options.anyOf[0]?.items?.type, 'object')
  assert.equal(options.anyOf[1]?.type, 'null')
})

test('Gemini schema normalization keeps scalar nullable fields representable via anyOf', () => {
  const normalized = __testGeminiToolSchemaNormalization.normalizeGeminiJsonSchema({
    type: 'object',
    properties: {
      path: {
        type: ['string', 'null'],
        description: 'Optional path',
      },
    },
    required: ['path'],
    additionalProperties: false,
  })

  assert.equal(Array.isArray(normalized.properties.path?.type), false)
  assert.equal(Array.isArray(normalized.properties.path?.anyOf), true)
  assert.equal(normalized.properties.path.anyOf[0]?.type, 'string')
  assert.equal(normalized.properties.path.anyOf[1]?.type, 'null')
})

test('Gemini schema normalization expands required-only anyOf object branches into explicit object schemas', () => {
  const normalized = __testGeminiToolSchemaNormalization.normalizeGeminiJsonSchema({
    type: 'object',
    properties: {
      instruction: { type: 'string' },
      context: { type: 'string' },
      paths: { type: 'array', items: { type: 'string' } },
    },
    required: ['instruction'],
    anyOf: [{ required: ['context'] }, { required: ['paths'] }],
  })

  assert.equal(normalized.anyOf?.length, 2)
  for (const [index, propertyName] of ['context', 'paths'].entries()) {
    const branch = normalized.anyOf[index]
    assert.equal(branch?.type, 'object')
    assert.deepEqual(branch.required, [propertyName])
    assert.deepEqual(Object.keys(branch.properties), [propertyName])
  }
})

test('delegate_tasks reaches Gemini without alternatives, and ADDOM still requires context or paths', async () => {
  const normalized = normalizeGeminiToolSchemas(toAISDKTools('ask', true))
  const inputSchema = normalized.delegate_tasks?.inputSchema
  const taskItem = inputSchema?.jsonSchema?.properties?.tasks?.items

  assert.equal(taskItem?.type, 'object')
  assert.equal(Object.hasOwn(taskItem, 'anyOf'), false)
  assert.ok(taskItem.properties.context && taskItem.properties.paths)
  const refused = await inputSchema.validate({ tasks: [{ instruction: 'Review the parser.' }] })
  assert.equal(refused.success, false)
  assert.match(refused.error.message, /tasks\.0 needs context, paths or helper_id/)
})

test('Gemini schema normalization preserves canonical input validation', async () => {
  const tools = toAISDKTools('ask', true)
  const normalized = normalizeGeminiToolSchemas(tools)
  const validate = normalized.write_file?.inputSchema?.validate

  assert.equal(typeof validate, 'function')
  assert.equal((await validate({ path: 'fixture.txt' })).success, false)
  assert.deepEqual(await validate({ path: 'fixture.txt', content: '' }), {
    success: true,
    value: { path: 'fixture.txt', content: '' },
  })
})
