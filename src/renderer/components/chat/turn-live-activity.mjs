import { useEffect, useState } from 'react'
import { isAgentRowMoving } from '../agents/agent-row-state.mjs'
import { isChartLanguage } from '../../../common/chat/chart-spec.mjs'
import { isMockupLanguage } from '../../../common/chat/mockup-spec.mjs'
import { resolveExecutionToolLabelParts } from './live-execution-stream-labels.mjs'

const RUNNING_STATES = new Set(['queued', 'active', 'running', 'pending'])

/** True while a row of the live turn already moves: a thought being written, a step or an agent at work. */
export function streamShowsActivity(items = []) {
  const rows = items.flatMap((item) => (item.kind === 'cluster' ? item.items || [] : [item]))
  if (rows.at(-1)?.kind === 'reasoning') return true
  return rows.some((item) => (
    item.kind === 'tool' ? RUNNING_STATES.has(String(item.state || '').toLowerCase()) && item.awaitingApproval !== true
      : item.kind === 'agents' && item.references.some(isAgentRowMoving)
  ))
}

/** Changes whenever the live turn gained something to read. */
export function streamProgressKey(items = []) {
  const last = items.at(-1)
  return `${items.length}:${last?.id || ''}:${last?.state || ''}:${String(last?.label || '').length}`
}

/** Where the chart or mockup still being written at the end of the text starts, or -1. */
function drawingStart(text = '') {
  const source = String(text || '')
  if (!source.includes('addom-')) return -1
  let open = null
  let next = 0
  for (const line of source.split('\n')) {
    const start = next
    next += line.length + 1
    const [, marks, language] = /^ {0,3}(`{3,}|~{3,})\s*(\S*)/.exec(line) || []
    if (!marks) continue
    if (!open) open = { marks, language, start }
    else if (!language && marks[0] === open.marks[0] && marks.length >= open.marks.length) open = null
  }
  return open && (isChartLanguage(open.language) || isMockupLanguage(open.language)) ? open.start : -1
}

/** True while the text ends inside a chart or mockup that is still being written. */
export const isDrawing = (text) => drawingStart(text) >= 0

/** True while that chart or mockup is all there is of the text. */
export function isOnlyDrawing(text = '') {
  const start = drawingStart(text)
  return start >= 0 && !String(text).slice(0, start).trim()
}

const QUIET_AFTER_MS = 1_500

/** True once nothing changed for a moment, so a word shown for it does not blink between quick steps. */
export function useQuietMoment(waiting, key) {
  const [quietKey, setQuietKey] = useState(waiting ? key : null)
  useEffect(() => {
    if (!waiting) return undefined
    const timer = setTimeout(() => setQuietKey(key), QUIET_AFTER_MS)
    return () => clearTimeout(timer)
  }, [waiting, key])
  return waiting && quietKey === key
}

/** The file a model is writing right now, as the step row it is about to become. */
export function writingFileItem(file) {
  const parts = resolveExecutionToolLabelParts({ toolKind: file.toolKind, state: 'active', inputDetail: file.path })
  return {
    id: 'tool:writing-file', kind: 'tool', toolKind: file.toolKind, state: 'active', statusMark: '…',
    label: parts.label, verb: parts.verb, identity: parts.identity, inputDetail: file.path, accessibleStatus: '', expandable: false, evidenceSections: [],
  }
}

const HANDOVER_MS = 1_000

/** Keeps the writing row until its real step arrives (`stepCount` changes), so the chat never closes and reopens the gap. */
export function useWritingFile(file, stepCount) {
  const [held, setHeld] = useState(null)
  useEffect(() => {
    if (file) {
      setHeld({ file, stepCount })
      return undefined
    }
    const timer = setTimeout(() => setHeld(null), HANDOVER_MS)
    return () => clearTimeout(timer)
  }, [file, stepCount])
  return file || (held?.stepCount === stepCount ? held.file : null)
}
