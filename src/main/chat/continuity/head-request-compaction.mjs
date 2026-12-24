// A request a checkpoint holds before its summary (context-assembly.mjs, head) is sent on every
// round until the next checkpoint. Held verbatim, an accepted 67 KB plan cost 21k tokens on each of
// them, though the plan is on disk and recorded in this conversation.
// So a long request enters the head once, in a short form that points to its full text:
// - up to HEAD_REQUEST_MAX_CHARS of text it stays as it is;
// - an accepted managed plan keeps its directives and handoff, and its body becomes a pointer to
//   the plan's copy and recorded text plus an outline of its headings;
// - any other request keeps its first and last characters and a pointer to its recorded text.
// The short form is a pure function of the request, so a later compaction of the same turn holds
// the same bytes, and it is itself under the limit, so it is never shortened twice.
import { MANAGED_PLAN_BODY_LABEL, parseManagedPlanImplementationPrompt } from '../../../common/chat/managed-plan-implementation-prompt.mjs'

export const HEAD_REQUEST_MAX_CHARS = 6_000
export const HEAD_OUTLINE_MAX_CHARS = 2_500
const HEAD_EXCERPT_CHARS = 3_000
const TAIL_EXCERPT_CHARS = 1_500

const recordedText = sourceEventId => sourceEventId > 0
  ? `read_source with source_id chat_event:${sourceEventId} reads its recorded text (offset or query picks a part)`
  : 'search_conversation with words from it finds its recorded text'

// The plan's Markdown headings (levels 1-3, outside code fences) with their line in the plan.
// Over maxChars, level 3 is left out first, then the outline stops where it fits.
export function planOutline(content, maxChars = HEAD_OUTLINE_MAX_CHARS) {
  const headings = []
  let fence = false
  for (const [index, line] of String(content || '').split('\n').entries()) {
    if (/^\s{0,3}(```|~~~)/.test(line)) fence = !fence
    const match = !fence && /^(#{1,3})\s+(\S.*?)\s*#*\s*$/.exec(line)
    if (match) headings.push({ level: match[1].length, text: `- line ${index + 1}: ${match[1]} ${match[2]}` })
  }
  const fits = rows => rows.reduce((sum, row) => sum + row.text.length + 1, 0) <= maxChars
  const rows = fits(headings) ? headings : headings.filter(row => row.level < 3)
  const shown = []
  for (const row of rows) {
    if (!fits([...shown, row])) break
    shown.push(row)
  }
  const left = headings.length - shown.length
  return [...shown.map(row => row.text), ...(left ? [`- (${left} more heading${left === 1 ? '' : 's'} not listed)`] : [])].join('\n')
}

function compactPlanPrompt({ handoff, preamble, content }, sourceEventId) {
  const body = content.trim()
  const lines = body.split('\n').length
  const planPath = typeof handoff.planPath === 'string' ? handoff.planPath : ''
  const outline = planOutline(body)
  return [
    preamble,
    `${MANAGED_PLAN_BODY_LABEL} (${body.length} characters in ${lines} lines, not repeated here after the context was compacted)`,
    `The accepted revision has not changed and is still the specification. Read the section you work on before you work on it: ${[
      ...(planPath ? [`a copy of the plan is the project file ${planPath} (read_file)`] : []),
      recordedText(sourceEventId)].join('; ')}.`,
    ...(outline ? ['Outline (line numbers in the plan):', outline] : []),
  ].join('\n')
}

function compactRequestText(text, sourceEventId) {
  const chars = Array.from(text)
  const left = chars.length - HEAD_EXCERPT_CHARS - TAIL_EXCERPT_CHARS
  return [
    chars.slice(0, HEAD_EXCERPT_CHARS).join(''),
    `[ADDOM left out ${left} characters of this request here after the context was compacted; ${recordedText(sourceEventId)}.]`,
    chars.slice(-TAIL_EXCERPT_CHARS).join(''),
  ].join('\n\n')
}

// One text of a request in its held form.
export function compactHeadRequestText(text, { sourceEventId = 0 } = {}) {
  const value = String(text ?? '')
  if (value.length <= HEAD_REQUEST_MAX_CHARS || Array.from(value).length <= HEAD_REQUEST_MAX_CHARS) return value
  const plan = parseManagedPlanImplementationPrompt(value)
  return plan ? compactPlanPrompt(plan, sourceEventId) : compactRequestText(value, sourceEventId)
}

// A request row in its held form: each text part shortened on its own, so attachment parts and a
// turn context part appended after the request keep their place. The held row keeps its turn,
// source event and turn context fields (so the live row of its turn is not sent again), and leaves
// out requestContent, the request's text a second time.
export function compactHeadRequest(message) {
  const sourceEventId = Number(message?.addomHistory?.sourceEventId) || 0
  const content = typeof message.content === 'string' ? compactHeadRequestText(message.content, { sourceEventId })
    : Array.isArray(message.content) ? message.content.map(part => part?.type === 'text' && typeof part.text === 'string'
      ? { ...part, text: compactHeadRequestText(part.text, { sourceEventId }) } : part)
      : message.content
  if (!message.addomHistory || !('requestContent' in message.addomHistory)) return { ...message, content }
  const addomHistory = { ...message.addomHistory }
  delete addomHistory.requestContent
  return { ...message, content, addomHistory }
}
