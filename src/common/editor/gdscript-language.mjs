// GDScript's reserved words and built-in types, from the Godot GDScript reference:
// https://docs.godotengine.org/en/stable/tutorials/scripting/gdscript/gdscript_basics.html
export const GDSCRIPT_KEYWORDS = Object.freeze([
  'if', 'elif', 'else', 'for', 'while', 'match', 'when', 'break', 'continue', 'pass', 'return', 'class', 'class_name',
  'extends', 'is', 'in', 'as', 'self', 'super', 'signal', 'func', 'static', 'const', 'enum', 'var', 'breakpoint',
  'preload', 'await', 'yield', 'assert', 'not', 'and', 'or',
])
export const GDSCRIPT_CONSTANTS = Object.freeze(['true', 'false', 'null', 'PI', 'TAU', 'INF', 'NAN'])
export const GDSCRIPT_TYPES = Object.freeze([
  'void', 'bool', 'int', 'float', 'String', 'StringName', 'NodePath', 'Vector2', 'Vector2i', 'Rect2', 'Rect2i', 'Vector3',
  'Vector3i', 'Vector4', 'Vector4i', 'Transform2D', 'Plane', 'Quaternion', 'AABB', 'Basis', 'Transform3D', 'Projection',
  'Color', 'RID', 'Object', 'Array', 'Dictionary', 'Signal', 'Callable', 'Variant', 'PackedByteArray', 'PackedInt32Array',
  'PackedInt64Array', 'PackedFloat32Array', 'PackedFloat64Array', 'PackedStringArray', 'PackedVector2Array',
  'PackedVector3Array', 'PackedVector4Array', 'PackedColorArray',
])

const DECLARATION = /^((?:@\w+(?:\([^)]*\))?\s+)*(?:static\s+)?)(class|func|signal|enum|const|var)\s+([\p{L}_][\p{L}\p{N}_]*)/u
const SIGNATURE_MAX_CHARS = 110

/** Moves past one line: the open triple quote, if any, and how many brackets are open after it. */
function scanLine(line, state) {
  let { quote, depth } = state
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i]
    if (quote) {
      if (ch === '\\') i += 1
      else if (line.startsWith(quote, i)) { i += quote.length - 1; quote = '' }
    } else if (ch === '#') break
    else if (ch === '"' || ch === "'") {
      quote = line.startsWith(ch.repeat(3), i) ? ch.repeat(3) : ch
      i += quote.length - 1
    } else if ('([{'.includes(ch)) depth += 1
    else if (')]}'.includes(ch)) depth = Math.max(0, depth - 1)
  }
  // A plain string goes on to the next line only after a backslash.
  if (quote.length === 1 && !line.endsWith('\\')) quote = ''
  return { quote, depth }
}

/**
 * The script's classes, functions, signals, enums, constants and member variables. Blocks follow
 * indentation; what a function declares inside itself is left out.
 */
export function extractGdscriptSymbols(lines = []) {
  const symbols = []
  const stack = []
  let state = { quote: '', depth: 0 }
  let lastCodeLine = 0
  const closeFrom = (indent) => {
    while (stack.length && stack[stack.length - 1].indent >= indent) stack.pop().symbol.endLine = lastCodeLine
  }
  for (let i = 0; i < lines.length; i += 1) {
    const line = String(lines[i] || '').replace(/\r$/, '')
    const code = line.trim()
    const continues = Boolean(state.quote) || state.depth > 0
    if (!continues && (!code || code.startsWith('#'))) continue
    if (!continues) {
      const indent = line.search(/\S/)
      closeFrom(indent)
      const match = DECLARATION.exec(code)
      const parent = stack[stack.length - 1]?.symbol || null
      if (match && (!parent || parent.kind === 'class')) {
        const [, , keyword, name] = match
        const kind = keyword === 'func' ? (parent ? 'method' : 'function') : keyword
        const signature = code.replace(/\s+/g, ' ').replace(/:$/, '')
        const symbol = {
          name,
          qualifiedName: parent ? `${parent.qualifiedName}.${name}` : name,
          kind,
          exported: !name.startsWith('_'),
          startLine: i + 1,
          endLine: i + 1,
          startColumn: indent + 1,
          nameColumn: indent + 1 + match[0].length - name.length,
          signature: signature.length > SIGNATURE_MAX_CHARS ? `${signature.slice(0, SIGNATURE_MAX_CHARS - 1).trimEnd()}…` : signature,
          depth: stack.length,
        }
        symbols.push(symbol)
        stack.push({ indent, symbol })
      }
    }
    state = scanLine(line, state)
    lastCodeLine = i + 1
  }
  closeFrom(-1)
  return symbols
}
