import { createManagedRuntimeLifecycle } from './agent-managed-runtime-lifecycle.mjs'
import { createAgentOrphanReaper } from './agent-orphan-reaper.mjs'
import { recoverAgentRunProjections } from './agent-recovery.mjs'
import { finalizeInterruptedManagedRuns } from './agent-managed-restart-finalization.mjs'
import { pruneExpiredAgentProviderDiagnostics } from './agent-event-store.mjs'

export function startManagedRuntimeRecovery({
  db,
  diagnostics,
  ensureWorkspaceRecovery,
  now,
  registry,
  runService,
  scheduler,
  conversationLifecycle,
  eventStore,
  draft,
  conversationRepository,
} = {}) {
  const orphanReaper = createAgentOrphanReaper({
    scheduler,
    registry,
    runService,
    diagnostics,
    now,
  })
  const lifecycle = createManagedRuntimeLifecycle({
    scheduler,
    orphanReaper,
    ensureWorkspaceRecovery,
    finalizeInterruptedRuns: () => finalizeInterruptedManagedRuns({
      db, registry, runService, conversationLifecycle, eventStore, draft, conversationRepository }),
    recoverProjections: () => {
      pruneExpiredAgentProviderDiagnostics(db, { now: now() })
      return recoverAgentRunProjections(db, { diagnostics })
    },
  })
  void lifecycle.start().catch((error) => {
    console.warn('Managed agent runtime startup recovery failed.', error)
  })
  return lifecycle
}
