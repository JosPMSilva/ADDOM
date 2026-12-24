import { normalizeCanonicalRootEvent, CANONICAL_ROOT_EVENT_SCHEMA_VERSION } from '../../../common/chat/execution-event-contract.mjs'
import { createRootEventRepository } from '../../workspace/root-event-repository.mjs'
import { createCanonicalRootEventWriter } from '../canonical-root-event-writer.mjs'
import { contextOwner } from './context-owner-store.mjs'

export function contextNoticeWriter({ threadId, turnId, db }) {
  const owner = contextOwner(threadId, db)
  if (!owner) throw new Error('Context notice owner is unavailable')
  const repository = owner.kind === 'chat' ? createRootEventRepository(db) : null
  const append = draft => {
    if (repository) return repository.append({ ...draft, threadId })
    const now = Date.now(), localSequence = Number(db.prepare('SELECT COUNT(*) n FROM continuity_worker_notices WHERE owner_id=?').get(threadId).n) + 1
    const canonical = normalizeCanonicalRootEvent({ ...draft, schemaVersion: CANONICAL_ROOT_EVENT_SCHEMA_VERSION,
      localSequence, createdAt: now, updatedAt: now })
    const json = JSON.stringify(canonical)
    const write = db.prepare(`INSERT INTO continuity_worker_notices(owner_id,canonical_event_id,event_json,created_at)
      VALUES(?,?,?,?) ON CONFLICT(canonical_event_id) DO NOTHING`).run(threadId, canonical.canonicalEventId, json, canonical.occurredAt)
    return { inserted: !!write.changes, event: { canonical } }
  }
  return createCanonicalRootEventWriter({ threadId, projectId: owner.project_id, turnId,
    appendOne: (_threadId, draft) => append(draft), appendMany: (_threadId, drafts) => db.transaction(() => drafts.map(append))() })
}
