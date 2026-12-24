import { commandArgumentValue, quotedCommandTokenEnd } from './command-tools-statements.mjs'

// A bounded literal argument expansion for policy analysis only. It never changes
// the command sent to the shell or evaluates expressions supplied by a model.
function literalTokens(text, grammar) {
  const tokens = []
  for (let index = 0; index < text.length;) {
    const char = text[index]
    if (/\s/.test(char)) { index += 1; continue }
    if (char === "'" || char === '"') {
      const end = quotedCommandTokenEnd(text, index, grammar)
      const part = text.slice(index, end)
      if (part.at(-1) !== char || (char === '"' && /[$`]/.test(part))) return null
      const token = commandArgumentValue({ part, token: part.slice(1, -1), grammar })
      tokens.push({ value: grammar === 'powershell' && char === "'" ? token.replaceAll("''", "'") : token })
      index = end
    } else if (';,='.includes(char)) {
      tokens.push({ separator: char }); index += 1
    } else {
      const match = text.slice(index).match(/^(?:\$(?:true|false|null)\b|[A-Za-z_]\w*|[+-]?\d+(?:\.\d+)?)/i)
      if (!match) return null
      tokens.push({ bare: match[0] }); index += match[0].length
    }
    if (tokens.length > 256) return null
  }
  return tokens
}

function parseLiteralArguments(text, grammar) {
  const hashtable = grammar === 'powershell' && text.startsWith('@{')
  const opener = hashtable ? '@{' : grammar === 'powershell' ? '@(' : '('
  const closer = hashtable ? '}' : ')'
  if (!text.startsWith(opener) || !text.endsWith(closer)) return null
  const tokens = literalTokens(text.slice(opener.length, -1), grammar)
  if (!tokens) return null
  const result = []
  const keys = new Set()
  for (let index = 0; index < tokens.length;) {
    if (hashtable) {
      const name = tokens[index++]?.bare ?? tokens[index - 1]?.value
      if (!/^[A-Za-z_]\w*$/.test(name || '') || tokens[index++]?.separator !== '=' || keys.has(name.toLowerCase())) return null
      keys.add(name.toLowerCase())
      const values = []
      do {
        const token = tokens[index++]
        if (!token || token.separator || (token.bare && !/^(?:\$(?:true|false|null)|[+-]?\d+(?:\.\d+)?)$/i.test(token.bare))) return null
        values.push(token)
      } while (tokens[index]?.separator === ',' && ++index)
      if (values.length === 1 && values[0].bare?.startsWith('$')) result.push({ flag: `-${name}:${values[0].bare}` })
      else {
        result.push({ flag: `-${name}` })
        result.push(...values.map(token => ({ value: token.value ?? token.bare, splatParameter: name.toLowerCase() })))
      }
      if (index < tokens.length && tokens[index++]?.separator !== ';') return null
    } else {
      const token = tokens[index++]
      if (token.value === undefined && !/^[+-]?\d+(?:\.\d+)?$/.test(token.bare || '')) return null
      result.push({ value: token.value ?? token.bare })
      if (grammar === 'powershell' && index < tokens.length && tokens[index++]?.separator !== ',') return null
    }
  }
  return result
}

const keyFor = (word, name) => `${word.scope}:${word.grammar === 'powershell' ? name.toLowerCase() : name}`
const quote = (text, grammar) => `'${text.replaceAll("'", grammar === 'posix' ? "'\"'\"'" : "''")}'`
const unresolved = word => ({ ...word, part: '$__addom_unresolved_splat', token: '$__addom_unresolved_splat', unknown: true })

function activePosixParameters(part) {
  let active = ''
  for (let index = 0; index < part.length; index += 1) {
    if (part[index] === "'") index = quotedCommandTokenEnd(part, index, 'posix') - 1
    else if (part[index] === '\\') index += 1
    else if (part[index] === '"') {
      const end = quotedCommandTokenEnd(part, index, 'posix')
      active += part.slice(index + 1, end - 1).replace(/\\./gs, '')
      index = end - 1
    } else active += part[index]
  }
  return active
}

export function expandCommandPathSplats(statements, uncertainScopes = new Set()) {
  const bindings = new Map()
  const output = []
  for (let index = 0; index < statements.length; index += 1) {
    const words = statements[index]
    const first = words[0]
    if (!first) continue
    const text = words.map(word => word.part).join(' ')
    const assignment = text.match(first.grammar === 'powershell'
      ? /^\$([A-Za-z_]\w*)\s*=\s*([\s\S]*)$/ : /^([A-Za-z_]\w*)=([\s\S]*)$/)
    if (assignment && ['powershell', 'posix'].includes(first.grammar)) {
      const key = keyFor(first, assignment[1])
      bindings.set(key, null)
      let rhs = assignment[2]
      const container = first.grammar === 'powershell' ? /^@[{(]/.test(rhs) : rhs.startsWith('(')
      if (container) {
        // The statement splitter preserves quoted spans, but splits a hashtable's
        // semicolons. Reassemble only adjacent fragments in the same shell scope.
        const closer = rhs.startsWith('@{') ? '}' : ')'
        let end = index
        while (!rhs.trimEnd().endsWith(closer) && end + 1 < statements.length && end - index < 32
          && statements[end + 1][0]?.scope === first.scope) {
          rhs += (closer === '}' ? ';' : ' ') + statements[++end].map(word => word.part).join(' ')
        }
        const args = uncertainScopes.has(first.scope) ? null : parseLiteralArguments(rhs.trim(), first.grammar)
        bindings.set(key, args)
        // Suppress literal container declarations from the path scan only when
        // understood; dynamic declarations retain their executable content.
        if (args) { index = end; continue }
      }
    }
    for (const word of words) {
      const mutation = word.part.match(/^\$([A-Za-z_]\w*)(?:\.|\[|\+=)/)
      if (first.grammar === 'powershell' && mutation) bindings.set(keyFor(first, mutation[1]), null)
      const posixMutation = word.part.match(/^([A-Za-z_]\w*)(?:\[|\+=)/)
      if (first.grammar === 'posix' && posixMutation) bindings.set(keyFor(first, posixMutation[1]), null)
      // Hashtable aliases and object consumers may mutate the same instance.
      // Once the object is used as a value, its later contents are not definite.
      if (word.grammar === 'powershell' && !word.part.startsWith("'")) {
        for (const reference of word.part.matchAll(/\$([A-Za-z_]\w*)/g)) {
          const key = keyFor(word, reference[1])
          if (bindings.has(key)) bindings.set(key, null)
        }
      }
    }
    output.push(words.flatMap(word => {
      if (word.grammar === 'powershell' && /^`@[A-Za-z_]\w*$/.test(word.part)) {
        const token = commandArgumentValue(word)
        return [{ ...word, token, part: quote(token, word.grammar) }]
      }
      const ps = word.grammar === 'powershell' && !word.isCommand && word.part.match(/^@([A-Za-z_]\w*)$/)
      if (word.grammar === 'powershell' && !word.isCommand && /^@[A-Za-z_]\w*:[A-Za-z_]\w*$/.test(word.part)) return [unresolved(word)]
      const bash = word.grammar === 'posix' && !word.isCommand && word.part.match(/^"?\$\{([A-Za-z_]\w*)\[@\]\}"?$/)
      if (!bash && word.grammar === 'posix' && /\$\{[^}]*\[[^}]*\}/.test(activePosixParameters(word.part))) return [unresolved(word)]
      if (!ps && !bash) return [word]
      const args = bindings.get(keyFor(word, (ps || bash)[1]))
      if (!args || uncertainScopes.has(word.scope)) return [unresolved(word)]
      return args.map(arg => arg.flag ? { ...word, part: arg.flag, token: arg.flag }
        : { ...word, part: quote(arg.value, word.grammar), token: arg.value, splatParameter: arg.splatParameter })
    }))
  }
  return output
}
