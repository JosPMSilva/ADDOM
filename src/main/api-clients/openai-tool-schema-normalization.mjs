import { jsonSchema } from 'ai'
import { sealObjectSchema } from '../tools/tool-definition-schema-utils.mjs'

const isSchemaObject = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value)

// Strict mode forbids open objects, so a schema that deliberately accepts arbitrary
// properties (call_tool's arguments, some MCP tools) is sent non-strict instead.
function allowsArbitraryProperties(schema) {
  if (!isSchemaObject(schema)) return false
  if (schema.additionalProperties === true || isSchemaObject(schema.additionalProperties)) return true
  const children = [
    ...Object.values(isSchemaObject(schema.properties) ? schema.properties : {}),
    ...(Array.isArray(schema.items) ? schema.items : [schema.items]),
    ...(Array.isArray(schema.prefixItems) ? schema.prefixItems : []),
    ...['anyOf', 'allOf', 'oneOf'].flatMap(keyword => Array.isArray(schema[keyword]) ? schema[keyword] : []),
    schema.not,
    ...['$defs', 'definitions'].flatMap(keyword => Object.values(isSchemaObject(schema[keyword]) ? schema[keyword] : {})),
  ]
  return children.some(allowsArbitraryProperties)
}

// Keywords strict mode does not support (OpenAI Structured Outputs, "Supported schemas", read
// 2026-11-12: strings take only pattern and format). ADDOM's own input check still enforces them
// on the source schema before a call runs.
const STRICT_UNSUPPORTED_KEYWORDS = new Set(['minLength', 'maxLength', 'default'])

function withoutStrictUnsupportedKeywords(schema) {
  if (Array.isArray(schema)) return schema.map(withoutStrictUnsupportedKeywords)
  if (!isSchemaObject(schema)) return schema
  return Object.fromEntries(Object.entries(schema)
    .filter(([key]) => !STRICT_UNSUPPORTED_KEYWORDS.has(key))
    .map(([key, value]) => [key, ['properties', '$defs', 'definitions'].includes(key) && isSchemaObject(value)
      ? Object.fromEntries(Object.entries(value).map(([name, child]) => [name, withoutStrictUnsupportedKeywords(child)]))
      : (key === 'enum' || key === 'required' || key === 'const' ? value : withoutStrictUnsupportedKeywords(value))]))
}

// OpenAI strict tools require every property, representing optional values with null.
// Keep that protocol rule at dispatch so other providers can omit optional fields.
export function normalizeOpenAIToolSchemas(tools = {}) {
  return Object.fromEntries(Object.entries(tools).map(([name, definition]) => {
    const schema = definition?.inputSchema?.jsonSchema
    if (name === 'apply_patch' || !isSchemaObject(schema) || allowsArbitraryProperties(schema)) {
      return [name, definition]
    }
    const validate = definition.inputSchema.validate
    return [name, {
      ...definition,
      // The SDK sends strict: false unless told otherwise; sealed schemas are written for strict mode.
      strict: true,
      inputSchema: jsonSchema(withoutStrictUnsupportedKeywords(sealObjectSchema(schema)), {
        ...(typeof validate === 'function' ? { validate } : {}),
      }),
    }]
  }))
}
