import { canonicalizeRegistryModelSelection } from './api-clients/model-registry.mjs'
import { normalizePipeline } from './moa/pipeline-definitions.mjs'

export function normalizeMoaRoles(raw) {
  if (!Array.isArray(raw)) return []
  const roles = raw
    .filter((r) => r && typeof r === 'object')
    .filter((r) => {
      const id = String(r.id ?? '').trim()
      const name = String(r.name ?? '').trim()
      const providerId = String(r.providerId ?? '').trim()
      const model = String(r.model ?? '').trim()
      return id && name && providerId && model
    })
    .map((r) => {
      const normalizedProviderId = String(r.providerId).trim()
      const normalizedModel = String(r.model).trim()
      const primarySelection = canonicalizeRegistryModelSelection(normalizedProviderId, normalizedModel)
      const entry = {
        id: String(r.id).trim(),
        name: String(r.name).trim(),
        providerId: String(primarySelection.providerId || normalizedProviderId).trim(),
        model: String(primarySelection.modelId || normalizedModel).trim(),
        canWriteFiles: !!r.canWriteFiles,
      }
      const sp = String(r.systemPrompt ?? '').trim()
      if (sp) entry.systemPrompt = sp.slice(0, 2000)
      const templateId = String(r.templateId ?? '').trim()
      if (templateId) entry.templateId = templateId.slice(0, 80)
      const templateVersion = Number(r.templateVersion)
      if (Number.isFinite(templateVersion) && templateVersion > 0) {
        entry.templateVersion = Math.round(templateVersion)
      }
      const templateLabel = String(r.templateLabel ?? '').trim()
      if (templateLabel) entry.templateLabel = templateLabel.slice(0, 80)
      // The role's default effort, used when the delegation call asks for none.
      const reasoningEffort = String(r.reasoningEffort ?? '').trim().toLowerCase()
      if (/^[a-z][a-z0-9_-]{0,31}$/.test(reasoningEffort) && reasoningEffort !== 'provider_default') {
        entry.reasoningEffort = reasoningEffort
      }
      return entry
    })
  return roles.slice(0, 20)
}

export function normalizeCustomPipelines(raw) {
  if (!Array.isArray(raw)) return []
  const out = []
  const seen = new Set()
  for (const row of raw) {
    if (out.length >= 50) break
    const normalized = normalizePipeline({ ...(row && typeof row === 'object' ? row : {}), source: 'custom' })
    const normalizedId = String(normalized?.id || '').trim().toLowerCase()
    if (!normalizedId || seen.has(normalizedId) || normalized.steps.length === 0) continue
    seen.add(normalizedId)
    out.push(normalized)
  }
  return out
}
