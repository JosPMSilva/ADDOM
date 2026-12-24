import path from 'node:path'

import { getDb } from '../memory/db.mjs'
import { getUserDataPath } from '../platform/electron-app.mjs'
import { createManagedAgentRuntime } from './agent-managed-runtime.mjs'
import { createAddomManagedAgentAdapter } from './providers/addom-managed-agent-adapter.mjs'
import { createAgentProviderRegistry } from './providers/agent-provider-registry.mjs'

let singleton = null
const createdListeners = new Set()

export function onManagedAgentRuntimeCreated(listener) {
  if (typeof listener !== 'function') return () => {}
  createdListeners.add(listener)
  if (singleton) {
    try { listener(singleton) } catch { /* non-fatal */ }
  }
  return () => { createdListeners.delete(listener) }
}

export function getManagedAgentRuntimeIfActive() {
  return singleton
}

export function getManagedAgentRuntime() {
  if (singleton) return singleton
  const adapterRegistry = createAgentProviderRegistry()
  adapterRegistry.register(createAddomManagedAgentAdapter())
  singleton = createManagedAgentRuntime({
    db: getDb(),
    adapterRegistry,
    workspaceStorageRoot: path.join(getUserDataPath(), 'agent-workspaces'),
  })
  for (const listener of [...createdListeners]) {
    try { listener(singleton) } catch { /* non-fatal */ }
  }
  return singleton
}

export async function shutdownManagedAgentRuntimeIfActive(reason = 'application_quit') {
  if (!singleton) return { stoppedRunIds: [] }
  try {
    await singleton.ready?.()
  } catch {
    // Shutdown still owns timers and workspaces after a failed startup recovery.
  }
  return singleton.shutdown({ reason })
}

export function resolveManagedAgentProjectId({ projectId = '', threadId = '' } = {}) {
  const explicit = String(projectId || '').trim()
  if (explicit) return explicit
  const row = getDb().prepare(`
    SELECT project_id FROM chat_threads WHERE id = ?
  `).get(String(threadId || '').trim())
  if (!row?.project_id) {
    throw new TypeError(`Cannot resolve an agent project for thread ${threadId || '(empty)'}`)
  }
  return String(row.project_id)
}

