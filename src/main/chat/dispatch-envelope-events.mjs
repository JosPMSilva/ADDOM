import { contextReductionBetween } from './dispatch-envelope-snapshot.mjs'
import { lastStoredDispatch, loadDispatchWithManifest, rememberStoredDispatch, storedDispatch } from './dispatch-manifest-store.mjs'

export function publicDispatchEnvelope(snapshot) {
  const publicSnapshot = { ...snapshot }
  delete publicSnapshot.manifest
  delete publicSnapshot.manifestStore
  return publicSnapshot
}

// Compares each dispatch with the one before it and stores it. The previous
// dispatch comes from this process or, after a restart, from the stored chain;
// `loadPrevious` replaces both. Rows store the manifest as a delta.
export function createDispatchEnvelopeObserver({ threadId, send = () => {}, persistTimelineEvent = () => {}, loadPrevious } = {}) {
  let previous, base = null, loaded = false
  return snapshot => {
    let comparisonState = 'available'
    if (!loaded) {
      loaded = true
      base = loadPrevious ? null : lastStoredDispatch(snapshot.ownerId || threadId)
      try {
        previous = loadPrevious ? loadPrevious() : base?.snapshot || loadDispatchWithManifest({ threadId })
      } catch { comparisonState = 'unavailable' }
    }
    if (previous && !Array.isArray(previous.manifest)) { previous = null; comparisonState = 'unavailable' }
    const contextReduction = contextReductionBetween(previous, snapshot)
    const stored = storedDispatch(snapshot, base)
    const meta = { threadId, turnId: snapshot.turnId, contextDispatch: stored, comparisonState,
      ...(contextReduction ? { contextReduction } : {}) }
    persistTimelineEvent('runtime_diagnostics', { role: 'system', content: '', meta })
    base = { snapshot, seq: stored.manifestStore?.seq ?? 0 }
    if (!loadPrevious) rememberStoredDispatch(snapshot.ownerId || threadId, snapshot, stored)
    send('chat:runtime-diagnostics', { ...meta, contextDispatch: publicDispatchEnvelope(snapshot) })
    previous = snapshot
  }
}
