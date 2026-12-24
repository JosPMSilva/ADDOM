import { formatDateTime } from '../../i18n/formatters.mjs'

export function sourceLabel(t, source) {
  if (source === 'baseline') return t('artifacts.revisionSource.baseline', { defaultValue: 'baseline' })
  if (source === 'manual_rollback') return t('artifacts.revisionSource.rollback', { defaultValue: 'rollback' })
  if (source === 'ai_suggestion') return t('artifacts.revisionSource.suggestion', { defaultValue: 'suggestion' })
  if (source === 'ai_write') return t('artifacts.revisionSource.aiWrite', { defaultValue: 'AI write' })
  if (source === 'manual_edit') return t('artifactReview.editor', { defaultValue: 'You (editor)' })
  return t('artifactReview.change', { defaultValue: 'Change' })
}

/** The message that led to a turn's edits, on one line. Empty for edits outside a chat and deleted threads. */
export function revisionMessageLabel(revision) {
  return String(revision?.origin_message || '').replace(/\s+/g, ' ').trim()
}

export function revisionProvenanceLabel(t, revision, locale) {
  const threadTitle = String(revision?.origin_thread_title || revision?.origin_thread_id || '').trim()
  if (!threadTitle) return ''
  if (revision?.origin_thread_state === 'deleted') {
    return t('artifacts.revisionOrigin.deletedThread', {
      defaultValue: 'Deleted thread “{{threadTitle}}” · {{date}}',
      threadTitle,
      date: formatDateTime(revision.origin_thread_deleted_at, { locale, fallback: '-', dateStyle: 'medium' }),
    })
  }
  return t('artifacts.revisionOrigin.thread', { defaultValue: 'Thread “{{threadTitle}}”', threadTitle })
}

/** What a history line is called: the request that led to it, or who else changed the file. */
export function revisionGroupTitle(t, group, locale) {
  const [revision] = group.revisions
  if (group.kind === 'original') return t('artifacts.timeline.original', { defaultValue: 'Original file' })
  if (group.kind === 'outside') return t('artifacts.timeline.outside', { defaultValue: 'Changed outside ADDOM' })
  if (group.kind === 'manual') return t('artifacts.timeline.yourEdits', { defaultValue: '{count, plural, one {Your edit} other {Your edits}}', count: group.revisions.length })
  if (group.kind === 'restore') {
    const rev = /\brev (\d+)/.exec(String(revision.note || ''))?.[1]
    return rev
      ? t('artifacts.timeline.restored', { defaultValue: 'Restored rev {{rev}}', rev })
      : t('artifacts.timeline.restore', { defaultValue: 'Restore' })
  }
  return revisionMessageLabel(revision)
    || revisionProvenanceLabel(t, revision, locale)
    || t('artifacts.timeline.noThread', { defaultValue: 'Edits outside a chat' })
}
