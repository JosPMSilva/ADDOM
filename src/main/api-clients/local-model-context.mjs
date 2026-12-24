function positiveInteger(value) {
  const number = Number(value)
  return Number.isSafeInteger(number) && number > 0 ? number : null
}

const lastOllamaContexts = new Map()
export function __resetLocalContextCache() {
  lastOllamaContexts.clear()
}

export function localContextMetadata(providerId, limit, checkedAt = Date.now()) {
  const contextWindowTokens = positiveInteger(limit)
  return contextWindowTokens
    ? {
        contextWindowTokens,
        contextWindowSource: `${providerId}_live`,
        contextWindowLastVerified: checkedAt,
      }
    : {}
}

async function optionalJson(fetchJson, url, abortSignal, init = {}) {
  try {
    return await fetchJson(url, { ...init, signal: abortSignal })
  } catch (error) {
    if (abortSignal?.aborted || error?.name === 'AbortError') throw error
    return null
  }
}

export async function readLMStudioLoadedContexts(fetchJson, abortSignal = null) {
  const v0 = await optionalJson(fetchJson, 'http://localhost:1234/api/v0/models', abortSignal)
  const rows = (Array.isArray(v0?.data) ? v0.data : [])
    .filter((row) => positiveInteger(row.loaded_context_length))
    .map((row) => ({ id: row.id, ...localContextMetadata('lmstudio', row.loaded_context_length) }))
  if (rows.length) return rows
  const v1 = await optionalJson(fetchJson, 'http://localhost:1234/api/v1/models', abortSignal)
  return (Array.isArray(v1?.models) ? v1.models : []).flatMap((row) => {
    const instances = (Array.isArray(row.loaded_instances) ? row.loaded_instances : []).filter((instance) =>
      positiveInteger(instance?.config?.context_length),
    )
    if (!instances.length) return []
    // A model key can route to any loaded instance. Use the smallest active window.
    return [
      {
        id: row.key,
        ...localContextMetadata(
          'lmstudio',
          Math.min(...instances.map((instance) => Number(instance.config.context_length))),
        ),
      },
      ...instances.map((instance) => ({
        id: instance.id,
        ...localContextMetadata('lmstudio', instance.config.context_length),
      })),
    ]
  })
}

export async function readOllamaLoadedContexts(fetchJson, abortSignal = null) {
  const data = await optionalJson(fetchJson, 'http://localhost:11434/api/ps', abortSignal)
  const loaded = (Array.isArray(data?.models) ? data.models : [])
    .filter((row) => positiveInteger(row.context_length))
    .map((row) => ({
      id: row.name || row.model,
      ...localContextMetadata('ollama', row.context_length),
    }))
  const activeIds = new Set()
  for (const row of loaded) {
    const id = String(row.id || '')
      .trim()
      .toLowerCase()
    if (!id) continue
    activeIds.add(id)
    lastOllamaContexts.set(id, row)
  }
  return [...lastOllamaContexts].map(([id, row]) => ({ ...row, localContextActive: activeIds.has(id) }))
}

export function findLocalContext(rows, modelId) {
  return (
    rows.find(
      (row) =>
        String(row.id || '')
          .trim()
          .toLowerCase() ===
        String(modelId || '')
          .trim()
          .toLowerCase(),
    ) || {}
  )
}

// The window a model would be served with, from /api/show. Ollama reports serving_context_length
// for every installed model, loaded or not (seen on 0.40.21); the Modelfile's num_ctx covers a
// server that does not report it.
export function readOllamaConfiguredContext(data) {
  const numCtx =
    typeof data?.parameters === 'object'
      ? data.parameters?.num_ctx
      : String(data?.parameters || '').match(/(?:^|\n)\s*num_ctx\s+(\d+)\b/)?.[1]
  return localContextMetadata('ollama', positiveInteger(data?.serving_context_length) ?? numCtx)
}

// What /api/show says about one model: its window and, when it lists capabilities, whether it takes
// tools and images, and whether it chats at all. Ollama lists "vision" for a model that reads images
// and leaves out "completion" for an embedding-only model.
export async function readOllamaModelDetails(fetchJson, model, abortSignal = null) {
  const data = await optionalJson(fetchJson, 'http://localhost:11434/api/show', abortSignal, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ model }),
  })
  if (!data) return {}
  const caps = (Array.isArray(data.capabilities) ? data.capabilities : []).map(value => String(value || '').trim().toLowerCase())
  return {
    ...readOllamaConfiguredContext(data),
    ...(caps.length ? {
      supportsTools: caps.includes('tools'),
      ...(caps.includes('completion') ? {} : { chatUnavailable: true }),
      capabilities: { inputModalities: caps.includes('vision') ? ['text', 'image'] : ['text'] },
    } : {}),
  }
}
