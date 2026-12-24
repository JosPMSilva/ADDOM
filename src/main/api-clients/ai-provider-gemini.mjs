import { createGoogle } from '@ai-sdk/google'
import { createIneligibleBackgroundTurnPayload, createSharedInlineCompletion, createSharedStreamWithTools } from './ai-provider-adapter-core.mjs'
import { resolveProviderCapabilities } from './ai-provider-capability-probes.mjs'
import { prepareDefaultContinuationMessages } from './continuation-request-context.mjs'
import { resolveProviderModelTransform } from './provider-model-transform.mjs'
import { createGeminiImageLimitFetch } from '../attachments/request-image-limits.mjs'

const textOf = (content) => typeof content === 'string' ? content
  : (Array.isArray(content) ? content.map((part) => part?.type === 'text' ? part.text : '').filter(Boolean).join('\n\n') : '')
const asParts = (content) => Array.isArray(content) ? content : [{ type: 'text', text: String(content ?? '') }]

// Gemini takes one system instruction, and its SDK rejects a system row after the first user row.
// ADDOM's later system rows (prior-turn notes, notices) join the user row right after them, before
// its own text; else the user row right before them, after its text; else, after a model or tool
// row, they become a user row where they are. Two user text rows never sit side by side (the SDK
// sends each as its own content), and a note never moves: carried forward to a later user row, a
// note with none right after it moved to the end of every round. The leading system rows stay the
// instruction.
export function foldLateSystemRows(messages = []) {
  if (!Array.isArray(messages)) return messages
  const firstOther = messages.findIndex((row) => row?.role !== 'system')
  if (firstOther < 0 || !messages.slice(firstOther).some((row) => row?.role === 'system')) return messages
  const rows = messages.slice(0, firstOther)
  let pending = []
  const settle = () => {
    if (!pending.length) return
    const last = rows.at(-1)
    if (last?.role === 'user') rows[rows.length - 1] = { ...last, content: [...asParts(last.content), ...pending] }
    else rows.push({ role: 'user', content: pending })
    pending = []
  }
  for (const row of messages.slice(firstOther)) {
    if (row?.role === 'system') {
      const text = textOf(row.content).trim()
      if (text) pending.push({ type: 'text', text })
      continue
    }
    if (row?.role === 'user' && pending.length) {
      rows.push({ ...row, content: [...pending, ...asParts(row.content)] })
      pending = []
      continue
    }
    settle()
    rows.push(row)
  }
  settle()
  return rows
}

const geminiProviderAdapter = {
  providerId: 'gemini',
  buildModel({ apiKey, modelId, fetchImpl = null, onProviderWarning }) {
    return createGoogle({ apiKey,
      fetch: createGeminiImageLimitFetch(fetchImpl || globalThis.fetch, { modelId, onNotice: onProviderWarning }),
    })(modelId)
  },
  buildProviderOptions({ modelId, runtimeSettings, requestContext, adapterProfile }) {
    return resolveProviderModelTransform({
      providerId: 'gemini',
      modelId,
      adapterProfile,
    }).buildProviderOptions({ runtimeSettings, requestContext })
  },
  resolveCapabilities({ apiKey, modelId, forceRefresh = false, failOnProbeError = false, abortSignal = null }) {
    return resolveProviderCapabilities({
      providerId: 'gemini',
      apiKey,
      modelId,
      forceRefresh,
      failOnProbeError,
      abortSignal,
    })
  },
  normalizeMessages({ messages, modelId, adapterProfile }) {
    return foldLateSystemRows(resolveProviderModelTransform({
      providerId: 'gemini',
      modelId,
      adapterProfile,
    }).normalizeMessages({ messages }))
  },
  prepareContinuationMessages({ messages, requestContext }) {
    return prepareDefaultContinuationMessages({ messages, requestContext })
  },
  normalizeTools({ tools }) {
    return resolveProviderModelTransform({
      providerId: 'gemini',
    }).normalizeTools({ tools })
  },
  async prepareBackgroundTurn({ messages, modelId }) {
    return createIneligibleBackgroundTurnPayload({ messages, modelId })
  },
  createStreamWithTools(args) {
    return createSharedStreamWithTools({ ...args, adapter: geminiProviderAdapter })
  },
  createInlineCompletion(args) {
    return createSharedInlineCompletion({ ...args, adapter: geminiProviderAdapter })
  },
}

export default geminiProviderAdapter
