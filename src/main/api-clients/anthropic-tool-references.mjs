// Native Anthropic tool search, the custom form: deferred tools go in the tool list with
// defer_loading, and a tool_search result answers with tool_reference blocks that the API
// expands into those definitions. History keeps the portable text result plus the loaded
// names (`toolReferences`); only a request that sends those tools deferred turns them into
// references, so other routes and older requests read the text.
import { isOpenAIDeferLoadingTool } from './openai-tool-search.mjs'

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

export function isDeferLoadingTool(definition = null) {
  return definition?.providerOptions?.anthropic?.deferLoading === true
}

export function withAnthropicDeferLoading(definition = {}) {
  const providerOptions = isPlainObject(definition?.providerOptions) ? definition.providerOptions : {}
  const anthropic = isPlainObject(providerOptions.anthropic) ? providerOptions.anthropic : {}
  return { ...definition, providerOptions: { ...providerOptions, anthropic: { ...anthropic, deferLoading: true } } }
}

// Drops deferred definitions of either native form (Anthropic or OpenAI) from a tool list.
export function withoutDeferLoadingTools(tools = {}) {
  if (!isPlainObject(tools)) return {}
  return Object.fromEntries(Object.entries(tools).filter(([, definition]) => !isDeferLoadingTool(definition) && !isOpenAIDeferLoadingTool(definition)))
}

function toolReferenceNames(part = {}) {
  return Array.isArray(part?.toolReferences) ? part.toolReferences.filter((name) => typeof name === 'string' && name) : []
}

export function listReferencedToolNames(messages = []) {
  const names = new Set()
  for (const message of Array.isArray(messages) ? messages : []) {
    if (!Array.isArray(message?.content)) continue
    for (const part of message.content) {
      if (part?.type === 'tool-result') for (const name of toolReferenceNames(part)) names.add(name)
    }
  }
  return names
}

// What the model reads of the tool list: every tool sent eagerly, plus deferred tools a
// tool_search result loaded. Deferred tools nothing references stay out of the context.
// OpenAI loads them server-side and ADDOM sees no reference, so its deferred tools count as unread.
export function contextVisibleTools(tools = {}, messages = []) {
  if (isPlainObject(tools) && Object.values(tools).some(isOpenAIDeferLoadingTool)) tools = withoutDeferLoadingTools(tools)
  if (!isPlainObject(tools) || !Object.values(tools).some(isDeferLoadingTool)) return tools
  const referenced = listReferencedToolNames(messages)
  return Object.fromEntries(Object.entries(tools).filter(([name, definition]) => !isDeferLoadingTool(definition) || referenced.has(name)))
}

function toolReferencePart(toolName) {
  return { type: 'custom', providerOptions: { anthropic: { type: 'tool-reference', toolName } } }
}

// A reference to a tool this request does not send deferred is a 400 ("Tool reference not
// found"), so such a result keeps its text.
export function expandAnthropicToolReferences(messages = [], tools = {}) {
  const deferred = new Set(Object.entries(isPlainObject(tools) ? tools : {})
    .filter(([, definition]) => isDeferLoadingTool(definition)).map(([name]) => name))
  if (deferred.size === 0 || !Array.isArray(messages)) return messages
  return messages.map((message) => {
    if (!Array.isArray(message?.content) || !message.content.some((part) => toolReferenceNames(part).length > 0)) return message
    return {
      ...message,
      content: message.content.map((part) => {
        const names = toolReferenceNames(part)
        if (part?.type !== 'tool-result' || names.length === 0 || !names.every((name) => deferred.has(name))) return part
        return { ...part, output: { type: 'content', value: names.map(toolReferencePart) } }
      }),
    }
  })
}
