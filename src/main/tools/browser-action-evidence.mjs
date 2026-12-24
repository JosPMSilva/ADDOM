import { createHash, randomUUID } from 'node:crypto'
import { browserContextOrigin, validBrowserActionEvidence, validBrowserActionTarget, isBrowserSessionGeneration,
  validBrowserActionEffects } from '../../common/browser-action-evidence.mjs'

const line = (value, limit) => String(value || '').replace(/\p{Cc}/gu, ' ').slice(0, limit)
export function browserSessionGeneration(session) {
  if (!session || typeof session !== 'object') throw new TypeError('A host browser session is required')
  // The host tab store restores tabEpoch with nextTabId before snapshots/actions.
  // Use that identity in evidence too; a second UUID would unlink restored tabs.
  if (!Object.hasOwn(session, 'tabEpoch')) session.tabEpoch = randomUUID()
  if (!isBrowserSessionGeneration(session.tabEpoch)) throw new TypeError('Invalid persisted browser session generation')
  return session.tabEpoch
}

function targetMetadata(target = { kind: 'none' }) {
  let result
  switch (target.kind) {
    case 'element': result = { kind: 'element', role: line(target.role, 32), name: line(target.name, 80),
      ...(typeof target.selector === 'string' && target.selector ? {
        selectorHash: createHash('sha256').update(target.selector).digest('hex') } : {}) }; break
    case 'project_file': result = { kind: 'project_file', path: target.path }; break
    case 'origin': result = { kind: 'origin', origin: browserContextOrigin(target.origin) }; break
    case 'tab': result = { kind: 'tab', id: target.id }; break
    case 'key': result = { kind: 'key', key: line(target.key, 32) }; break
    case 'none': result = { kind: 'none' }; break
  }
  if (!validBrowserActionTarget(result)) throw new TypeError('Invalid browser action target metadata')
  return result
}

function observedEffects(action, before, result) {
  const effects = result?.effects
  if (effects !== undefined && !validBrowserActionEffects(effects)) throw new TypeError('Invalid host browser action effects')
  if (action === 'click' || action === 'double_click' || action === 'press') {
    try {
      const from = new URL(before), to = new URL(result?.urlAfter)
      // Compare captured page identities before stripping paths/query data.
      // A false flag cannot erase an observed navigation.
      if (from.href !== to.href) return { formSubmission: effects?.formSubmission ?? false, navigation: true }
    } catch { /* unavailable identity is not evidence of navigation */ }
  }
  return effects
}

// persist must durably append the fact before resolving. The caller captures the
// originating page/tab before awaiting; never resolve it from the active tab later.
// Press/submit are supported only for actual host actions, never guessed from labels.
export async function recordBrowserAction(options, effect) {
  const { session, tabId, sourceTurnId, actor = 'assistant', action, urlBefore, persist } = options
  if (typeof persist !== 'function' || typeof effect !== 'function') throw new TypeError('Browser evidence needs a durable writer and effect')
  const payload = { actionId: randomUUID(), browserSessionGeneration: browserSessionGeneration(session), tabId,
    sourceTurnId, actor, action, target: targetMetadata(options.target), originBefore: browserContextOrigin(urlBefore),
    originAfter: 'unknown', outcome: 'not_executed', phase: 'prepared', createdAt: Date.now() }
  let last, dispatched = false
  async function write(update = {}) {
    const fact = { version: 1, type: 'browser_action', payload: { ...payload, ...update } }
    if (!validBrowserActionEvidence(fact)) throw new TypeError('Invalid host browser action evidence')
    await persist(structuredClone(fact))
    last = fact
  }
  await write()
  try {
    const result = await effect({ actionId: payload.actionId, async dispatched() {
      if (dispatched) throw new Error('Browser action was already dispatched')
      await write({ phase: 'dispatched', outcome: 'unknown' })
      dispatched = true
    } })
    if (!dispatched) throw new Error('Browser action completed without a dispatch marker')
    const effects = observedEffects(action, urlBefore, result)
    await write({ phase: 'settled', outcome: 'completed', originAfter: browserContextOrigin(result?.urlAfter),
      ...(result?.affectedTabId !== undefined ? { affectedTabId: result.affectedTabId } : {}),
      ...(effects !== undefined ? { effects } : {}) })
    return result?.value
  } catch (error) {
    // Never translate an uncertain effect into a safe-to-retry failure. If the
    // final write fails the already durable dispatched record remains unknown.
    if (last?.payload.phase === 'prepared' || last?.payload.phase === 'dispatched') {
      try { await write({ phase: 'settled', outcome: dispatched ? 'unknown' : 'not_executed' }) } catch { /* previous durable state remains authoritative */ }
    }
    const failure = error instanceof Error ? error : new Error('Browser action failed')
    if (last) failure.executionFacts = [structuredClone(last)]
    throw failure
  }
}
