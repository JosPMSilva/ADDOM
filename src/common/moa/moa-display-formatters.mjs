function normalizeText(value = '') {
  return String(value ?? '').trim()
}

const ACRONYM_WORDS = new Set(['ai', 'api', 'css', 'db', 'html', 'js', 'json', 'llm', 'qa', 'seo', 'sql', 'ts', 'ui', 'url', 'ux'])

function formatWord(word = '') {
  const normalized = normalizeText(word)
  if (!normalized) return ''
  if (ACRONYM_WORDS.has(normalized.toLowerCase())) return normalized.toUpperCase()
  return normalized.charAt(0).toUpperCase() + normalized.slice(1).toLowerCase()
}

function humanizeMoaToken(value = '', fallback = '') {
  const normalized = normalizeText(value)
  if (!normalized) return fallback
  return normalized
    .split(/[_\-\s]+/)
    .filter(Boolean)
    .map(formatWord)
    .join(' ')
}

function extractCompactIdSuffix(value = '') {
  const normalized = normalizeText(value)
  if (!normalized) return ''
  const chunks = normalized.split(/[_-]+/).filter(Boolean)
  const suffix = normalizeText(chunks[chunks.length - 1] || '')
  return suffix || normalized
}

function looksLikeGeneratedRoleId(value = '') {
  const normalized = normalizeText(value).toLowerCase()
  if (!normalized.startsWith('role_') && !normalized.startsWith('role-')) return false
  const suffix = normalized.slice(5)
  return /\d/.test(suffix) || /[a-f0-9]{6,}/i.test(suffix)
}

export function formatMoaRoleLabel({ role = '', roleId = '', fallback = 'Agent' } = {}) {
  const roleLabel = normalizeText(role)
  if (roleLabel && !looksLikeGeneratedRoleId(roleLabel)) return roleLabel

  const idLabel = normalizeText(roleId || role)
  if (!idLabel) return fallback

  if (looksLikeGeneratedRoleId(idLabel)) {
    const suffix = extractCompactIdSuffix(idLabel)
    const fallbackLabel = fallback || 'Agent'
    return suffix ? `${fallbackLabel} ${suffix}` : fallbackLabel
  }

  const withoutPrefix = idLabel.replace(/^role[_-]?/i, '')
  return humanizeMoaToken(withoutPrefix, fallback) || fallback
}

export function summarizeMoaRoleLabels(entries = [], { maxVisible = 3, fallback = '' } = {}) {
  const source = Array.isArray(entries) ? entries : []
  const labels = []
  const seen = new Set()

  for (const entry of source) {
    const label = typeof entry === 'string'
      ? formatMoaRoleLabel({ role: entry, roleId: entry, fallback: '' })
      : formatMoaRoleLabel({
          role: entry?.role,
          roleId: entry?.roleId,
          fallback: '',
        })
    if (!label) continue
    const dedupeKey = label.toLowerCase()
    if (seen.has(dedupeKey)) continue
    seen.add(dedupeKey)
    labels.push(label)
  }

  if (labels.length === 0) return fallback
  if (labels.length <= maxVisible) return labels.join(', ')
  return `${labels.slice(0, maxVisible).join(', ')} +${labels.length - maxVisible} more`
}

// The one reasoning effort every helper ran at, or '' when they differ or none was set.
export function summarizeMoaReasoningEffort(results = []) {
  const values = (Array.isArray(results) ? results : [])
    .map((entry) => normalizeText(entry?.reasoningEffort).toLowerCase())
  if (values.some((effort) => !effort || effort === 'provider_default')) return ''
  const efforts = new Set(values)
  return efforts.size === 1 ? [...efforts][0] : ''
}

export function parseMoaStructuredOutput(value = '') {
  const source = normalizeText(value).replace(/^```(?:json)?\s*\n([\s\S]*?)\n```$/i, '$1').trim()
  if (!source) return null
  try {
    const parsed = JSON.parse(source)
    return parsed && typeof parsed === 'object' ? parsed : null
  } catch {
    if (/^[{[]/.test(source)) return null
    // Some provider CLIs prepend a short commentary sentence to an otherwise valid
    // contract. Recover only a complete JSON object that consumes the remaining suffix;
    // never guess at or repair an arbitrary partial payload here.
    for (let index = source.indexOf('{'); index >= 0; index = source.indexOf('{', index + 1)) {
      try {
        const parsed = JSON.parse(source.slice(index))
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed
      } catch {
        // Try the next possible object boundary.
      }
    }
    return null
  }
}

// Recovers findings reports in saved chats, for display only. Code examples can contain unescaped
// quotes; preserve their text rather than repairing JSON or treating it as valid data. Unknown
// fields and incomplete rows fall back to the original response.
function parseCompactFindingsContract(source = '') {
  const envelope = String(source).match(/^\{\s*"summary"\s*:\s*"([\s\S]*?)"\s*,\s*"findings"\s*:\s*\[([\s\S]*)\]\s*\}$/)
  if (!envelope) return null
  const rows = envelope[2]
  const pattern = /\{\s*"severity"\s*:\s*"([\s\S]*?)"\s*,\s*"file"\s*:\s*"([\s\S]*?)"\s*,\s*"issue"\s*:\s*"([\s\S]*?)"\s*,\s*"evidence"\s*:\s*"([\s\S]*?)"\s*,\s*"suggestion"\s*:\s*"([\s\S]*?)"\s*\}/g
  const findings = []
  let consumed = 0
  for (const match of rows.matchAll(pattern)) {
    if (!(findings.length ? /^\s*,\s*$/ : /^\s*$/).test(rows.slice(consumed, match.index))) return null
    if (match.slice(1).some(value => /"\s*,\s*"[a-zA-Z_][a-zA-Z0-9_]*"\s*:/.test(value))) return null
    // Invalid envelopes give no reliable escape semantics: a literal Windows
    // backslash can resemble a JSON TAB or form-feed escape. Keep field text.
    const values = match.slice(1)
    findings.push(Object.fromEntries(['severity', 'file', 'issue', 'evidence', 'suggestion'].map((key, index) => [key, values[index]])))
    consumed = match.index + match[0].length
  }
  if (!findings.length || rows.slice(consumed).trim()) return null
  return { summary: envelope[1], findings }
}

/** Formats only complete findings reports in saved chats and keeps data it does not know. */
export function formatLegacyMoaFindingsReport(value = '', { label = englishLabel } = {}) {
  const source = String(value ?? '')
  const parsed = parseMoaStructuredOutput(source) || parseCompactFindingsContract(source.trim())
  if (!parsed || !Array.isArray(parsed.findings)) return source
  if (Object.keys(parsed).some(key => !['summary', 'message', 'findings'].includes(key))) return source
  if (['summary', 'message'].some(key => key in parsed && typeof parsed[key] !== 'string')) return source
  const fields = ['severity', 'file', 'path', 'issue', 'title', 'description', 'evidence', 'suggestion']
  if (parsed.findings.some(row => !row || typeof row !== 'object' || Array.isArray(row)
    || Object.keys(row).some(key => !fields.includes(key) || typeof row[key] !== 'string'))) return source
  return buildFindingsMarkdown(parsed, label) || source
}

function decodeLooseStructuredString(value = '') {
  return String(value || '')
    .replace(/\\"/g, '"')
    .replace(/\\n/g, '\n')
    .replace(/\\r/g, '\r')
    .replace(/\\t/g, '\t')
    .replace(/\\\\/g, '\\')
    .trim()
}

function finalizeLooseField(target, fieldName = '', parts = []) {
  if (!target || !fieldName) return
  let raw = Array.isArray(parts) ? parts.join('\n').trim() : ''
  if (!raw) return
  raw = raw.replace(/,\s*$/, '').trim()
  if (raw.startsWith('"')) raw = raw.slice(1)
  if (raw.endsWith('"')) raw = raw.slice(0, -1)
  target[fieldName] = decodeLooseStructuredString(raw)
}

function parseLooseFindingsContract(value = '') {
  const source = String(value || '').trim()
  if (!source || !/"summary"\s*:/.test(source) || !/"findings"\s*:/.test(source)) return null

  const lines = source.split(/\r?\n/)
  let summary = ''
  const findings = []
  let inFindings = false
  let currentFinding = null
  let openFieldTarget = null
  let openFieldName = ''
  let openFieldParts = []

  const closeOpenField = () => {
    if (!openFieldTarget || !openFieldName) return
    finalizeLooseField(openFieldTarget, openFieldName, openFieldParts)
    openFieldTarget = null
    openFieldName = ''
    openFieldParts = []
  }

  const beginField = (target, fieldName, initialValue) => {
    openFieldTarget = target
    openFieldName = fieldName
    openFieldParts = [String(initialValue || '').trim()]
  }

  for (const line of lines) {
    const trimmed = String(line || '').trim()
    if (!trimmed) {
      if (openFieldTarget) openFieldParts.push('')
      continue
    }

    const keyMatch = trimmed.match(/^"([a-zA-Z_][a-zA-Z0-9_]*)"\s*:\s*(.*)$/)
    const isObjectBoundary = trimmed === '{' || trimmed === '}' || trimmed === '},'

    if (openFieldTarget && (keyMatch || isObjectBoundary)) {
      closeOpenField()
    }

    if (!inFindings) {
      if (!summary && keyMatch?.[1] === 'summary') {
        let summaryValue = String(keyMatch[2] || '').trim()
        summaryValue = summaryValue.replace(/,\s*$/, '').trim()
        if (summaryValue.startsWith('"')) summaryValue = summaryValue.slice(1)
        if (summaryValue.endsWith('"')) summaryValue = summaryValue.slice(0, -1)
        summary = decodeLooseStructuredString(summaryValue)
        continue
      }
      if (/^"findings"\s*:\s*\[$/.test(trimmed)) {
        inFindings = true
      }
      continue
    }

    if (!currentFinding) {
      if (trimmed === '{') currentFinding = {}
      if (trimmed === ']') break
      continue
    }

    if (trimmed === '}' || trimmed === '},') {
      closeOpenField()
      if (Object.keys(currentFinding).length > 0) findings.push(currentFinding)
      currentFinding = null
      continue
    }

    if (keyMatch) {
      beginField(currentFinding, keyMatch[1], keyMatch[2])
      continue
    }

    if (openFieldTarget) {
      openFieldParts.push(line)
    }
  }

  closeOpenField()
  if (currentFinding && Object.keys(currentFinding).length > 0) findings.push(currentFinding)
  if (!summary && findings.length === 0) return null
  return {
    ...(summary ? { summary } : {}),
    findings,
  }
}

function markdownInlineCode(value = '') {
  const text = normalizeText(value)
  if (!text) return ''
  return `\`${text.replace(/`/g, '\\`')}\``
}

// Section and field names are UI words: the renderer passes a translator, main keeps English.
const englishLabel = (_key, fallback) => fallback
const LEVEL_TOKENS = new Set(['info', 'low', 'medium', 'high', 'critical'])
const CHANGE_TOKENS = new Set(['create', 'update', 'delete', 'rename'])

function tokenLabel(label, group, known, value, fallback) {
  const token = normalizeText(value).toLowerCase()
  const humanized = humanizeMoaToken(value, fallback)
  return known.has(token) ? label(`${group}.${token}`, humanized) : humanized
}

function pushMarkdownSection(lines, title, bodyLines = []) {
  const content = (Array.isArray(bodyLines) ? bodyLines : [])
    .map((line) => String(line ?? ''))
    .filter((line) => line.trim().length > 0)
  if (content.length === 0) return
  if (lines.length > 0) lines.push('')
  lines.push(`## ${title}`)
  lines.push(...content)
}

function pushMarkdownBlock(lines, label, value, { code = false } = {}) {
  const text = normalizeText(value)
  if (!text) return
  if (code || text.includes('\n')) {
    lines.push(`- ${label}:`)
    lines.push('```text')
    lines.push(text)
    lines.push('```')
    return
  }
  lines.push(`- ${label}: ${text}`)
}

function buildFindingsMarkdown(payload = {}, label = englishLabel) {
  const summary = normalizeText(payload.summary || payload.message)
  const findings = Array.isArray(payload.findings) ? payload.findings : []
  const lines = []

  if (summary) lines.push(summary)

  if (findings.length > 0) {
    const findingLines = []
    findings.forEach((row, index) => {
      const severity = tokenLabel(label, 'level', LEVEL_TOKENS, row?.severity || 'info', 'Info')
      const issue = normalizeText(row?.issue || row?.title || row?.description) || label('finding', 'Finding')
      const file = normalizeText(row?.file || row?.path)
      findingLines.push(`${index + 1}. **${severity}**: ${issue}`)
      if (file) findingLines.push(`   - ${label('file', 'File')}: ${markdownInlineCode(file)}`)
      if (normalizeText(row?.evidence)) findingLines.push(`   - ${label('evidence', 'Evidence')}: ${normalizeText(row.evidence)}`)
      if (normalizeText(row?.suggestion)) {
        const suggestion = normalizeText(row.suggestion)
        if (suggestion.includes('\n')) {
          findingLines.push(`   - ${label('suggestion', 'Suggestion')}:`)
          findingLines.push('     ```text')
          suggestion.split('\n').forEach((line) => findingLines.push(`     ${line}`))
          findingLines.push('     ```')
        } else {
          findingLines.push(`   - ${label('suggestion', 'Suggestion')}: ${suggestion}`)
        }
      }
      if (index < findings.length - 1) findingLines.push('')
    })
    pushMarkdownSection(lines, label('findings', 'Findings'), findingLines)
  }

  return lines.join('\n').trim()
}

function buildRecommendationsMarkdown(payload = {}, label = englishLabel) {
  const summary = normalizeText(payload.summary || payload.message)
  const recommendations = Array.isArray(payload.recommendations) ? payload.recommendations : []
  const lines = []

  if (summary) lines.push(summary)
  if (recommendations.length > 0) {
    const body = []
    recommendations.forEach((row, index) => {
      const priority = tokenLabel(label, 'level', LEVEL_TOKENS, row?.priority || 'medium', 'Medium')
      const title = normalizeText(row?.title || row?.recommendation)
        || label('recommendationNumber', `Recommendation ${index + 1}`, { number: index + 1 })
      body.push(`${index + 1}. **${title}**`)
      body.push(`   - ${label('priority', 'Priority')}: ${priority}`)
      if (normalizeText(row?.file)) body.push(`   - ${label('file', 'File')}: ${markdownInlineCode(row.file)}`)
      if (normalizeText(row?.rationale)) body.push(`   - ${label('rationale', 'Rationale')}: ${normalizeText(row.rationale)}`)
      if (index < recommendations.length - 1) body.push('')
    })
    pushMarkdownSection(lines, label('recommendations', 'Recommendations'), body)
  }

  return lines.join('\n').trim()
}

function buildStagedChangesMarkdown(payload = {}, label = englishLabel) {
  const summary = normalizeText(payload.summary || payload.message)
  const stagedChanges = Array.isArray(payload.stagedChanges || payload.staged_changes)
    ? (payload.stagedChanges || payload.staged_changes)
    : []
  const lines = []

  if (summary) lines.push(summary)
  if (stagedChanges.length > 0) {
    const body = stagedChanges.map((row, index) => {
      const filePath = normalizeText(row?.filePath || row?.file_path)
        || label('changeNumber', `Change ${index + 1}`, { number: index + 1 })
      const changeType = tokenLabel(label, 'changeType', CHANGE_TOKENS, row?.changeType || row?.change_type || 'update', 'Update')
      const rationale = normalizeText(row?.rationale)
      return [
        `${index + 1}. **${filePath}**`,
        `   - ${label('change', 'Change')}: ${changeType}`,
        rationale ? `   - ${label('rationale', 'Rationale')}: ${rationale}` : '',
      ].filter(Boolean).join('\n')
    })
    pushMarkdownSection(lines, label('stagedChanges', 'Staged Changes'), body)
  }

  return lines.join('\n\n').trim()
}

function buildScorecardMarkdown(payload = {}, label = englishLabel) {
  const summary = normalizeText(payload.summary || payload.message)
  const scorecard = Array.isArray(payload.scorecard) ? payload.scorecard : []
  const lines = []

  if (summary) lines.push(summary)
  if (scorecard.length > 0) {
    const body = scorecard.map((row, index) => {
      const name = normalizeText(row?.label) || label('scoreNumber', `Score ${index + 1}`, { number: index + 1 })
      const score = Number(row?.score)
      const rationale = normalizeText(row?.rationale)
      return [
        `${index + 1}. **${name}**`,
        Number.isFinite(score) ? `   - ${label('score', 'Score')}: ${score}` : '',
        rationale ? `   - ${label('rationale', 'Rationale')}: ${rationale}` : '',
      ].filter(Boolean).join('\n')
    })
    pushMarkdownSection(lines, label('scorecard', 'Scorecard'), body)
  }

  return lines.join('\n\n').trim()
}

function buildStructuredContractMarkdown(parsed = null, contractType = '', rawFallback = '', label = englishLabel) {
  if (!parsed || typeof parsed !== 'object') return rawFallback
  if (normalizeText(parsed.reportMarkdown || parsed.displayOutput || parsed.markdown)) {
    return normalizeText(parsed.reportMarkdown || parsed.displayOutput || parsed.markdown)
  }
  if (contractType === 'recommendations' || Array.isArray(parsed.recommendations)) {
    return buildRecommendationsMarkdown(parsed, label) || rawFallback
  }
  if (contractType === 'staged_changes' || Array.isArray(parsed.stagedChanges) || Array.isArray(parsed.staged_changes)) {
    return buildStagedChangesMarkdown(parsed, label) || rawFallback
  }
  if (contractType === 'scorecard' || Array.isArray(parsed.scorecard)) {
    return buildScorecardMarkdown(parsed, label) || rawFallback
  }
  if (Array.isArray(parsed.findings) || normalizeText(parsed.summary || parsed.message)) {
    return buildFindingsMarkdown(parsed, label) || rawFallback
  }

  const lines = []
  pushMarkdownSection(lines, label('summary', 'Summary'), [normalizeText(parsed.summary || parsed.message)])
  Object.entries(parsed).forEach(([key, value]) => {
    if (key === 'summary' || key === 'message' || value == null) return
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
      pushMarkdownBlock(lines, humanizeMoaToken(key, key), String(value))
    }
  })
  return lines.join('\n').trim() || rawFallback
}

export function buildMoaAgentReportMarkdown({
  reportMarkdown = '',
  rawOutput = '',
  outputContractType = '',
  structuredOutput = null,
  label = englishLabel,
} = {}) {
  const explicit = normalizeText(reportMarkdown)
  const raw = String(rawOutput ?? '').trim()
  const contractType = normalizeText(outputContractType).toLowerCase()
  const normalizedStructured = structuredOutput && typeof structuredOutput === 'object'
    ? structuredOutput
    : null
  const explicitParsed = explicit ? parseMoaStructuredOutput(explicit) : null
  const rawParsed = raw ? parseMoaStructuredOutput(raw) : null
  const looseParsed = !normalizedStructured && !explicitParsed && !rawParsed
    ? parseCompactFindingsContract(explicit || raw) || parseLooseFindingsContract(explicit || raw)
    : null
  const parsed = normalizedStructured || explicitParsed || rawParsed || looseParsed

  if (parsed) {
    return buildStructuredContractMarkdown(parsed, contractType, explicit || raw, label)
  }
  if (explicit) return explicit
  return raw
}
