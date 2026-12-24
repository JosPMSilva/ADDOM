function normalizeId(value = '') {
  return String(value || '').trim()
}

function addToolEvidence(target, identity = '', toolName = '') {
  const normalizedIdentity = normalizeId(identity)
  if (!normalizedIdentity) return
  const normalizedToolName = normalizeId(toolName)
  if (!target.has(normalizedIdentity) || normalizedToolName) {
    target.set(normalizedIdentity, normalizedToolName || target.get(normalizedIdentity) || '')
  }
}


export function summarizeCanonicalTurnToolEvidence(events = [], { turnId = '' } = {}) {
  const normalizedTurnId = normalizeId(turnId)
  const localTools = new Map()
  const providerTools = new Map()

  for (const event of Array.isArray(events) ? events : []) {
    if (!event || typeof event !== 'object') continue
    if (normalizedTurnId && normalizeId(event.turnId) !== normalizedTurnId) continue
    const kind = normalizeId(event.kind)
    const meta = event.meta && typeof event.meta === 'object' ? event.meta : {}
    if (kind === 'tool_executing') {
      const identity = normalizeId(meta.stepId || meta.toolCallId) || `event:${Number(event.eventId || 0) || localTools.size + 1}`
      addToolEvidence(localTools, `local:${identity}`, meta.toolName)
      continue
    }
    if (kind === 'provider_tool_output') {
      const identity = normalizeId(meta.toolCallId || meta.itemId) || `event:${Number(event.eventId || 0) || providerTools.size + 1}`
      addToolEvidence(providerTools, `provider:${identity}`, meta.toolName)
      continue
    }
  }

  const usedTools = Array.from(new Set([
    ...localTools.values(),
    ...providerTools.values(),
  ].filter(Boolean))).sort()
  return {
    available: true,
    localToolCallCount: localTools.size,
    providerToolCallCount: providerTools.size,
    totalToolCallCount: localTools.size + providerTools.size,
    usedTools,
  }
}

export function buildRuntimeEvidenceDiagnosticLines(source = {}) {
  const lines = []
  const evidenceSource = normalizeId(source.toolActivityEvidenceSource).toLowerCase()
  const localCount = Math.max(0, Number(source.localToolCallCount || 0) || 0)
  const providerCount = Math.max(0, Number(source.providerToolCallCount || 0) || 0)
  const totalCount = Math.max(0, Number(source.toolCallCount || 0) || 0)
  if (evidenceSource) lines.push(`tool_activity_evidence: ${evidenceSource}`)
  if (localCount > 0 || providerCount > 0 || evidenceSource === 'canonical_timeline') {
    lines.push(`tool_activity_counts: local=${localCount}, provider_native=${providerCount}, total=${totalCount}`)
  }

  const buildParts = [
    normalizeId(source.addomBuildVersion) ? `version=${normalizeId(source.addomBuildVersion)}` : '',
    normalizeId(source.addomBuildMode) ? `mode=${normalizeId(source.addomBuildMode).toLowerCase()}` : '',
    Number(source.addomProcessId || 0) > 0 ? `process_id=${Number(source.addomProcessId)}` : '',
    normalizeId(source.addomProcessStartedAt) ? `started_at=${normalizeId(source.addomProcessStartedAt)}` : '',
  ].filter(Boolean)
  if (buildParts.length > 0) lines.push(`addom_build_identity: ${buildParts.join(', ')}`)

  return lines
}
