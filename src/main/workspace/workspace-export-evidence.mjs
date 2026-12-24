import crypto from 'node:crypto'

const sha256 = value => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex')

function evidenceValue(evidence) {
  return evidence?.contextEvidence || evidence?.assistantNativeCapture || null
}

// The timeline keeps only a hash of a tool event's model evidence; the evidence itself is in the
// event's recorded source. An export carries it, so an imported chat replays the same calls.
// Evidence that no longer matches its hash stays behind.
export function attachExportEvidence(db, threadId, events = []) {
  const read = db.prepare('SELECT source_json FROM continuity_event_sources WHERE thread_id = ? AND event_id = ?')
  return events.map((event) => {
    const ref = event?.meta?.contextEvidenceRef
    if (ref?.version !== 1) return event
    let meta = {}
    try { meta = JSON.parse(read.get(threadId, event.eventId)?.source_json || '{}')?.meta || {} } catch { return event }
    const evidence = meta.contextEvidence ? { contextEvidence: meta.contextEvidence }
      : meta.assistantNativeCapture ? { assistantNativeCapture: meta.assistantNativeCapture } : null
    return evidence && sha256(evidenceValue(evidence)) === ref.sha256 ? { ...event, continuityEvidence: evidence } : event
  })
}

// Imported evidence is untrusted: only the two known shapes pass, only for an event that referred
// to evidence, and the recorded source judges the capture itself. The timeline's hash is taken
// again, since a portable export may have rewritten local paths in it.
export function withImportedEvidence({ continuityEvidence: raw } = {}, metaJson = '{}', canonical = null) {
  let meta = {}
  try { meta = JSON.parse(metaJson || '{}') || {} } catch { /* no meta, no evidence */ }
  const evidence = !raw || typeof raw !== 'object' || meta.contextEvidenceRef?.version !== 1 ? null
    : raw.contextEvidence && typeof raw.contextEvidence === 'object' ? { contextEvidence: raw.contextEvidence }
      : raw.assistantNativeCapture && typeof raw.assistantNativeCapture === 'object' ? { assistantNativeCapture: raw.assistantNativeCapture } : null
  if (!evidence) return { metaJson, canonical, evidence: null }
  const contextEvidenceRef = { version: 1, sha256: sha256(evidenceValue(evidence)) }
  const timeline = canonical?.payload?.timeline
  return {
    metaJson: JSON.stringify({ ...meta, contextEvidenceRef }),
    canonical: timeline?.meta ? { ...canonical, payload: { ...canonical.payload,
      timeline: { ...timeline, meta: { ...timeline.meta, contextEvidenceRef } } } } : canonical,
    evidence,
  }
}
