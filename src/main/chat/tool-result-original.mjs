import { createHash } from 'node:crypto'
import { getDb } from '../memory/db.mjs'
import { retrieveToolResultSpillover } from '../tools/tool-result-spillover.mjs'
export const toolBodyHash = text => createHash('sha256').update(text).digest('hex')
export function captureOriginalToolResult(value, resultId, sourceText = null) {
  let text
  try { text = typeof value === 'string' ? value : value == null ? '' : JSON.stringify(value) }
  catch { text = String(value) }
  if (typeof text !== 'string') text = String(value ?? '')
  return { version: 1, resultId, ...(text === sourceText ? { bodyRef: 'content' } : { text }), hash: toolBodyHash(text) }
}
export function originalToolResult(source, resultId = '', { db } = {}) {
  const page = source.meta?.executionFacts?.find(f => f?.version === 1 && f.type === 'source_archive'
    && f.payload?.kind === 'web_page' && typeof f.payload.text === 'string')?.payload
  // A source holds one recorded result, so source_id is its identity; result_id only picks among the
  // several results of one recorded message. A result_id the source does not hold is not an integrity fault.
  if (page) {
    if (toolBodyHash(page.text) !== page.contentHash) throw new Error('Archived page checksum mismatch')
    return { text: page.text, provenance: 'archived_extracted_web_text' }
  }
  const raw = source.meta?.originalToolResult
  if (raw?.version === 1) {
    const text = raw.bodyRef === 'content' ? source.content : raw.text
    if (typeof text !== 'string' || toolBodyHash(text) !== raw.hash) throw new Error('Original tool result checksum mismatch')
    return { text, provenance: 'raw_tool_output' }
  }
  const message = (source.meta?.contextEvidence || source.meta?.lateResultEvidence || source.meta?.modelHistorySnapshot)?.message
  const all = message?.content?.filter(p => p.type === 'tool-result') || []
  const results = all.length > 1 ? all.filter(p => p.toolCallId === resultId) : all
  if (results.length !== 1 && all.length > 1) throw Object.assign(new Error(`This source holds ${all.length} tool results; `
    + `pass one of these result_id values: ${all.map(p => p.toolCallId).join(', ')}`), { code: 'result_id_required' })
  if (results.length !== 1) throw new Error('Historical tool result identity is unavailable')
  const budget = source.meta?.toolResultBudget
  if (budget?.truncated) {
    if (typeof source.content === 'string' && toolBodyHash(source.content) === budget.persistedOutputSha256) {
      return { text: source.content, provenance: 'verified_original_source_body' }
    }
    const project = (db || getDb()).prepare('SELECT p.path FROM workspace_projects p JOIN chat_threads t ON t.project_id=p.id WHERE t.id=?').get(source.threadId)
    const stored = project && retrieveToolResultSpillover({ handle: budget.persistedOutputHandle, projectRoot: project.path,
      threadId: source.threadId, turnId: source.turnId, completeForCompaction: true })
    if (stored?.ok && toolBodyHash(stored.content) === budget.persistedOutputSha256) return { text: stored.content, provenance: 'verified_spillover_original' }
    throw Object.assign(new Error('Original tool output is unavailable; stored preview is incomplete. Do not rerun the historical action.'),
      { code: 'original_tool_output_unavailable', eventId: source.eventId })
  }
  const output = results[0].output
  if (output?.type === 'json') return { text: JSON.stringify(output.value), provenance: 'first_model_visible_output' }
  if (typeof output?.value !== 'string') throw new Error('Historical tool result is not a complete text body')
  return { text: output.value, provenance: 'first_model_visible_output' }
}
