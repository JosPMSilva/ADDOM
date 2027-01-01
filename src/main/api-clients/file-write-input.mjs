// A model can spend minutes writing one file into a tool call. This reads the call as it streams and
// reports which file or plan is being written, so the chat can name it before the call is complete.
const FILE_KIND_BY_TOOL = Object.freeze({ write_file: 'file_write', edit_file: 'file_edit', apply_patch: 'file_edit', plan_document_write: 'plan' })
// The path comes first in practice; a call that has not named it by now is reported without a name.
const PATH_SEARCH_CHARS = 4_000
const PATCH_TAIL_CHARS = 1_000
// Arguments are JSON text, so a quote or line break inside a value is escaped and cannot match here.
const PATH_ARGUMENT = /"path"\s*:\s*"((?:\\.|[^"\\])*)"/
const PATCH_FILE = /\*\*\* (Add|Update) File: ((?:(?!\\n|\\r)[^\n\r"])+)(?=\\n|\\r|\n)/g

function unescapeJson(value) {
  try { return JSON.parse(`"${value}"`) } catch { return value }
}

/** `report` gets `{ toolKind, path }` when a file is being written, and null when another call starts. */
export function createFileWriteInputReader(report) {
  if (typeof report !== 'function') return { start() {}, delta() {} }
  const calls = new Map()
  let shown = ''
  const show = (toolKind, path = '') => {
    const key = `${toolKind}:${path}`
    if (key === shown) return
    shown = key
    report({ toolKind, path })
  }
  return {
    start(callId, toolName) {
      const id = String(callId || ''), name = String(toolName || '')
      if (calls.has(id)) return
      const toolKind = FILE_KIND_BY_TOOL[name]
      calls.set(id, { toolKind, patch: name === 'apply_patch', text: '', named: toolKind === 'plan' })
      if (toolKind) show(toolKind)
      else if (shown) {
        shown = ''
        report(null)
      }
    },
    delta(callId, value) {
      const call = calls.get(String(callId || ''))
      if (!call?.toolKind || call.named) return
      call.text += String(value ?? '')
      if (call.patch) {
        // One patch can cover several files: the newest header is the one being written.
        const latest = [...call.text.matchAll(PATCH_FILE)].at(-1)
        if (latest) show(latest[1] === 'Add' ? 'file_write' : 'file_edit', unescapeJson(latest[2]).trim())
        call.text = call.text.slice(-PATCH_TAIL_CHARS)
        return
      }
      const match = call.text.match(PATH_ARGUMENT)
      if (match) show(call.toolKind, unescapeJson(match[1]).trim())
      call.named = Boolean(match) || call.text.length > PATH_SEARCH_CHARS
    },
  }
}
