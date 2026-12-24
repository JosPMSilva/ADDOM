export function normalizeAdapterProfile(input = {}) {
  return input && typeof input === 'object' ? input : {}
}

export function normalizeToolMap(input = {}) {
  return input && typeof input === 'object' ? input : {}
}

export function normalizeToolNames(input = []) {
  const source = Array.isArray(input) ? input : []
  const seen = new Set()
  const out = []
  for (const value of source) {
    const normalized = String(value || '').trim()
    if (!normalized) continue
    const key = normalized.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(normalized)
  }
  return out
}

export function omitToolsByName(tools = {}, blockedToolNames = new Set()) {
  const source = normalizeToolMap(tools)
  const blocked = blockedToolNames instanceof Set ? blockedToolNames : new Set()
  const next = {}
  const removed = []
  for (const [toolName, definition] of Object.entries(source)) {
    const normalized = String(toolName || '').trim()
    if (!normalized) continue
    if (blocked.has(normalized)) {
      removed.push(normalized)
      continue
    }
    next[normalized] = definition
  }
  return {
    tools: next,
    removedToolNames: removed,
  }
}

export function removeVisibleTools(source, {
  blockedToolNames = new Set(),
  addomTools = {},
  exclusionReason = '',
} = {}) {
  const blocked = blockedToolNames instanceof Set ? blockedToolNames : new Set()
  if (blocked.size === 0) return source
  const tools = normalizeToolMap(source.tools)
  const addom = normalizeToolMap(addomTools)
  const nextTools = { ...tools }
  const removedToolNames = []
  for (const toolName of blocked) {
    if (!Object.prototype.hasOwnProperty.call(nextTools, toolName)) continue
    delete nextTools[toolName]
    removedToolNames.push(toolName)
  }
  if (removedToolNames.length === 0) return source
  return {
    ...source,
    tools: nextTools,
    removedAddomToolNames: normalizeToolNames([
      ...(source.removedAddomToolNames || []),
      ...removedToolNames.filter((toolName) => Object.prototype.hasOwnProperty.call(addom, toolName)),
    ]),
    excludedToolsWithReasons: [
      ...(Array.isArray(source.excludedToolsWithReasons) ? source.excludedToolsWithReasons : []),
      ...removedToolNames.map((toolName) => ({
        toolName,
        reason: exclusionReason,
      })),
    ],
  }
}

export function buildBaseSelection(addomTools = {}) {
  const tools = normalizeToolMap(addomTools)
  const toolNames = Object.keys(tools)
  return {
    tools,
    toolSurfaceKind: toolNames.length > 0 ? 'addom_native' : 'none',
    toolSurfaceComponents: toolNames.length > 0 ? ['addom_native'] : [],
    mixedToolSurfaceDetected: false,
    removedAddomToolNames: [],
    excludedToolsWithReasons: [],
    toolExecutionMap: {},
  }
}
