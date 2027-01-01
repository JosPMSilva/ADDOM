import { normalizeComposerRoleTargets } from '../../../common/chat/composer-role-targets.mjs'
import { assessComposerDraft } from '../../../common/chat/composer-draft-limits.mjs'

export function splitComposerRoleMentions(value = '', targets = []) {
  return { roles: normalizeComposerRoleTargets(targets).map((target) => target.name), text: String(value) }
}

export function resolveComposerReferenceQuery(text, start, end = start) {
  if (start !== end) return null
  const before = String(text).slice(0, start)
  const match = before.match(/(?:^|\s)@([^@\s{}]*)$/)
  return match ? { query: match[1], start: start - match[1].length - 1, end: start } : null
}

/**
 * "src/a.js:10-20" or "src/a.js:10" in a picker query: the path, and the lines when a first one is typed.
 * Lines that cannot be, as in ":0-5" or ":-5", are `invalid`: they never stand for the whole file.
 */
export function splitReferenceLines(query = '') {
  const match = String(query).match(/^(.+?):(\d*)(?:-(\d*))?$/)
  if (!match) return { path: String(query), lines: null }
  const startLine = Number(match[2]) || 0
  if (!startLine && (match[2] || match[3] !== undefined)) return { path: match[1], lines: null, invalid: true }
  return { path: match[1], lines: startLine ? { startLine, endLine: Math.max(startLine, Number(match[3]) || startLine) } : null }
}

/** `src/a.js` with lines 10 to 20 → `src/a.js:10-20`; one line → `src/a.js:10`. */
export function referenceWithLines(filePath = '', lines = null) {
  if (!lines) return filePath
  return `${filePath}:${lines.startLine}${lines.endLine > lines.startLine ? `-${lines.endLine}` : ''}`
}

/** The project's other chats whose title has the query, the latest first. */
export function matchReferenceChats(threads = [], query = '', currentThreadId = '', limit = 5) {
  const needle = String(query).toLowerCase()
  return (Array.isArray(threads) ? threads : [])
    .filter((thread) => thread?.id && thread.id !== currentThreadId && !thread.archived && thread.hasPrompt !== false
      && String(thread.title || '').toLowerCase().includes(needle))
    .sort((a, b) => (Number(b.lastEventAt || b.updatedAt) || 0) - (Number(a.lastEventAt || a.updatedAt) || 0))
    .slice(0, limit)
}

/** The draft with the chosen file's path where its "@" text was, and the caret after it and its space. */
export function insertComposerReference(text = '', query, filePath = '') {
  const after = String(text).slice(query.end)
  const before = `${String(text).slice(0, query.start)}${filePath}${/^[ .,;:!?)\]}]/.test(after) ? '' : ' '}`
  return { text: before + after, caret: before.length + Number(after.startsWith(' ')) }
}

export function composerDraftSizeWarning(text = '', contextWindowTokens = 0) {
  const assessment = assessComposerDraft(text, contextWindowTokens)
  const { estimatedTokens } = assessment
  const limit = Math.max(0, Number(contextWindowTokens) || 0)
  return { ...assessment, visible: assessment.blocked || estimatedTokens >= (limit ? Math.max(8192, limit * 0.1) : 32768) }
}

export function isSensitiveComposerFilePath(filePath = '') {
  const parts = String(filePath).replace(/\\/g, '/').toLowerCase().split('/')
  return parts.some(
    (name) =>
      (name.startsWith('.') && name !== '.' && name !== '..') ||
      /(^|[._-])(secrets?|credentials?|tokens?|keys?|api[_-]?keys?|private[_-]?keys?|client[_-]?secrets?|secret[_-]?keys?)([._-]|$)/.test(
        name,
      ) ||
      /^id_(rsa|dsa|ecdsa|ed25519)([._-]|$)/.test(name) ||
      /\.(pem|key|p12|pfx|jks|keystore)$/.test(name) ||
      /^(service[_-]?account|firebase[_-]?adminsdk)([._-]|$)/.test(name),
  )
}

export async function attachComposerProjectFile({
  api,
  projectFolder,
  filePath,
  lines = null,
  onAttachFiles,
  confirmSensitiveFile,
  isCurrent = () => true,
  isCompletionCurrent = isCurrent,
}) {
  if (!isCurrent()) return []
  if (isSensitiveComposerFilePath(filePath)) {
    if (typeof confirmSensitiveFile !== 'function' || !(await confirmSensitiveFile(filePath))) return []
  }
  if (!isCurrent()) return []
  const result = await (lines ? api.readAttachment(projectFolder, filePath, lines) : api.readAttachment(projectFolder, filePath))
  if (!isCurrent()) return []
  if (!result?.ok) throw new Error(result?.error || 'file_read_failed')
  const bytes = Uint8Array.from(atob(result.base64), (character) => character.charCodeAt(0))
  const rows = await onAttachFiles([new File([bytes], lines ? `${filePath} L${referenceWithLines('', lines).slice(1)}` : filePath, { type: result.mediaType })])
  if (!isCompletionCurrent()) return []
  if (!Array.isArray(rows) || !rows.length) throw new Error('file_attach_failed')
  return rows
}
