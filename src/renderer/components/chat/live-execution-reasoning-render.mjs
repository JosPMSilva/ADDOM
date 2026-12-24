const STREAM_FILE_EXTENSION = '(?:js|mjs|cjs|ts|tsx|jsx|md|json|toml|css|scss|html)'
const STREAM_BROKEN_FILE_EXTENSION_RE = new RegExp(`\\b([A-Za-z]{2,})\\n+(\\.(?:${STREAM_FILE_EXTENSION}))\\b`, 'g')
const CODE_BLOCK_PLACEHOLDER_PREFIX = '__ADDOM_REASONING_CODE_BLOCK_'
const CODE_BLOCK_PLACEHOLDER_RE = /__ADDOM_REASONING_CODE_BLOCK_(\d+)__/g

function repairKnownStreamBrokenTokens(text = '') {
  return String(text || '')
    .replace(/\r\n?/g, '\n')
    .replace(/\b(Type)\n+(Script)\b/g, '$1$2')
    .replace(/\b(Java)\n+(Script)\b/g, '$1$2')
    .replace(/\b(Saa)\n+(S)\b/g, '$1$2')
    .replace(/\b(Node|Next|Express|React)\n+(\.js)\b/g, '$1$2')
    .replace(STREAM_BROKEN_FILE_EXTENSION_RE, '$1$2')
}

function repairStreamBrokenWordsInParagraph(text = '') {
  return String(text || '')
    .replace(/([.!?])([A-Z][a-z]+)/g, '$1 $2')
    // Insert missing sentence spaces, but never split file extensions (Next.js, index.mjs).
    .replace(/([a-z])([!?])([A-Za-z])/g, '$1$2 $3')
    .replace(/([a-z])(\.)(?![a-z]{1,8}\b)([A-Za-z])/g, '$1$2 $3')
    .replace(/([A-Za-z0-9])\n{1,}(\?)/g, '$1$2')
}

function repairStreamBrokenWords(text = '') {
  return repairKnownStreamBrokenTokens(text)
    .split('\n\n')
    .map((paragraph) => repairStreamBrokenWordsInParagraph(paragraph))
    .join('\n\n')
}

function normalizeReasoningCodeBlocks(text = '') {
  return String(text || '')
    .replace(/\r\n?/g, '\n')
    .replace(/(?<!`)```(?!`)[ \t]*([^`\n][^`\n]*?)[ \t]*```(?!`)/g, (_, rawContent) => {
      const content = String(rawContent || '').trim()
      if (!content) return ''
      const shouldBlockRender = /[{}[\]]/.test(content)
      if (!shouldBlockRender) {
        return `\`${content}\``
      }
      return `\n\n\`\`\`text\n${content}\n\`\`\`\n\n`
    })
    .replace(/(?<!`)``(?!`)\s*([\s\S]*?)\s*(?<!`)``(?!`)/g, (_, rawContent) => {
      const content = String(rawContent || '').trim()
      if (!content) return ''
      const shouldBlockRender = content.includes('\n')
        || /[{}[\]]/.test(content)
      if (!shouldBlockRender) {
        // A span holding a backtick needs the double delimiters (CommonMark drops one padding space).
        return content.includes('`') ? `\`\` ${content} \`\`` : `\`${content}\``
      }
      return `\n\n\`\`\`text\n${content}\n\`\`\`\n\n`
    })
    .replace(/(^|\n{2,})`{1,2}\s*([^`\n]*(?:[{[])[^`\n]*)\s*`{1,2}\s*(?=(\n{2,}|$|\*\*|[A-Z][A-Za-z]))/gi, (_, prefix, rawContent) => {
      const content = String(rawContent || '').trim()
      if (!content) return prefix
      return `${prefix}\`\`\`text\n${content}\n\`\`\`\n\n`
    })
}

function resolvePlaceholderPrefix(source) {
  let prefix = CODE_BLOCK_PLACEHOLDER_PREFIX
  let nonce = 0
  while (source.includes(prefix)) {
    nonce += 1
    prefix = `${CODE_BLOCK_PLACEHOLDER_PREFIX}${nonce}_`
  }
  return prefix
}

// Fenced blocks, inline code spans and URLs skip the text repairs: those add sentence spaces after dots
// (`tool.completed` would read `tool. completed`), strip rule lines, escape or join `**`.
function preserveCodeBlocks(text = '') {
  const source = String(text || '')
  const prefix = resolvePlaceholderPrefix(source)
  const blocks = []
  const keep = (match) => {
    const token = `${prefix}${blocks.length}__`
    blocks.push(match)
    return token
  }
  const content = source
    .replace(/```[^\n]*\n[\s\S]*?(?:```|$)/g, keep)
    .replace(/``[^\n]+?``/g, keep)
    .replace(/`[^`\n]+`/g, keep)
    .replace(/https?:\/\/[^\s`<>)\]]+/g, keep)
  return { content, blocks, prefix }
}

function restoreCodeBlocks(text = '', blocks = [], prefix = CODE_BLOCK_PLACEHOLDER_PREFIX) {
  const content = String(text || '')
  if (!Array.isArray(blocks) || blocks.length === 0) return content
  if (!content.includes(prefix)) return content
  const placeholderRe = prefix === CODE_BLOCK_PLACEHOLDER_PREFIX
    ? CODE_BLOCK_PLACEHOLDER_RE
    : new RegExp(`${prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\d+)__`, 'g')
  // Preserve reverse-stage expansion semantics in O(N): a placeholder captured in an earlier stage
  // (e.g. inline code) can appear inside a later block (e.g. an adjacent URL), so block[i] only
  // expands placeholders with index < i, preventing self-expansion or cross-overwriting.
  const resolved = new Array(blocks.length)
  const resolveBlock = (index) => {
    if (resolved[index] !== undefined) return resolved[index]
    const raw = blocks[index]
    if (raw === undefined) return undefined
    const value = raw.includes(prefix)
      ? raw.replace(placeholderRe, (full, nestedStr) => {
        const nestedIndex = Number(nestedStr)
        if (!Number.isInteger(nestedIndex) || nestedIndex < 0 || nestedIndex >= index) return full
        const nested = resolveBlock(nestedIndex)
        return nested === undefined ? full : nested
      })
      : raw
    resolved[index] = value
    return value
  }
  return content.replace(placeholderRe, (full, idxStr) => {
    const index = Number(idxStr)
    if (!Number.isInteger(index) || index < 0 || index >= blocks.length) return full
    const block = resolveBlock(index)
    return block === undefined ? full : block
  })
}

function repairSplitMarkdownBold(text = '') {
  return String(text || '').replace(/\*\*([\s\S]*?)\*\*/g, (_, inner) => {
    const collapsed = inner.replace(/\s*\n+\s*/g, ' ').replace(/\s{2,}/g, ' ').trim()
    return collapsed ? `**${collapsed}**` : ''
  })
}

function normalizeDuplicateTextKey(text = '') {
  return String(text || '')
    .replace(/\s*\n+\s*/g, ' ')
    .replace(/\*\*/g, '')
    .replace(/\s+\./g, '.')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[.!?]+\s*$/, '')
    .toLowerCase()
}

function dedupePlainSentenceBeforeDuplicateBold(text = '') {
  const value = String(text || '')
  // Avoid backtracking over long multi-paragraph reasoning when the text does not end with `**`
  // or is far longer than a duplicated heading pair.
  const trimmed = value.trimEnd()
  if (trimmed.length > 1000 || !trimmed.endsWith('**')) return value
  const boldStart = trimmed.lastIndexOf('**', trimmed.length - 3)
  if (boldStart <= 0) return value
  const match = value.match(/^([\s\S]*?[.!?])\s*\*\*([\s\S]+?)\*\*\s*$/)
  if (!match) return value
  const plain = match[1].replace(/\s*\n+\s*/g, ' ').replace(/\*\*/g, '').trim()
  const boldInner = match[2].replace(/\s*\n+\s*/g, ' ').replace(/\s+/g, ' ').replace(/\s+\./g, '.').trim()
  if (normalizeDuplicateTextKey(plain) === normalizeDuplicateTextKey(boldInner)) {
    return `**${plain.trim()}**`
  }
  return value
}

function escapeMarkdownEmphasisNearQuotes(text = '') {
  return String(text || '')
    .replace(/"\*\*/g, '"\\*\\*')
    .replace(/\*\*"/g, '\\*\\*"')
    .replace(/'\*\*/g, "'\\*\\*")
    .replace(/\*\*'/g, "\\*\\*'")
}

function normalizeReasoningText(text = '') {
  const withNormalizedCodeBlocks = normalizeReasoningCodeBlocks(text)
  const { content, blocks, prefix } = preserveCodeBlocks(withNormalizedCodeBlocks)

  // Every repair runs while the code is set aside; only the duplicate check needs the restored text,
  // as two copies of one span hold different placeholders.
  const repaired = repairStreamBrokenWords(content)
    .replace(/\n{2,}---\n{2,}/g, '\n\n')
    .replace(/^\s*[-*_]{3,}\s*$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()

  return dedupePlainSentenceBeforeDuplicateBold(
    restoreCodeBlocks(repairSplitMarkdownBold(escapeMarkdownEmphasisNearQuotes(repaired)), blocks, prefix),
  ).trim()
}

export function normalizeReasoningPreview(text = '') {
  return normalizeReasoningText(text)
}

