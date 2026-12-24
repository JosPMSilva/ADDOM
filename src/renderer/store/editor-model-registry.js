import { restoreLineEndings } from '../../common/text/line-matching.mjs'
const modelRegistry = new Map()

function stripFileUri(value = '') {
  const raw = String(value || '').trim()
  if (!/^file:/i.test(raw)) return raw
  try {
    const parsed = new URL(raw)
    let pathname = decodeURIComponent(parsed.pathname || '')
    if (/^\/[A-Za-z]:/.test(pathname)) pathname = pathname.slice(1)
    return pathname
  } catch {
    return raw
  }
}

function normalizeWindowsDrive(pathname = '') {
  return String(pathname || '').replace(/^([a-z]):/, (_, drive) => `${drive.toUpperCase()}:`)
}

export function normalizeEditorProjectFolder(projectFolder = '') {
  return normalizeWindowsDrive(
    stripFileUri(projectFolder)
      .replace(/\\/g, '/')
      .replace(/\/+$/, '')
      .trim(),
  )
}

export function normalizeEditorFilePath(filePath = '') {
  let normalized = stripFileUri(filePath)
    .replace(/\\/g, '/')
    .replace(/^\.\/+/, '')
    .trim()
  if (/^\/[A-Za-z]:/.test(normalized)) {
    normalized = normalized.slice(1)
  }
  return normalizeWindowsDrive(normalized)
}

export function resolveWorkspaceRelativeFilePath(projectFolder = '', filePath = '') {
  const normalizedProjectFolder = normalizeEditorProjectFolder(projectFolder)
  const normalizedFilePath = normalizeEditorFilePath(filePath)
  if (!normalizedFilePath) return ''
  if (!normalizedProjectFolder) return normalizedFilePath.replace(/^\/+/, '')
  if (normalizedFilePath === normalizedProjectFolder) return ''
  const projectPrefix = `${normalizedProjectFolder}/`
  if (normalizedFilePath.startsWith(projectPrefix)) {
    return normalizedFilePath.slice(projectPrefix.length)
  }
  return normalizedFilePath.replace(/^\/+/, '')
}

export function buildWorkspaceAbsoluteFilePath(projectFolder = '', filePath = '') {
  const normalizedProjectFolder = normalizeEditorProjectFolder(projectFolder)
  const normalizedFilePath = resolveWorkspaceRelativeFilePath(normalizedProjectFolder, filePath)
  if (!normalizedProjectFolder || !normalizedFilePath) return ''
  return normalizeWindowsDrive(`${normalizedProjectFolder}/${normalizedFilePath}`.replace(/\/{2,}/g, '/'))
}

function ensureAbsoluteFilePathPrefix(pathname = '') {
  if (!pathname) return '/'
  if (/^[A-Za-z]:/.test(pathname)) return `/${pathname}`
  return pathname.startsWith('/') ? pathname : `/${pathname}`
}

export function buildCanonicalFileUri(projectFolder = '', filePath = '') {
  const absolutePath = buildWorkspaceAbsoluteFilePath(projectFolder, filePath)
  if (!absolutePath) return ''
  return encodeURI(`file://${ensureAbsoluteFilePathPrefix(absolutePath)}`)
}

function normalizeLanguage(language = '') {
  return String(language || '').trim().toLowerCase() || 'plaintext'
}

function readModelValue(model) {
  if (model && typeof model.getValue === 'function') {
    return String(model.getValue() || '')
  }
  if (model && typeof model.value === 'string') {
    return String(model.value)
  }
  return ''
}

function writeModelValue(model, content) {
  if (!model || typeof model.setValue !== 'function') return
  const nextContent = String(content ?? '')
  if (readModelValue(model) === nextContent) return
  model.setValue(nextContent)
}

function safeDisposeModel(model) {
  if (!model || typeof model.dispose !== 'function') return
  try {
    model.dispose()
  } catch {
    // Best-effort cleanup only.
  }
}

function createEntry({ projectFolder, filePath, uri, language }) {
  return {
    projectFolder: normalizeEditorProjectFolder(projectFolder),
    filePath: resolveWorkspaceRelativeFilePath(projectFolder, filePath),
    uri: String(uri || '').trim(),
    language: normalizeLanguage(language),
    savedContent: '',
    currentContent: '',
    // Monaco may normalize mixed line endings when it loads text. The model value it produced from the
    // saved content is still unmodified, so it must not count as an edit or be saved over the file.
    cleanModelValue: null,
    model: null,
  }
}

export function ensureModelRegistryEntry({ projectFolder, filePath, uri, language }) {
  const normalizedUri = String(uri || '').trim()
  if (!normalizedUri) return null
  const existingEntry = modelRegistry.get(normalizedUri)
  if (existingEntry) {
    if (projectFolder) existingEntry.projectFolder = normalizeEditorProjectFolder(projectFolder)
    if (filePath) existingEntry.filePath = resolveWorkspaceRelativeFilePath(existingEntry.projectFolder || projectFolder, filePath)
    if (language) existingEntry.language = normalizeLanguage(language)
    return existingEntry
  }
  const nextEntry = createEntry({ projectFolder, filePath, uri: normalizedUri, language })
  modelRegistry.set(normalizedUri, nextEntry)
  return nextEntry
}

export function getModelRegistryEntry(uri = '') {
  return modelRegistry.get(String(uri || '').trim()) || null
}

export function setModelRegistryModel(uri = '', model = null) {
  const entry = getModelRegistryEntry(uri)
  if (!entry) return null
  let wasClean
  try { wasClean = !isModelRegistryDirty(entry.uri) } catch { wasClean = entry.currentContent === entry.savedContent }
  entry.model = model || null
  if (entry.model) {
    entry.currentContent = readModelValue(entry.model)
    entry.cleanModelValue = wasClean ? entry.currentContent : null
  }
  return entry
}

export function readModelRegistryContent(uri = '') {
  const entry = getModelRegistryEntry(uri)
  if (!entry) return ''
  return entry.model ? readModelValue(entry.model) : String(entry.currentContent || '')
}

/**
 * The text to write to disk. Monaco gives a file with mixed line endings one ending; lines the user left
 * alone get theirs back, unless the user chose another ending for the file.
 */
export function readModelRegistrySaveContent(uri = '') {
  const content = readModelRegistryContent(uri)
  const entry = getModelRegistryEntry(uri)
  if (!entry?.model || entry.cleanModelValue === null) return content
  if (content.includes('\r\n') !== entry.cleanModelValue.includes('\r\n')) return content
  return restoreLineEndings(entry.savedContent, content)
}

export function setModelRegistryContent(uri = '', content = '') {
  const entry = getModelRegistryEntry(uri)
  if (!entry) return ''
  const nextContent = String(content ?? '')
  if (entry.model) {
    writeModelValue(entry.model, nextContent)
    entry.currentContent = readModelValue(entry.model)
    if (nextContent === entry.savedContent) entry.cleanModelValue = entry.currentContent
  } else {
    entry.currentContent = nextContent
  }
  return entry.currentContent
}

// `modelContent` is the editor's text these bytes were saved from, when its line endings differ.
export function setModelRegistrySavedContent(uri = '', content = '', modelContent = content) {
  const entry = getModelRegistryEntry(uri)
  if (!entry) return ''
  entry.savedContent = String(content ?? '')
  entry.cleanModelValue = modelContent === content ? null : String(modelContent)
  return entry.savedContent
}

export function syncModelRegistryLanguage(uri = '', language = '') {
  const entry = getModelRegistryEntry(uri)
  if (!entry) return null
  entry.language = normalizeLanguage(language)
  return entry
}

export function isModelRegistryDirty(uri = '') {
  const entry = getModelRegistryEntry(uri)
  if (!entry) return false
  const current = readModelRegistryContent(uri)
  if (current === String(entry.savedContent || '')) return false
  return entry.cleanModelValue === null || current !== entry.cleanModelValue
}

export function removeModelRegistryEntry(uri = '') {
  const normalizedUri = String(uri || '').trim()
  if (!normalizedUri) return false
  const entry = modelRegistry.get(normalizedUri)
  if (!entry) return false
  safeDisposeModel(entry.model)
  modelRegistry.delete(normalizedUri)
  return true
}

export function clearModelRegistry() {
  for (const entry of modelRegistry.values()) {
    safeDisposeModel(entry.model)
  }
  modelRegistry.clear()
}

export function getModelRegistrySnapshot() {
  return Array.from(modelRegistry.values()).map((entry) => ({
    uri: entry.uri,
    filePath: entry.filePath,
    projectFolder: entry.projectFolder,
    language: entry.language,
    savedContent: String(entry.savedContent || ''),
    currentContent: readModelRegistryContent(entry.uri),
    dirty: isModelRegistryDirty(entry.uri),
    hasModel: !!entry.model,
  }))
}
