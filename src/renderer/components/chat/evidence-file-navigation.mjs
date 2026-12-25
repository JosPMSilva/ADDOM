import { splitFileLocation } from '../editor/file-location-suffix.mjs'

function normalizeSlashes(value = '') {
  return String(value || '').trim().replace(/\\/g, '/')
}

export function isMarkdownDocumentPath(filePath = '') {
  return /\.(?:md|markdown|mdx)$/i.test(String(filePath || '').trim())
}

export function resolveDocumentCompanionReferencePath({
  sourceKind = 'project',
  filePath = '',
} = {}) {
  return String(sourceKind || '').trim() === 'managed_plan'
    ? ''
    : normalizeSlashes(filePath).replace(/^\.\//, '')
}

export function resolveProjectDocumentCompanionTarget({
  projectId = '',
  filePath = '',
} = {}) {
  const normalizedProjectId = String(projectId || '').trim()
  const normalizedFilePath = normalizeSlashes(filePath).replace(/^\.\//, '')
  if (!normalizedProjectId || !normalizedFilePath || !isMarkdownDocumentPath(normalizedFilePath)) return null
  return {
    projectId: normalizedProjectId,
    filePath: normalizedFilePath,
  }
}

function isProjectFileReferenceToken(value = '') {
  const normalized = normalizeSlashes(value)
  if (
    !normalized
    || isAbsoluteLocalPath(normalized)
    || /^(?:https?|file):\/\//i.test(normalized)
    || normalized.startsWith('//')
  ) return false
  const location = splitFileLocation(normalized)
  const basename = String(location.path || '').split('/').pop() || ''
  if (!/^(?:\.[a-z0-9][a-z0-9._-]*|[a-z0-9_@()+-][a-z0-9_@()+.-]*)\.[a-z][a-z0-9._-]*$/i.test(basename)) return false
  const extension = basename.split('.').pop() || ''
  return extension.length >= 2 && (extension === extension.toLowerCase() || extension === extension.toUpperCase())
}

export function tokenizeProjectFileReferences(value = '') {
  const parts = String(value || '').match(/\s+|[^\s]+/g) || []
  const segments = []
  const append = (type, segmentValue) => {
    if (!segmentValue) return
    const previous = segments[segments.length - 1]
    if (type === 'text' && previous?.type === 'text') previous.value += segmentValue
    else segments.push({ type, value: segmentValue })
  }

  for (const part of parts) {
    if (/^\s+$/.test(part)) {
      append('text', part)
      continue
    }
    const leading = part.match(/^[([{"']+/)?.[0] || ''
    let candidate = part.slice(leading.length)
    const trailing = candidate.match(/[)\]}"',;!?.:]+$/)?.[0] || ''
    candidate = candidate.slice(0, trailing ? -trailing.length : undefined)
    if (!isProjectFileReferenceToken(candidate)) {
      append('text', part)
      continue
    }
    append('text', leading)
    append('file', candidate)
    append('text', trailing)
  }
  return segments
}

function isAbsoluteLocalPath(value = '') {
  return /^[a-z]:\//i.test(value) || /^\/\/[^/]+\/[^/]+\//.test(value) || /^\/(?!\/)/.test(value)
}

function looksLikeFileName(value = '') {
  return /^(?:[^/.\s][^/]*\.[a-z0-9][a-z0-9._-]*|\.[a-z0-9][a-z0-9._-]*)$/i.test(value)
}

export function resolveAbsoluteEvidenceFileReference(value = '') {
  const location = splitFileLocation(normalizeSlashes(value))
  const absolutePath = location.path.replace(/^\/(?=[a-z]:\/)/i, '').replace(/\/+$/, '')
  if (!absolutePath || !isAbsoluteLocalPath(absolutePath)) {
    return { ok: false, reason: 'not_absolute' }
  }
  const lastSlashIndex = absolutePath.lastIndexOf('/')
  const directoryPath = lastSlashIndex > 0 ? absolutePath.slice(0, lastSlashIndex) : ''
  const filePath = lastSlashIndex >= 0 ? absolutePath.slice(lastSlashIndex + 1) : ''
  if (!directoryPath || !looksLikeFileName(filePath)) {
    return { ok: false, reason: 'not_file' }
  }
  return {
    ok: true,
    absolutePath,
    directoryPath,
    filePath,
    line: location.line,
    column: location.column,
  }
}

export async function readAbsoluteEvidenceFile(fileApi, value = '') {
  const resolved = resolveAbsoluteEvidenceFileReference(value)
  if (!resolved.ok) return resolved
  if (typeof fileApi?.readFile !== 'function') {
    return { ...resolved, ok: false, error: 'file_bridge_unavailable' }
  }
  try {
    const result = await fileApi.readFile(resolved.directoryPath, resolved.filePath)
    return result?.ok === true
      ? { ...resolved, ...result, ok: true }
      : { ...resolved, ok: false, error: String(result?.error || 'file_unavailable') }
  } catch {
    return { ...resolved, ok: false, error: 'file_unavailable' }
  }
}
