// Some models leave a value empty when they have nothing to put in a field the schema asks for:
// {"action": "launch", "selector": , "query": , "mode": "auto"}. That is not JSON, so the whole
// call would be dropped. Putting null where the value is missing keeps the call; the tool schema
// then decides whether null is acceptable for that field.

export function fillEmptyJsonValues(text = '') {
  const source = String(text ?? '')
  let out = ''
  let inString = false
  let escaped = false

  for (let index = 0; index < source.length; index += 1) {
    const char = source[index]
    out += char

    if (inString) {
      if (escaped) escaped = false
      else if (char === '\\') escaped = true
      else if (char === '"') inString = false
      continue
    }
    if (char === '"') {
      inString = true
      continue
    }
    if (char !== ':') continue

    let next = index + 1
    while (next < source.length && /\s/.test(source[next])) next += 1
    if (next >= source.length || source[next] === ',' || source[next] === '}') out += ' null'
  }

  return out
}

export function repairToolCallArguments({ toolCall } = {}) {
  if (typeof toolCall?.input !== 'string') return null
  const repaired = fillEmptyJsonValues(toolCall.input)
  if (repaired === toolCall.input) return null
  try {
    JSON.parse(repaired)
  } catch {
    return null
  }
  return { ...toolCall, input: repaired }
}
