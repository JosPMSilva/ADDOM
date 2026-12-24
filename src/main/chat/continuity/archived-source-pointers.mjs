// The non-text sources one recorded event holds (images, documents, project-file
// reads, web pages), named by source_id so read_source can reopen them.
const line = value => String(value || '').replace(/[\r\n\t]+/g, ' ').slice(0, 160)
export function sourceArchivePointers(source) {
  const facts = (source.meta?.executionFacts || []).filter(f => f?.version === 1 && f.type === 'source_archive').map(f => f.payload)
  const attachments = source.attachmentArchives || (source.meta?.userContentParts || []).filter(p => p?.attachmentId).map(p => ({
    kind: p.type === 'image' ? 'image' : 'document', sourceId: `attachment:${p.attachmentId}`,
    attachmentId: p.attachmentId, description: p.filename || p.fileName || p.mediaType,
    sizeBytes: p.sizeBytes ?? null, contentHash: p.contentHash || null,
  }))
  const artifacts = (source.meta?.generatedArtifacts || []).filter(p => p?.attachmentId).map(p => ({ ...p,
    kind: p.kind === 'image' ? 'image' : 'document', sourceId: `attachment:${p.attachmentId}`,
    description: p.caption || p.fileName || p.mediaType,
  }))
  return [...facts, ...attachments, ...artifacts].filter(p => p && ['image', 'document', 'project_file', 'web_page'].includes(p.kind)).map(p => ({
    kind: p.kind, sourceId: p.sourceId || `chat_event:${source.eventId}`, originTurn: p.originTurn || source.turnId || '',
    ...(p.attachmentId ? { attachmentId: p.attachmentId, mediaType: p.mediaType || '' } : {}),
    ...(p.path ? { path: p.path } : {}), ...(p.contentHash ? { contentHash: p.contentHash } : {}),
    ...(p.url ? { url: p.url, fetchedAt: p.fetchedAt ?? source.createdAt, untrusted: true } : {}),
    description: line(p.description || p.path || p.url || p.kind), sizeBytes: p.sizeBytes ?? null,
    ...(p.responseBodyTruncated ? { responseBodyTruncated: true } : {}),
    disposition: 'covered_by_pointer',
  }))
}
