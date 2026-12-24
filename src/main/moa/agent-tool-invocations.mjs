import { randomUUID } from 'node:crypto'
import { validateOptionalExternalId } from '../../common/agents/agent-contract-utils.mjs'

const failure = message => ({ result: `Tool error: ${message}`, isToolError: true, errorMessage: message })
const generatedHistoryId = Symbol('generated history ID')

function signature(call) {
  // Compare structured transport data, not prose or a tool/input-based identity.
  return JSON.stringify([call.name, call.input ?? call.args ?? {}], (_key, value) => (
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]])) : value
  ))
}

// Keep assistant calls and tool results correlated even if a provider omitted IDs.
// A generated history ID is not evidence of a provider-assigned invocation ID.
export function normalizeAgentToolCalls(source = []) {
  const calls = [], seen = new Map()
  for (const call of source) {
    let id = null
    try { id = validateOptionalExternalId(call.id || null, 'provider tool call id') }
    catch { /* An unusable adapter ID is missing evidence, not a failed batch. */ }
    if (!id) {
      calls.push({ ...call, id: `local-tool:${randomUUID()}`, [generatedHistoryId]: true })
      continue
    }
    const inputSignature = signature(call)
    if (seen.has(id)) {
      if (seen.get(id) !== inputSignature) throw new Error('The provider reused a tool call ID with different input. No batch actions ran.')
      continue
    }
    seen.set(id, inputSignature)
    calls.push(call)
  }
  return calls
}

// One provider request owns this registry. Repeated delivery of an identified
// invocation joins its existing promise; a new call without an ID stays distinct.
// Nothing survives a new provider request/attempt or invents an ID from user text.
export function createAgentToolInvocations(execute) {
  const requestId = randomUUID()
  const calls = new Map()
  let sequence = 0
  return call => {
    let providerToolCallId, inputSignature
    try {
      providerToolCallId = call[generatedHistoryId] ? null : validateOptionalExternalId(call.id || null, 'provider tool call id')
      inputSignature = signature(call)
    } catch { return Promise.resolve(failure('Invalid tool invocation identity or input.')) }
    const previous = providerToolCallId && calls.get(providerToolCallId)
    if (previous) {
      return previous.signature === inputSignature ? previous.promise
        : Promise.resolve(failure('The provider reused a tool call ID with different input. No new action ran.'))
    }
    const identity = { toolCallId: `agent-tool:${requestId}:${++sequence}`,
      ...(providerToolCallId ? { providerToolCallId } : {}) }
    const promise = Promise.resolve().then(() => execute(call, identity))
    if (providerToolCallId) calls.set(providerToolCallId, { signature: inputSignature, promise })
    return promise
  }
}
