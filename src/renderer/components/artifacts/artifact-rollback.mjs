export async function rollbackArtifactRevisionWithConfirmation({
  project, filePath, revisionId, revisionNumber, t, confirm, rollback, isCurrent = () => true,
}) {
  if (!project || !filePath || !revisionId || revisionId === '__empty__') return null
  const approved = await confirm({
    title: t('artifactReview.rollbackTitle', { defaultValue: 'Restore revision?' }),
    message: t('artifactReview.rollbackMessage', {
      defaultValue: 'Restore revision {{rev}} to {{filePath}}? This replaces the current file on disk. Unsaved editor changes are not included.',
      rev: revisionNumber ?? '?', filePath,
    }),
    confirmLabel: t('artifactReview.restore', { defaultValue: 'Restore revision' }),
    cancelLabel: t('common.cancel', { defaultValue: 'Cancel' }),
    tone: 'warning',
  })
  if (!approved || !isCurrent()) return null
  return rollback(project, filePath, revisionId)
}

// The revision a file is compared against by default: the latest one before the head that was on
// disk. A staged suggestion never was, and a write that applied one holds the same change, so
// suggestions are skipped: the comparison shows what the change did to the file before it.
export function defaultCompareBase(revisions = []) {
  if (!revisions[0]) return null
  return revisions.slice(1).find((revision) => revision.source !== 'ai_suggestion')?.id ?? '__empty__'
}

// After a revision is deleted, From and To never end on the same revision: a deleted head moves to
// the newest one, and a base that was deleted or that the head now is moves to the default base
// below that head.
export function compareAfterRevisionDelete(revisions = [], { deletedId = '', headRevId = null, baseRevId = null } = {}) {
  const nextHead = deletedId === headRevId ? (revisions[0]?.id ?? null) : headRevId
  if (!nextHead) return { headRevId: null, baseRevId: null }
  if (deletedId !== baseRevId && baseRevId !== nextHead) return { headRevId: nextHead, baseRevId }
  const at = revisions.findIndex((revision) => revision.id === nextHead)
  return { headRevId: nextHead, baseRevId: defaultCompareBase(revisions.slice(Math.max(0, at))) }
}
