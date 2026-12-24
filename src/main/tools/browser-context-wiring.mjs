import { BROWSER_EFFECT_ACTIONS, USER_TAB_HOUSEKEEPING_ACTIONS, isBrowserSessionGeneration } from '../../common/browser-action-evidence.mjs'
import { createBrowserContextService } from '../chat/continuity/browser-runtime-context.mjs'
import { recordBrowserAction } from './browser-action-evidence.mjs'
import { pageAddress } from './browser-tool-tabs.mjs'
import { randomUUID } from 'node:crypto'
import { browserContextMessage, browserSnapshots, placeBrowserContext } from '../chat/continuity/browser-runtime-context.mjs'

const MAX_SNAPSHOTS = 32

// Importing this module never opens a browser; main registers the reviewed host.
export function createBrowserContextWiring({ host, appendEvent, snapshotStore = null }) {
  for (const name of ['getBrowserToolSession', 'getBrowserTabEpoch', 'listSessionTabs', 'tabIdOf', 'notePageSource']) {
    if (typeof host?.[name] !== 'function') throw new TypeError(`Browser context needs host.${name}`)
  }
  if (typeof appendEvent !== 'function') throw new TypeError('Browser context needs a durable event writer')

  function sessionFor(threadId) {
    const session = host.getBrowserToolSession({ threadId })
    if (!session) return null
    const epoch = host.getBrowserTabEpoch({ threadId })
    if (!isBrowserSessionGeneration(epoch) || epoch !== session.tabEpoch) {
      throw new TypeError('Browser tab epoch is unavailable or changed')
    }
    return session
  }
  const service = createBrowserContextService({ getSession: sessionFor, listTabs: session => host.listSessionTabs(session) })
  const liveService = createBrowserContextService({ getSession: threadId => host.getBrowserToolSession({ threadId }),
    listTabs: session => host.listSessionTabs(session) })

  // One snapshot per user turn, kept for its rounds: the turn's tool results
  // carry the changes made during it. Earlier turns' snapshots stay in place.
  // They are saved too: after a restart, a history without them would shift every later row and
  // lose the provider's cache. A store that cannot be read or written never stops a request.
  const turnBlocks = new Map()
  const savedSnapshots = new Map()
  function heldFor(threadId) {
    if (turnBlocks.has(threadId) || !snapshotStore) return turnBlocks.get(threadId)
    let snapshots = []
    try { snapshots = snapshotStore.load(threadId) } catch { /* Sent without them, as before they were saved. */ }
    savedSnapshots.set(threadId, JSON.stringify(snapshots))
    const held = { turnId: '', block: null, snapshots }
    turnBlocks.set(threadId, held)
    return held
  }
  function keepSnapshots(threadId, snapshots) {
    if (!snapshotStore) return
    const json = JSON.stringify(snapshots)
    if ((savedSnapshots.get(threadId) ?? '[]') === json) return
    try {
      snapshotStore.save(threadId, snapshots)
      savedSnapshots.set(threadId, json)
    } catch { /* Tried again with the next request. */ }
  }
  function contextBlock(threadId) {
    try { return service.contextBlock(threadId) } catch {
      // Recording identity may be unavailable while the user's real tab list is
      // readable. Never label its epoch verified in this degraded snapshot.
      try {
        const fresh = liveService.snapshot(threadId, { identityAvailable: false })
        if (fresh.recording) return browserContextMessage(fresh)
      } catch { /* Keep the existing explicit unavailable block. */ }
      return browserContextMessage({ version: 1, state: 'unavailable', reason: 'browser_state_unavailable', tabs: [] })
    }
  }
  function prepareDispatch({ threadId, turnId = '', ownerKind = 'chat', messages = [] }) {
    if (ownerKind !== 'chat') return messages.filter(m => m.addomContext?.kind !== 'browser_runtime_state')
    if (!threadId) throw new TypeError('Browser context requires a chat owner')
    const held = heldFor(threadId)
    // The state is read once per turn, closed included: a browser opened later in the turn
    // never puts a snapshot before the request it already sent, and closing it keeps the
    // snapshots of earlier turns where they were. Browser tool results report the change.
    const block = turnId && held?.turnId === turnId ? held.block : contextBlock(threadId)
    const snapshots = browserSnapshots(messages, held?.snapshots, block, turnId).slice(-MAX_SNAPSHOTS)
    if (turnId) turnBlocks.set(threadId, { turnId, block, snapshots })
    const placed = placeBrowserContext(messages, snapshots, turnId)
    if (turnId) keepSnapshots(threadId, snapshots)
    return placed
  }

  // Call at the host's operation boundary, after page/element approval binding.
  // Reads keep f50 pageSource provenance and bypass this effect recorder.
  function captureAction({ threadId, turnId, ownerKind = 'chat', action, actor = 'assistant', target = { kind: 'none' }, pageSource }) {
    // UI state is not a user utterance or a synthetic model turn. Its host-only
    // correlation id keeps between-turn actions durable and off the chat timeline.
    if (!turnId && actor === 'user') turnId = `browser-ui:${randomUUID()}`
    if (ownerKind !== 'chat' || !threadId || !turnId) throw new TypeError('Browser effects require a chat owner and turn identity')
    if (!BROWSER_EFFECT_ACTIONS.has(action)) throw new TypeError('Not a browser effect action')
    const session = sessionFor(threadId)
    if (!session) throw new Error('No browser session for this chat owner')
    const receipt = pageSource || {}
    host.notePageSource(receipt, receipt.page || session.page)
    const { page, id: tabId, url: urlBefore } = receipt
    if (!page || host.tabIdOf(page) !== tabId || !host.listSessionTabs(session).some(t => t.id === tabId)) {
      throw new TypeError('Browser page receipt identity does not belong to this session')
    }
    const epoch = session.tabEpoch, capturedTarget = structuredClone(target)
    let used = false
    function assertBoundPage() {
      if (host.getBrowserTabEpoch({ threadId }) !== epoch || session.tabEpoch !== epoch) throw new Error('Browser tab epoch changed')
      // The receipt holds the tab's address as pageAddress reads it (a failed load's own address).
      if (page.isClosed?.() || pageAddress(page) !== urlBefore) throw new Error('Browser source page changed before the effect')
    }
    return async effect => {
      if (used) throw new Error('Browser action binding was already used')
      used = true
      return recordBrowserAction({ session: { tabEpoch: epoch }, tabId, sourceTurnId: turnId, actor, action, target: capturedTarget, urlBefore,
        persist: fact => appendEvent(threadId, { turnId, kind: 'browser_action',
          role: actor === 'user' ? 'user' : 'assistant', meta: { executionFacts: [fact] } }),
      }, async ({ actionId, dispatched }) => {
        assertBoundPage()
        return effect({ page, tabId, actionId, async dispatched() {
          assertBoundPage()
          await dispatched()
          // Persistence may yield to a user navigation. A refusal here remains
          // unknown, since the dispatched record is already durable.
          assertBoundPage()
        } })
      })
    }
  }

  async function noteUnrecordedUserTabAction({ threadId, marker }) {
    if (!threadId || marker?.version !== 1 || marker.type !== 'unrecorded_user_tab_action'
      || !isBrowserSessionGeneration(marker.attemptId) || !USER_TAB_HOUSEKEEPING_ACTIONS.has(marker.action)
      || !Number.isSafeInteger(marker.createdAt) || marker.createdAt < 1) return false
    // A gap marker, never executionFacts or a synthetic user request. Existing
    // browser_action timeline exclusion applies to it too.
    await appendEvent(threadId, { turnId: `browser-ui:${marker.attemptId}`, kind: 'browser_action', role: 'user',
      meta: { unrecordedUserTabAction: { version: 1, type: 'unrecorded_user_tab_action',
        attemptId: marker.attemptId, action: marker.action, createdAt: marker.createdAt } } })
    return true
  }
  return { prepareDispatch, captureAction, noteUnrecordedUserTabAction }
}
