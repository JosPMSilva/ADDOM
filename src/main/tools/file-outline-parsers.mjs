const HASH_COMMENT_LANGUAGES = new Set(['python', 'gdscript', 'yaml', 'toml', 'sh', 'bash', 'zsh', 'rb', 'perl', 'r'])
const CSS_LANGUAGES = new Set(['css', 'scss', 'less'])

function compactWhitespace(value = '', maxLen = 110) {
  const clean = String(value || '').replace(/\s+/g, ' ').trim()
  if (clean.length <= maxLen) return clean
  return `${clean.slice(0, Math.max(0, maxLen - 1)).trimEnd()}…`
}

export function leadingCommentStartLine(lines, startLine, language = '') {
  const cursor = startLine - 1
  const allowHash = HASH_COMMENT_LANGUAGES.has(language)
  let inBlockComment = false
  let firstComment = cursor
  let pendingBlockStart = cursor
  for (let i = cursor - 1; i >= 0; i -= 1) {
    const trimmed = lines[i].trim()
    if (inBlockComment) {
      pendingBlockStart = i
      if (trimmed.startsWith('/*')) {
        firstComment = pendingBlockStart
        inBlockComment = false
      }
      continue
    }
    if (!trimmed) break
    if (trimmed.endsWith('*/')) {
      // Only treat as a doc block comment if the line contains no code before `/*` or starts with `*` / `*/`.
      const openIdx = trimmed.indexOf('/*')
      if (openIdx === 0) {
        firstComment = i
        continue
      }
      if (openIdx > 0) break // Inline trailing comment on a code line (e.g., `const b = 2; /* note */`).
      if (trimmed.startsWith('*') || trimmed === '*/') {
        inBlockComment = true
        pendingBlockStart = i
        continue
      }
      break
    }
    if (
      trimmed.startsWith('//')
      || trimmed.startsWith('///')
      || trimmed.startsWith('@')
      || (allowHash && trimmed.startsWith('#'))
    ) {
      firstComment = i
      continue
    }
    break
  }
  return firstComment + 1
}

export function extractMarkdownSymbols(lines) {
  const headings = []
  let fence = false
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]
    if (/^\s{0,3}(```|~~~)/.test(line)) {
      fence = !fence
      continue
    }
    if (fence) continue
    const match = /^(#{1,4})\s+(\S.*?)\s*#*\s*$/.exec(line)
    if (!match) continue
    const level = match[1].length
    const title = match[2].trim()
    headings.push({
      name: title,
      qualifiedName: title,
      kind: `h${level}`,
      exported: true,
      startLine: i + 1,
      endLine: lines.length,
      docStartLine: i + 1,
      signature: `${match[1]} ${title}`,
      depth: level - 1,
      level,
    })
  }
  for (let i = 0; i < headings.length; i += 1) {
    for (let j = i + 1; j < headings.length; j += 1) {
      if (headings[j].level <= headings[i].level) {
        headings[i].endLine = headings[j].startLine - 1
        break
      }
    }
  }
  return headings.map((entry) => {
    const rest = { ...entry }
    delete rest.level
    return rest
  })
}

function updatePythonTripleQuoteState(line, activeQuote) {
  let quote = activeQuote
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i]
    if (quote) {
      if (ch === '\\') { i += 1; continue }
      if (line.startsWith(quote, i)) {
        quote = ''
        i += 2
      }
      continue
    }
    if (ch === '#') break
    if (line.startsWith('"""', i) || line.startsWith("'''", i)) {
      quote = line.slice(i, i + 3)
      i += 2
      continue
    }
    if (ch === '"' || ch === "'") {
      const q = ch
      i += 1
      while (i < line.length && line[i] !== q) {
        if (line[i] === '\\') i += 1
        i += 1
      }
    }
  }
  return quote
}

function readPythonSignature(lines, startIdx) {
  let combined = lines[startIdx].trim()
  let parenDepth = 0
  let seenColon = false
  let headerEndIdx = startIdx
  for (let i = startIdx; i < Math.min(lines.length, startIdx + 12); i += 1) {
    const part = i === startIdx ? combined : lines[i].trim()
    if (i > startIdx) combined += ` ${part}`
    headerEndIdx = i
    for (const ch of part) {
      if (ch === '(') parenDepth += 1
      else if (ch === ')') parenDepth = Math.max(0, parenDepth - 1)
      else if (ch === ':' && parenDepth === 0) {
        seenColon = true
        break
      }
    }
    if (seenColon) break
  }
  return {
    signature: compactWhitespace(combined.replace(/:[^:]*$/, '').trim(), 110),
    headerEndIdx,
  }
}

export function extractPythonSymbols(lines) {
  const symbols = []
  const stack = []
  const closeDeeper = (indent, prevLineNum) => {
    while (stack.length > 0 && stack[stack.length - 1].indent >= indent) {
      const popped = stack.pop()
      popped.symbol.endLine = Math.max(popped.symbol.startLine, prevLineNum)
    }
  }

  let lastNonEmptyLine = 1
  let tripleQuote = ''
  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i]
    const trimmed = raw.trim()
    const wasInTriple = Boolean(tripleQuote)
    tripleQuote = updatePythonTripleQuoteState(raw, tripleQuote)
    if (wasInTriple) {
      if (trimmed) lastNonEmptyLine = i + 1
      continue
    }
    if (!trimmed || trimmed.startsWith('#')) continue
    const indent = raw.search(/\S/)
    closeDeeper(indent, lastNonEmptyLine)
    lastNonEmptyLine = i + 1

    const classMatch = /^class\s+([A-Za-z_]\w*)(?:\s*\(|:)/.exec(trimmed)
    const defMatch = /^(?:async\s+)?def\s+([A-Za-z_]\w*)\s*\(/.exec(trimmed)
    if (!classMatch && !defMatch) continue

    const parent = stack.length > 0 ? stack[stack.length - 1].symbol : null
    const name = classMatch ? classMatch[1] : defMatch[1]
    const kind = classMatch ? 'class' : (parent?.kind === 'class' ? 'method' : 'function')
    const exported = !name.startsWith('_')
    const sig = readPythonSignature(lines, i)
    const entry = {
      name,
      qualifiedName: parent ? `${parent.qualifiedName}.${name}` : name,
      kind,
      exported,
      startLine: i + 1,
      endLine: lines.length,
      docStartLine: leadingCommentStartLine(lines, i + 1, 'python'),
      signature: sig.signature,
      depth: stack.length,
    }
    symbols.push(entry)
    stack.push({ indent, symbol: entry })
    if (sig.headerEndIdx > i) {
      for (let h = i + 1; h <= sig.headerEndIdx; h += 1) {
        tripleQuote = updatePythonTripleQuoteState(lines[h], tripleQuote)
      }
      i = sig.headerEndIdx
      lastNonEmptyLine = i + 1
    }
  }
  closeDeeper(-1, lastNonEmptyLine)
  return symbols
}

// Character-level brace matcher immune to URLs in strings ("https://..."), Rust lifetimes ('a),
// Go raw backtick strings, and multi-line block comments.
export function findBraceBlockEnd(lines, startIdx, language = '') {
  let depth = 0
  let seenOpen = false
  let inBlockComment = false
  let inBacktick = false
  const isRust = language === 'rust'
  const isGo = language === 'go'

  for (let i = startIdx; i < lines.length; i += 1) {
    const line = lines[i]
    let j = 0
    while (j < line.length) {
      const ch = line[j]
      const next = line[j + 1]
      if (inBlockComment) {
        if (ch === '*' && next === '/') { inBlockComment = false; j += 2; continue }
        j += 1
        continue
      }
      if (inBacktick) {
        if (ch === '`') inBacktick = false
        j += 1
        continue
      }
      if (ch === '/' && next === '/') break
      if (ch === '/' && next === '*') { inBlockComment = true; j += 2; continue }
      if (isGo && ch === '`') { inBacktick = true; j += 1; continue }
      if (ch === '"') {
        j += 1
        while (j < line.length && line[j] !== '"') {
          if (line[j] === '\\') j += 1
          j += 1
        }
        j += 1
        continue
      }
      if (ch === "'") {
        // In Rust, `'a` or `'static` is a lifetime, not a char literal; only skip char literals like `'x'` or `'\n'`.
        if (isRust) {
          if (line[j + 1] === '\\' && line[j + 3] === "'") { j += 4; continue }
          if (line[j + 2] === "'") { j += 3; continue }
          j += 1
          continue
        }
        j += 1
        while (j < line.length && line[j] !== "'") {
          if (line[j] === '\\') j += 1
          j += 1
        }
        j += 1
        continue
      }
      if (ch === '{') {
        depth += 1
        seenOpen = true
      } else if (ch === '}') {
        depth -= 1
        if (seenOpen && depth <= 0) return i + 1
      } else if (!seenOpen && ch === ';') {
        return i + 1
      }
      j += 1
    }
  }
  return startIdx + 1
}

function parseGoReceiverType(receiverClause = '') {
  const cleaned = String(receiverClause || '').trim().replace(/^\(|\)$/g, '').trim()
  if (!cleaned) return ''
  const parts = cleaned.split(/\s+/)
  const rawType = parts[parts.length - 1] || ''
  return rawType.replace(/^\*+/, '').replace(/\[.*$/, '').trim()
}

export function extractBraceLanguageSymbols(lines, language) {
  const symbols = []
  const isCss = CSS_LANGUAGES.has(language)
  const rules = language === 'go'
    ? [
      { kind: 'function', re: /^func\s+(\([^)]+\)\s+)?([A-Za-z_]\w*)(?:\[[^\]]*\])?\s*\(/, receiverGroup: 1, nameGroup: 2 },
      { kind: 'type', re: /^type\s+([A-Za-z_]\w*)(?:\[[^\]]*\])?\s+(struct|interface|\S+)/, nameGroup: 1 },
    ]
    : language === 'rust'
      ? [
        { kind: 'function', re: /^(?:pub(?:\([^)]*\))?\s+)?(?:const\s+)?(?:async\s+)?(?:unsafe\s+)?(?:extern\s+(?:"[^"]+"\s+)?)?fn\s+([A-Za-z_]\w*)/ },
        { kind: 'struct', re: /^(?:pub(?:\([^)]*\))?\s+)?struct\s+([A-Za-z_]\w*)/ },
        { kind: 'enum', re: /^(?:pub(?:\([^)]*\))?\s+)?enum\s+([A-Za-z_]\w*)/ },
        { kind: 'trait', re: /^(?:pub(?:\([^)]*\))?\s+)?(?:unsafe\s+)?trait\s+([A-Za-z_]\w*)/ },
        { kind: 'impl', re: /^(?:unsafe\s+)?impl(?:\s*<[^>{}]*>)?\s+([A-Za-z_][\w:<>,\s']*?)\s*(?:where|\{)/ },
        { kind: 'module', re: /^(?:pub(?:\([^)]*\))?\s+)?mod\s+([A-Za-z_]\w*)/ },
      ]
      : isCss
        ? [{ kind: 'rule', re: /^(@(?:media|keyframes|layer|supports)\s+[^{]+|[.#A-Za-z_][^{;,]*)\s*\{/ }]
        : [
          { kind: 'class', re: /^(?:(?:public|private|protected|internal|abstract|final|sealed|static|export|typedef)\s+)*(class|interface|struct|enum|record|protocol)\s+([A-Za-z_]\w*)/, nameGroup: 2, kindGroup: 1 },
          { kind: 'function', re: /^(?:(?:public|private|protected|internal|static|virtual|override|async|inline|extern|constexpr|const|unsigned|signed|struct|fun|func|function)\s+)*(?:[A-Za-z_][\w<>[\]?*&:]*\s+[\s*&]*)?([A-Za-z_]\w*)\s*\([^;]*\)\s*(?:const\s*)?(?:noexcept\s*)?(?:override\s*)?(?:throws\s+[\w.,\s]+)?\{?\s*$/ },
        ]

  const controlKeywords = new Set(['if', 'for', 'while', 'switch', 'catch', 'return', 'else', 'sizeof', 'typeof', 'new', 'delete'])

  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i]
    const trimmed = raw.trim()
    if (!trimmed || trimmed.startsWith('//') || trimmed.startsWith('/*') || trimmed.startsWith('*') || trimmed.startsWith('#')) continue
    const indent = raw.search(/\S/)
    if (indent > 4) continue
    for (const rule of rules) {
      const m = rule.re.exec(trimmed)
      if (!m) continue
      const name = compactWhitespace(m[rule.nameGroup || 1] || '', 60)
      if (!name || controlKeywords.has(name)) break
      const receiver = rule.receiverGroup && m[rule.receiverGroup] ? parseGoReceiverType(m[rule.receiverGroup]) : ''
      const qualifiedName = receiver ? `${receiver}.${name}` : name
      const kind = rule.kindGroup ? m[rule.kindGroup] : (receiver ? 'method' : rule.kind)
      const exported = language === 'go'
        ? /^[A-Z]/.test(name)
        : language === 'rust'
          ? /^pub\b/.test(trimmed)
          : !/^private\b/.test(trimmed)
      const endLine = findBraceBlockEnd(lines, i, language)
      symbols.push({
        name,
        qualifiedName,
        kind,
        exported,
        startLine: i + 1,
        endLine,
        docStartLine: leadingCommentStartLine(lines, i + 1, language),
        signature: compactWhitespace(trimmed.replace(/\{\s*$/, '').trim(), 110),
        depth: indent > 0 ? 1 : 0,
      })
      break
    }
  }
  return symbols
}

export function extractStructuredConfigSymbols(lines, language, rawSource = '') {
  const symbols = []
  if (language === 'toml') {
    let bracketDepth = 0
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i]
      const tableMatch = bracketDepth === 0
        ? /^\s*(\[\[?\s*[A-Za-z0-9_."'-]+(?:\s*\.\s*[A-Za-z0-9_."'-]+)*\s*\]?\])\s*(?:#.*)?$/.exec(line)
        : null
      const keyMatch = bracketDepth === 0 && !tableMatch
        ? /^([A-Za-z0-9_.-]+|"[^"]+"|'[^']+')\s*=/.exec(line)
        : null
      if (!tableMatch) {
        const stripped = line.replace(/"(?:\\.|[^"\\])*"|'[^']*'/g, '').replace(/#.*$/, '')
        for (const ch of stripped) {
          if (ch === '[') bracketDepth += 1
          else if (ch === ']') bracketDepth = Math.max(0, bracketDepth - 1)
        }
      }
      if (!tableMatch && !keyMatch) continue
      const isTable = Boolean(tableMatch)
      const name = isTable
        ? tableMatch[1].replace(/^\[+|\]+$/g, '').trim()
        : keyMatch[1].replace(/^["']|["']$/g, '')
      if (!isTable && symbols.length > 0 && symbols[symbols.length - 1].kind === 'section') continue
      symbols.push({
        name,
        qualifiedName: name,
        kind: isTable ? 'section' : 'key',
        exported: true,
        startLine: i + 1,
        endLine: lines.length,
        docStartLine: i + 1,
        signature: compactWhitespace(line.trim(), 90),
        depth: isTable ? 0 : 1,
      })
    }
    for (let i = 0; i < symbols.length; i += 1) {
      if (i + 1 < symbols.length) symbols[i].endLine = Math.max(symbols[i].startLine, symbols[i + 1].startLine - 1)
    }
    return symbols
  }
  if (language === 'yaml') {
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i]
      const match = /^(?:"([^"]+)"|'([^']+)'|([A-Za-z0-9_.-]+))\s*:(?:\s|$)/.exec(line)
      if (!match) continue
      const name = match[1] || match[2] || match[3]
      symbols.push({
        name,
        qualifiedName: name,
        kind: 'key',
        exported: true,
        startLine: i + 1,
        endLine: lines.length,
        docStartLine: i + 1,
        signature: compactWhitespace(line.trim(), 90),
        depth: 0,
      })
    }
    for (let i = 0; i < symbols.length; i += 1) {
      if (i + 1 < symbols.length) symbols[i].endLine = Math.max(symbols[i].startLine, symbols[i + 1].startLine - 1)
    }
    return symbols
  }
  if (language === 'json') {
    const trimmedSource = String(rawSource || '').trim()
    // Single-line / minified JSON object fallback via JSON.parse.
    if (lines.length <= 2 && trimmedSource.startsWith('{')) {
      try {
        const parsed = JSON.parse(trimmedSource)
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          return Object.keys(parsed).slice(0, 100).map((key) => ({
            name: key,
            qualifiedName: key,
            kind: 'key',
            exported: true,
            startLine: 1,
            endLine: lines.length,
            docStartLine: 1,
            signature: `"${key}"`,
            depth: 0,
          }))
        }
      } catch {
        // Fall through to line scanner (e.g. JSONC with comments).
      }
    }
    let braceDepth = 0
    let bracketDepth = 0
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i]
      if (braceDepth === 1 && bracketDepth === 0) {
        const match = /^\s*"([^"]+)"\s*:/.exec(line)
        if (match) {
          symbols.push({
            name: match[1],
            qualifiedName: match[1],
            kind: 'key',
            exported: true,
            startLine: i + 1,
            endLine: lines.length,
            docStartLine: i + 1,
            signature: compactWhitespace(line.trim(), 90),
            depth: 0,
          })
        }
      }
      const stripped = line.replace(/"(?:\\.|[^"\\])*"/g, '')
      for (const ch of stripped) {
        if (ch === '{') braceDepth += 1
        else if (ch === '}') braceDepth = Math.max(0, braceDepth - 1)
        else if (ch === '[') bracketDepth += 1
        else if (ch === ']') bracketDepth = Math.max(0, bracketDepth - 1)
      }
    }
    for (let i = 0; i < symbols.length; i += 1) {
      if (i + 1 < symbols.length) symbols[i].endLine = Math.max(symbols[i].startLine, symbols[i + 1].startLine - 1)
    }
    return symbols
  }
  return symbols
}
