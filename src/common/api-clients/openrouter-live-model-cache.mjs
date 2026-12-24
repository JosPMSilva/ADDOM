// The public route list is credential-independent. Keep its latest successful
// snapshot available to synchronous pricing and context-budget consumers.
let snapshot = null

export function recordOpenRouterLiveModels(models = [], fetchedAt = Date.now()) {
  snapshot = { models: structuredClone(models), fetchedAt }
}

export function readOpenRouterLiveSnapshot() {
  return snapshot ? structuredClone(snapshot) : null
}

export function readOpenRouterLiveModel(modelId = '') {
  const key = String(modelId).trim().toLowerCase()
  const row = snapshot?.models.find(model => String(model.id).toLowerCase() === key)
  return row ? structuredClone(row) : null
}

export function resetOpenRouterLiveModels() {
  snapshot = null
}
