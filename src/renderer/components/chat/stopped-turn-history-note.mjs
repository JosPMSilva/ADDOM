import { EXECUTION_CAPABILITY_PROFILES } from '../../../common/chat/execution-capabilities.mjs'
import { collectExecutionToolItems } from './execution-collapsed-summary.mjs'
import { buildExecutionStreamItems } from './live-execution-stream-items.mjs'
import { browserActionSelector } from './browser-action-labels.mjs'
import { resolveStoppedToolState, withExecutionLabelLanguage } from './live-execution-stream-labels.mjs'
import { canContinueExecutionTurn } from './interrupted-turn-action.mjs'

const STOPPED_TURN_STATUSES = new Set(['cancelled', 'canceled', 'interrupted'])
const FINISHED_ACTION_STATES = new Set(['succeeded', 'done', 'completed', 'success'])
const FAILED_ACTION_STATES = new Set(['failed', 'error'])
const MAX_NOTE_ACTIONS = 12
const MAX_ACTION_IDENTITY_LENGTH = 200

function normalizeText(value = '') {
  return String(value || '').replace(/\s+/g, ' ').trim()
}

function describeActionState(item = {}) {
  const state = normalizeText(item.state).toLowerCase()
  if (FINISHED_ACTION_STATES.has(state)) return 'finished'
  if (resolveStoppedToolState(state)) return 'started, then stopped with the turn; it may have partly run'
  if (item.statusMark === '–') return 'not run'
  if (FAILED_ACTION_STATES.has(state)) return 'failed'
  return 'was still in progress when the turn stopped and may not have finished'
}

// The note goes to the model, so its labels stay English: UI-language labels would steer the reply language.
function listTurnActions(turn = {}) {
  return withExecutionLabelLanguage('en', () => listTurnActionsInCurrentLanguage(turn))
}

function listTurnActionsInCurrentLanguage(turn = {}) {
  const items = buildExecutionStreamItems(turn, EXECUTION_CAPABILITY_PROFILES.reasoning_and_tools)
  return collectExecutionToolItems({ items })
    .filter((item) => item.toolKind !== 'command_summary')
    .map((item) => {
      // A browser step's label says what was done; the model also gets the selector it used, which the row leaves to its details.
      const identity = normalizeText(item.fullIdentity || (item.toolKind === 'browser' ? '' : item.identity)).slice(0, MAX_ACTION_IDENTITY_LENGTH)
      const kind = normalizeText(item.toolKind).replace(/_/g, ' ') || 'tool'
      // Terminal setup and literal input have no command identity. Their display
      // label describes the action without including private terminal input.
      const selector = item.toolKind === 'browser' && !identity ? browserActionSelector(item.toolInput) : ''
      const description = identity || normalizeText(selector ? `${item.label} (${selector})` : item.label).slice(0, MAX_ACTION_IDENTITY_LENGTH) || kind
      return `- ${kind}: ${description} (${describeActionState(item)})`
    })
}

/**
 * Application context records what ran and what stopped independently of
 * any assistant reply, including turns that never produced a reply.
 */
export function buildStoppedTurnHistoryNote(turn = null) {
  if (!turn || typeof turn !== 'object') return ''
  const hitRoundLimit = turn.status === 'error' && canContinueExecutionTurn(turn)
  if (!hitRoundLimit && !STOPPED_TURN_STATUSES.has(normalizeText(turn.status).toLowerCase())) return ''
  const actions = listTurnActions(turn)
  const shown = actions.slice(0, MAX_NOTE_ACTIONS)
  const hidden = actions.length - shown.length
  const lines = [
    hitRoundLimit ? '(This reply reached the tool-round limit before it finished.' : '(This reply was stopped before it finished.',
    ...(shown.length > 0
      ? [
        'Actions it had already started:',
        ...shown,
        ...(hidden > 0 ? [`- and ${hidden} more`] : []),
      ]
      : ['It had not run any action.']),
    'Do not resume or repeat its actions unless the user asks.)',
  ]
  return lines.join('\n')
}

function buildCompletedTurnHistoryNote(turn) {
  if (!turn || !['done', 'completed', 'ok'].includes(normalizeText(turn.status).toLowerCase())) return ''
  const actions = listTurnActions(turn)
  return [
    '(Recorded actions for this previous turn; the assistant report alone is not execution evidence:',
    ...(actions.length > 0 ? actions.slice(-MAX_NOTE_ACTIONS) : ['No actions were recorded.']),
    ...(actions.length > MAX_NOTE_ACTIONS ? [`${actions.length - MAX_NOTE_ACTIONS} earlier actions omitted.`] : []),
    ')',
  ].join('\n')
}

/** Attach application-owned evidence without changing any authored message content. */
export function attachTurnExecutionNotes(historyMessages = [], liveExecution = null) {
  const turnsById = liveExecution?.turnsById && typeof liveExecution.turnsById === 'object'
    ? liveExecution.turnsById
    : {}
  const messages = Array.isArray(historyMessages) ? historyMessages : []
  const noteByTurnId = new Map()
  for (const message of messages) {
    const turnId = normalizeText(message?.addomHistory?.turnId)
    if (!turnId || noteByTurnId.has(turnId)) continue
    const note = buildStoppedTurnHistoryNote(turnsById[turnId]) || buildCompletedTurnHistoryNote(turnsById[turnId])
    if (note) noteByTurnId.set(turnId, note)
  }
  if (noteByTurnId.size === 0) return messages

  const lastIndexByTurnId = new Map()
  messages.forEach((message, index) => {
    const turnId = normalizeText(message?.addomHistory?.turnId)
    if (noteByTurnId.has(turnId)) lastIndexByTurnId.set(turnId, index)
  })

  const out = []
  messages.forEach((message, index) => {
    const turnId = normalizeText(message?.addomHistory?.turnId)
    if (lastIndexByTurnId.get(turnId) !== index) {
      out.push(message)
      return
    }
    const note = noteByTurnId.get(turnId)
    out.push({ ...message, addomHistory: { ...message.addomHistory, executionNote: note } })
  })
  return out
}
