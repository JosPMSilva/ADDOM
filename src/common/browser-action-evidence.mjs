// Host-produced identities and outcomes only. Never infer execution from prose.
export const BROWSER_EFFECT_ACTIONS = new Set(['click', 'type', 'fill_form', 'select_option', 'press', 'submit', 'upload_file',
  'double_click', 'right_click', 'drag', 'answer_dialog', 'answer_download', 'execute_js', 'navigate', 'open_file', 'new_tab', 'close_tab', 'switch_tab', 'move_tab'])
export const USER_TAB_HOUSEKEEPING_ACTIONS = new Set(['new_tab', 'switch_tab', 'close_tab', 'move_tab', 'open_file'])
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i
export const isBrowserSessionGeneration = value => typeof value === 'string' && UUID.test(value)
const HASH = /^[a-f0-9]{64}$/
const text = (s, max) => typeof s === 'string' && s.length <= max && !/\p{Cc}/u.test(s)
const keys = (o, allowed) => o && typeof o === 'object' && !Array.isArray(o) && Object.keys(o).every(k => allowed.includes(k))
export function normalizeUserTabRecordingState(value) {
  if (value?.version !== 1 || value.state !== 'incomplete' || value.reason !== 'unrecorded_user_tab_action'
    || !Number.isSafeInteger(value.unrecordedCount) || value.unrecordedCount < 1
    || !USER_TAB_HOUSEKEEPING_ACTIONS.has(value.lastAction) || !UUID.test(value.lastAttemptId || '')
    || typeof value.lastMarkerPersisted !== 'boolean' || !Number.isSafeInteger(value.updatedAt) || value.updatedAt < 1) return null
  return { version: 1, state: 'incomplete', reason: 'unrecorded_user_tab_action', unrecordedCount: value.unrecordedCount,
    lastAction: value.lastAction, lastAttemptId: value.lastAttemptId, lastMarkerPersisted: value.lastMarkerPersisted, updatedAt: value.updatedAt }
}
export const validBrowserActionEffects = effects => keys(effects, ['navigation', 'formSubmission'])
  && typeof effects.navigation === 'boolean' && typeof effects.formSubmission === 'boolean'

export const isBrowserRuntimeContextMessage = message => message?.addomContext?.kind === 'browser_runtime_state'
  && message.addomContext.ephemeral === true
export const isBrowserRuntimeContextEvent = event => isBrowserRuntimeContextMessage(event?.meta?.contextEvidence?.message)
  || isBrowserRuntimeContextMessage(event?.meta?.modelHistorySnapshot?.message)

export function browserContextOrigin(value) {
  if (typeof value !== 'string') return 'unknown'
  if (['local_file', 'unknown'].includes(value)) return value
  if (/^(?:file:|[a-z]:[\\/]|\\\\)/i.test(value)) return 'local_file'
  if (value === 'about:blank') return value
  try {
    const url = new URL(value)
    return ['http:', 'https:'].includes(url.protocol) && url.origin.length <= 256 ? url.origin : 'unknown'
  } catch { return 'unknown' }
}

export function validBrowserActionTarget(target) {
  if (!target || typeof target !== 'object') return false
  switch (target.kind) {
    case 'element': return keys(target, ['kind', 'role', 'name', 'selectorHash'])
      && text(target.role, 32) && text(target.name, 80) && (!target.selectorHash || HASH.test(target.selectorHash))
    case 'project_file': return keys(target, ['kind', 'path']) && text(target.path, 256) && !!target.path
      && !/^(?:[a-z]:|[/\\])/i.test(target.path) && !target.path.split(/[\\/]/).some(s => s === '..' || s === '.')
    case 'origin': return keys(target, ['kind', 'origin']) && target.origin === browserContextOrigin(target.origin)
    case 'tab': return keys(target, ['kind', 'id']) && Number.isSafeInteger(target.id) && target.id > 0
    case 'key': return keys(target, ['kind', 'key']) && text(target.key, 32) && !!target.key
    case 'none': return keys(target, ['kind'])
    default: return false
  }
}

export function validBrowserActionEvidence(fact, { turnId } = {}) {
  if (fact?.version !== 1 || fact.type !== 'browser_action') return false
  const p = fact.payload
  if (!keys(p, ['actionId', 'browserSessionGeneration', 'tabId', 'sourceTurnId', 'actor', 'action',
    'target', 'originBefore', 'originAfter', 'outcome', 'phase', 'createdAt', 'affectedTabId', 'effects'])) return false
  return UUID.test(p.actionId || '') && UUID.test(p.browserSessionGeneration || '')
    && Number.isSafeInteger(p.tabId) && p.tabId > 0 && text(p.sourceTurnId, 512) && !!p.sourceTurnId
    && (!turnId || p.sourceTurnId === turnId) && ['assistant', 'user'].includes(p.actor)
    && BROWSER_EFFECT_ACTIONS.has(p.action) && validBrowserActionTarget(p.target)
    && (p.effects === undefined || validBrowserActionEffects(p.effects))
    && (p.affectedTabId === undefined || Number.isSafeInteger(p.affectedTabId) && p.affectedTabId > 0)
    && (p.action !== 'new_tab' || p.outcome !== 'completed' || Number.isSafeInteger(p.affectedTabId))
    && p.originBefore === browserContextOrigin(p.originBefore) && p.originAfter === browserContextOrigin(p.originAfter)
    && Number.isSafeInteger(p.createdAt) && p.createdAt > 0
    && ((p.phase === 'prepared' && p.outcome === 'not_executed')
      || (p.phase === 'dispatched' && p.outcome === 'unknown')
      || (p.phase === 'settled' && ['completed', 'unknown', 'not_executed'].includes(p.outcome)))
}
