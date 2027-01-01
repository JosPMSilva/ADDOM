import { extractPatchTargetOperations } from '../chat/patch-target-headers.mjs'

// The fields that name what an agent's tool acted on (a path, a search, a
// command), recorded with its start so the agent's steps read like the chat's
// ("Read package.json"). File contents, messages and briefs never go in.
const IDENTITY_KEYS = Object.freeze([
  'path', 'filePath', 'file_path', 'targetFile', 'target_file', 'relativePath', 'relative_path',
  'old_path', 'new_path', 'pattern', 'query', 'url', 'glob', 'globPattern', 'command', 'script', 'job_id',
  'symbol', 'output_mode',
])
const POSITIVE_INT_IDENTITY_KEYS = Object.freeze(['start_line', 'end_line', 'anchor_line', 'context_lines'])
const MAX_FIELD_CHARS = 512
const MAX_PATCH_TARGETS = 30
const VALID_PATCH_OPS = new Set(['create', 'update', 'delete', 'move'])

function asObject(value) {
  if (typeof value === 'string') {
    try { return asObject(JSON.parse(value)) } catch { return null }
  }
  return value && typeof value === 'object' && !Array.isArray(value) ? value : null
}

function clipPath(value) {
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, MAX_FIELD_CHARS) : ''
}

function normalizePatchTargetOperation(entry) {
  if (!entry || typeof entry !== 'object') return null
  const operation = String(entry.operation || '').trim().toLowerCase()
  if (!VALID_PATCH_OPS.has(operation)) return null
  if (operation === 'move') {
    const from = clipPath(entry.from)
    const to = clipPath(entry.to)
    return from && to ? { operation: 'move', from, to } : null
  }
  const path = clipPath(entry.path)
  return path ? { operation, path } : null
}

function patchTargetSummary(args) {
  let rawOps = []
  let rawPaths = []
  const truncated = args.targetPathsTruncated === true
  if (typeof args.patch === 'string' && args.patch.trim()) {
    rawOps = extractPatchTargetOperations(args.patch)
  } else {
    if (Array.isArray(args.targetOperations)) rawOps = args.targetOperations
    if (Array.isArray(args.targetPaths)) rawPaths = args.targetPaths
  }
  const operationKey = (entry) => (entry.operation === 'move'
    ? `${entry.operation}:${entry.from || ''}:${entry.to || ''}:${entry.path || ''}`
    : `${entry.operation}:${entry.path}`)
  const operations = [...new Map(
    rawOps.map(normalizePatchTargetOperation).filter(Boolean).map((entry) => [operationKey(entry), entry]),
  ).values()]
  const derivedPaths = operations.flatMap((entry) => (
    entry.operation === 'move' ? [entry.from, entry.to, entry.path].filter(Boolean) : [entry.path]
  ))
  const allPaths = [...new Set([...rawPaths.map(clipPath).filter(Boolean), ...derivedPaths])]
  if (allPaths.length === 0 && operations.length === 0) return null
  const targetPaths = allPaths.slice(0, MAX_PATCH_TARGETS)
  const retained = new Set(targetPaths)
  const targetOperations = operations.filter((entry) => (
    entry.operation === 'move'
      ? (entry.from && entry.to ? retained.has(entry.from) && retained.has(entry.to) : retained.has(entry.path))
      : retained.has(entry.path)
  )).slice(0, MAX_PATCH_TARGETS)
  const targetPathsTruncated = truncated || allPaths.length > targetPaths.length || targetOperations.length < operations.length
  return {
    targetPaths,
    ...(targetOperations.length > 0 ? { targetOperations } : {}),
    targetPathsTruncated,
  }
}

export function agentToolInputSummary(input) {
  const source = asObject(input)
  const args = (source && Object.hasOwn(source, 'args') && asObject(source.args)) || source
  if (!args) return null
  const summary = {}
  for (const key of IDENTITY_KEYS) {
    const value = Object.hasOwn(args, key) ? args[key] : null
    if (typeof value === 'string' && value.trim()) summary[key] = value.trim().slice(0, MAX_FIELD_CHARS)
  }
  // The agent's own words for a command name its row.
  if (summary.command && typeof args.reason === 'string' && args.reason.trim()) summary.reason = args.reason.trim().slice(0, 200)
  for (const key of POSITIVE_INT_IDENTITY_KEYS) {
    if (!Object.hasOwn(args, key) || args[key] == null) continue
    const num = Number(args[key])
    if (Number.isFinite(num) && Math.round(num) > 0) summary[key] = Math.round(num)
  }
  if (args.exported_only === true) summary.exported_only = true
  const patchTargets = patchTargetSummary(args)
  if (patchTargets) Object.assign(summary, patchTargets)
  return Object.keys(summary).length > 0 ? summary : null
}
