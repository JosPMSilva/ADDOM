import { formatBackgroundCommandDisplay } from '../background-command-display.mjs'

function normalizeIdentity(value = '') {
  return String(value || '').replace(/\s+/g, ' ').trim()
}

function asObject(value = null) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  return value
}

function tryParseJsonObject(value = '') {
  const text = String(value || '').trim()
  if (!text || (text[0] !== '{' && text[0] !== '[')) return null
  try {
    const parsed = JSON.parse(text)
    return asObject(parsed)
  } catch {
    return null
  }
}

function unescapeJsonString(value = '') {
  return String(value || '')
    .replace(/\\u([0-9a-fA-F]{4})/g, (_, hex) => String.fromCharCode(Number.parseInt(hex, 16)))
    .replace(/\\(["\\/bfnrt])/g, (_, ch) => {
      if (ch === 'b') return '\b'
      if (ch === 'f') return '\f'
      if (ch === 'n') return '\n'
      if (ch === 'r') return '\r'
      if (ch === 't') return '\t'
      return ch
    })
}

/**
 * A saved tool detail can be cut in the middle of its JSON (large diffs). Recover identity fields
 * with a regex scrape when JSON.parse fails.
 */
function scrapeIdentityFromTruncatedJson(detail = '', toolKind = '') {
  const text = String(detail || '')
  if (!text.includes('{')) return ''
  const kind = String(toolKind || '').trim().toLowerCase()
  const readField = (...keys) => {
    for (const key of keys) {
      const match = text.match(new RegExp(`"${key}"\\s*:\\s*"((?:\\\\.|[^"\\\\])*)"`))
      if (!match) continue
      const value = normalizeIdentity(unescapeJsonString(match[1]))
      if (value) return value
    }
    return ''
  }
  // A managed plan write names the copy it saved in the project, and the plan itself when it saved none.
  const savedCopy = text.match(/"savedCopyPath"\s*:\s*"((?:\\.|[^"\\])*)"/)
  if (savedCopy) return normalizeIdentity(unescapeJsonString(savedCopy[1])) || 'Plan.md'
  const pathLike = readField('projectCopyPath', 'path', 'filePath', 'file_path', 'targetFile', 'target_file', 'relativePath', 'relative_path', 'attachment_name')
  const searchLike = readField('pattern', 'query', 'url', 'glob', 'globPattern')
  const commandLike = readField('command', 'script', 'job_id')
  if (kind === 'conversation_read' || kind === 'tool_lookup') return ''
  if (kind === 'conversation_search' || kind === 'web_search') return searchLike
  if (kind === 'search' || kind === 'web') {
    if (searchLike) return searchLike
    if (pathLike) {
      const base = pathLike.replace(/\\/g, '/').split('/').filter(Boolean).pop()
      return base || pathLike
    }
    return commandLike
  }
  if (kind === 'command') return commandLike || pathLike || searchLike
  if (kind.startsWith('file_')) return pathLike || searchLike || commandLike
  return pathLike || commandLike || searchLike
}

function readIdentityCandidate(source = null, toolKind = '') {
  const row = asObject(source)
  if (!row) return ''
  const kind = String(toolKind || '').trim().toLowerCase()
  if (kind === 'file_rename' && (row.old_path || row.new_path)) {
    return `${normalizeIdentity(row.old_path)} → ${normalizeIdentity(row.new_path)}`
  }
  if (kind === 'git_commit') {
    return normalizeIdentity(String(row.message_preview || row.message || '').split(/\r?\n/)[0])
  }
  if (typeof row.savedCopyPath === 'string') return normalizeIdentity(row.savedCopyPath) || 'Plan.md'
  if (row.job_id && row.program) {
    const display = formatBackgroundCommandDisplay(row)
    if (display) return `${display} (${normalizeIdentity(row.job_id)})`
  }
  const patchTargets = Array.isArray(row.targetPaths)
    ? row.targetPaths.map((entry) => normalizeIdentity(entry)).filter(Boolean)
    : []
  const pathLike = normalizeIdentity(
    row.projectCopyPath
    || row.path
    || row.filePath
    || row.file_path
    || row.targetFile
    || row.target_file
    || row.relativePath
    || row.relative_path
    // An attached file read through read_source is named by the file the user attached.
    || row.attachment_name
    || (patchTargets.length === 1 ? patchTargets[0] : '')
    || '',
  )
  const searchLike = normalizeIdentity(
    row.pattern
    || row.query
    || row.url
    || row.glob
    || row.globPattern
    || '',
  )
  // A submitted terminal write is a command; literal input (prompt answers,
  // secrets) is never used as the identity.
  const submittedTerminalCommand = (
    row.submit === true && typeof row.sessionId === 'string'
      ? (typeof row.data === 'string' ? row.data : String(row.data_preview || ''))
      : ''
  )
  const commandLike = normalizeIdentity(row.command || row.script || row.job_id || submittedTerminalCommand || '')

  if (kind === 'conversation_read' || kind === 'tool_lookup') return ''
  if (kind === 'conversation_search' || kind === 'web_search') return searchLike
  if (kind === 'search' || kind === 'web') {
    if (searchLike) return searchLike
    // Empty-pattern listing/search: prefer folder basename over absolute path.
    if (pathLike) {
      const base = pathLike.replace(/\\/g, '/').split('/').filter(Boolean).pop()
      return base || pathLike
    }
    return commandLike
  }
  if (kind === 'command') {
    // A terminal session row names a command only when it submits one; a wait's
    // pattern or text is not a command and leaves the row to its action label.
    if (typeof row.sessionId === 'string') return commandLike
    return commandLike || pathLike || searchLike
  }
  if (kind.startsWith('file_')) {
    return pathLike || searchLike || commandLike
  }
  return pathLike || commandLike || searchLike
}

/**
 * Extract the short identity a step row shows (path, query or command) from tool args or success
 * payloads. Returns '' when nothing useful is present.
 */
export function extractToolIdentityDetail({
  toolInput = null,
  detail = '',
  output = null,
  toolKind = '',
} = {}) {
  const kind = String(toolKind || '').trim().toLowerCase()
  const input = asObject(toolInput)
  const inputArgs = asObject(input?.args) || input
  const fromInput = readIdentityCandidate(inputArgs, kind)
  if (fromInput) return fromInput

  const parsedDetail = tryParseJsonObject(detail)
  const detailSuccess = asObject(parsedDetail?.success) || parsedDetail
  const fromDetail = readIdentityCandidate(detailSuccess, kind)
    || readIdentityCandidate(asObject(parsedDetail?.args), kind)
  if (fromDetail) return fromDetail

  const outputObject = asObject(output) || tryParseJsonObject(output)
  const outputSuccess = asObject(outputObject?.success) || outputObject
  const fromOutput = readIdentityCandidate(outputSuccess, kind)
    || readIdentityCandidate(asObject(outputObject?.args), kind)
  if (fromOutput) return fromOutput

  const scraped = scrapeIdentityFromTruncatedJson(detail, kind)
    || scrapeIdentityFromTruncatedJson(
      typeof output === 'string' ? output : '',
      kind,
    )
  if (scraped) return scraped

  return ''
}

export function isPlaceholderToolInputDetail(detail = '') {
  const text = normalizeIdentity(detail)
  if (!text) return true
  if (/^approvalId\s*:/i.test(text)) return true
  if (/^collecting provider tool input/i.test(text)) return true
  if (/^running tool$/i.test(text)) return true
  if (/^provider tool (input|running|output):/i.test(text)) return true
  return false
}

export function stripInternalApprovalDetail(value = '') {
  return String(value || '').split('\n').filter((line) => !/^\s*approvalId\s*:/i.test(line)).join('\n').trim()
}

export function resolveToolDisplayPath(value = '') {
  const raw = String(value || '').trim()
  const normalized = raw.replaceAll('\\', '/')
  const attachment = normalized.match(/(?:^|\/)attachment-agent-mirrors\/projects\/[^/]+\/threads\/[^/]+\/files\/att_\d+_[a-f0-9-]+_(.+)$/i)
  if (attachment) return attachment[1]
  return /(?:^|\/)managed-plans\/[a-f0-9]{24}-[a-f0-9]{24}\/[a-z0-9_.-]+\.md$/i.test(normalized)
    ? 'Plan.md'
    : raw
}
