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

/** The draft with the chosen file's path where its "@" text was, and the caret after it. */
export function insertComposerReference(text = '', query, filePath = '') {
  const after = String(text).slice(query.end)
  const before = `${String(text).slice(0, query.start)}${filePath}${/^[\s.,;:!?)\]}]/.test(after) ? '' : ' '}`
  return { text: before + after, caret: before.length }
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
  const result = await api.readAttachment(projectFolder, filePath)
  if (!isCurrent()) return []
  if (!result?.ok) throw new Error(result?.error || 'file_read_failed')
  const bytes = Uint8Array.from(atob(result.base64), (character) => character.charCodeAt(0))
  const rows = await onAttachFiles([new File([bytes], filePath, { type: result.mediaType })])
  if (!isCompletionCurrent()) return []
  if (!Array.isArray(rows) || !rows.length) throw new Error('file_attach_failed')
  return rows
}
