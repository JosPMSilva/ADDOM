import { jsonSchema } from 'ai'

const TOP_LEVEL_COMBINATORS = ['anyOf', 'oneOf', 'allOf']

function isPlainObject(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

// Anthropic rejects a tool whose input schema has anyOf, oneOf or allOf at the top level, and the
// whole request fails with it. Nested combinators are accepted. The tools that use a top-level
// combinator ("give either pattern or text") check the same rule again when they run.
export function normalizeAnthropicToolSchemas(tools = {}) {
  const source = tools && typeof tools === 'object' ? tools : {}
  const next = {}
  for (const [toolName, definition] of Object.entries(source)) {
    const schema = definition?.inputSchema?.jsonSchema
    if (!isPlainObject(schema) || !TOP_LEVEL_COMBINATORS.some((keyword) => keyword in schema)) {
      next[toolName] = definition
      continue
    }
    const flattened = { ...schema }
    for (const keyword of TOP_LEVEL_COMBINATORS) delete flattened[keyword]
    const validate = definition?.inputSchema?.validate
    next[toolName] = {
      ...definition,
      inputSchema: jsonSchema(flattened, {
        ...(typeof validate === 'function' ? { validate } : {}),
      }),
    }
  }
  return next
}
