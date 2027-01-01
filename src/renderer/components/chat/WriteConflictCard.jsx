import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { highlightCode, useHighlightLanguagesVersion } from './composer-highlight.mjs'
import { computeLineDiff } from '../diff/line-diff.mjs'
import { DiffLine, DiffStats } from '../diff/DiffComponents.jsx'
import { DIFF_LINE_RAIL_TRACK } from '../diff/diff-hunk-grouping.mjs'
import { inferLanguage } from '../diff/diff-line-format.mjs'
import { buildMergePreviewSections } from './write-conflict-preview.mjs'
import { getBlockRenderMetrics } from './code-block-rendering.mjs'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import ActionButton from '../ui/ActionButton.jsx'
import PromptSurface from '../ui/PromptSurface.jsx'
import { ShortcutEnterChip, ShortcutEscChip } from '../ui/ShortcutChips.jsx'
import { useCardShortcuts } from '../use-card-shortcuts.mjs'
import Icon from '../ui/Icon.jsx'

function MergeDiffView({ prevContent, newContent, label, noChangesLabel = 'No changes detected.', filePath = '' }) {
  const { t } = useRendererTranslation(['core'])
  const diff = useMemo(
    () => computeLineDiff(prevContent ?? '', newContent ?? ''),
    [prevContent, newContent],
  )

  const codeLanguage = useMemo(() => inferLanguage(filePath), [filePath])
  const grammarVersion = useHighlightLanguagesVersion()

  const [expandedSet, setExpandedSet] = useState(() => new Set())

  const toggleExpand = useCallback((segIndex) => {
    setExpandedSet((prev) => {
      const next = new Set(prev)
      if (next.has(segIndex)) next.delete(segIndex)
      else next.add(segIndex)
      return next
    })
  }, [])

  const baseRows = useMemo(() => {
    const result = []
    diff.forEach((seg, si) => {
      if (seg.type === 'ellipsis' && expandedSet.has(si) && Array.isArray(seg.hiddenLines) && seg.hiddenLines.length > 0) {
        for (const line of seg.hiddenLines) {
          result.push({ key: `${si}-exp-${line.oldLine ?? line.newLine}`, type: 'unchanged', oldLine: line.oldLine, newLine: line.newLine, text: line.text })
        }
      } else {
        seg.lines.forEach((line, li) => {
          result.push({
            key: `${si}-${li}`,
            type: seg.type,
            oldLine: line.oldLine,
            newLine: line.newLine,
            text: line.text,
            unchangedCount: seg.hiddenLines?.length || 0,
            expandable: seg.type === 'ellipsis' && Array.isArray(seg.hiddenLines) && seg.hiddenLines.length > 0,
            segIndex: si,
          })
        })
      }
    })
    return result
  }, [diff, expandedSet])

  const joinedText = useMemo(
    () => baseRows.map((r) => String(r.text ?? '')).join('\n'),
    [baseRows],
  )
  const { highlightEnabled } = useMemo(
    () => getBlockRenderMetrics(joinedText),
    [joinedText],
  )

  const rows = useMemo(
    () => baseRows.map((row) => {
      const canHighlight = highlightEnabled && row.type !== 'ellipsis' && String(row.text ?? '').trim().length > 0
      return {
        ...row,
        highlightedHtml: canHighlight ? highlightCode(row.text, codeLanguage) : '',
      }
    }),
    // grammarVersion: rows shown plain are highlighted once their grammar loads.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [baseRows, highlightEnabled, codeLanguage, grammarVersion],
  )

  const lineNumberDigits = useMemo(() => {
    let largest = 0
    for (const row of rows) {
      largest = Math.max(largest, Number(row.oldLine || 0) || 0, Number(row.newLine || 0) || 0)
    }
    return Math.max(2, String(largest || 0).length)
  }, [rows])

  const gridTemplate = useMemo(
    () => `calc(${lineNumberDigits}ch + 1.75rem) ${DIFF_LINE_RAIL_TRACK} minmax(0, 1fr)`,
    [lineNumberDigits],
  )

  return (
    <div>
      <p className="chat-typo-conflict-diff-label mb-1.5 font-display font-medium tracking-normal text-text-secondary">{label}</p>
      <div className="chat-typo-conflict-diff-body max-h-[60vh] overflow-auto rounded-lg border border-surface-border bg-surface font-mono">
        {diff.length === 0 ? (
          <p className="text-text-muted px-4 py-3">{noChangesLabel}</p>
        ) : (
          <pre className="m-0 px-1 py-1">
            <code className="block font-mono">
              {rows.map((row) => (
                <DiffLine
                  key={row.key}
                  type={row.type}
                  oldLine={row.oldLine}
                  newLine={row.newLine}
                  text={row.text}
                  unchangedCount={row.unchangedCount}
                  highlightedHtml={row.highlightedHtml}
                  gridTemplate={gridTemplate}
                  expandable={row.expandable}
                  onToggleExpand={row.expandable ? () => toggleExpand(row.segIndex) : undefined}
                  changeLabel={row.type === 'added'
                    ? t('core:chat.diff.addedLine', { defaultValue: 'Added line' })
                    : row.type === 'removed'
                      ? t('core:chat.diff.removedLine', { defaultValue: 'Removed line' })
                      : ''}
                />
              ))}
            </code>
          </pre>
        )}
      </div>
      <DiffStats diff={diff} />
    </div>
  )
}

function SpinnerIcon() {
  return (
    <Icon name="circle-notch" size={16} className="animate-spin text-accent" />
  )
}

function CheckIcon() {
  return (
    <Icon name="check" size={14} className="text-success-soft" />
  )
}

export default function WriteConflictCard({
  conflict,
  projectFolder = '',
  providerId = '',
  model = '',
  onResolve,
  onDismiss,
  onSetMergeProposal,
}) {
  const { t } = useRendererTranslation(['core'])
  const [showPreMergePreview, setShowPreMergePreview] = useState(false)
  const [confirmDismiss, setConfirmDismiss] = useState(false)
  const [preMergeContext, setPreMergeContext] = useState({ status: 'idle', baseContent: '', oursContent: '', theirsContent: '' })
  const [revisionPreview, setRevisionPreview] = useState({
    status: 'idle',
    error: '',
    oursLoaded: false,
    oursContent: '',
    theirsLoaded: false,
    theirsContent: '',
  })

  const status = conflict?.mergeProposal?.status || 'idle'
  const errorKind = String(conflict?.mergeProposal?.errorKind || '').trim()
  const isResolved = conflict?.resolved === true
  const mergedContent = String(conflict?.mergeProposal?.content || '')
  const isStaleMergeError = (
    errorKind === 'changed_since_conflict'
    || errorKind === 'disk_changed_since_conflict'
    || errorKind === 'missing_latest_revision'
  )

  useEffect(() => {
    if (status !== 'ready' || !mergedContent) {
      setRevisionPreview({
        status: 'idle',
        error: '',
        oursLoaded: false,
        oursContent: '',
        theirsLoaded: false,
        theirsContent: '',
      })
      return
    }

    const artifactsApi = window?.addom?.artifacts
    if (typeof artifactsApi?.getRevision !== 'function') {
      setRevisionPreview({
        status: 'error',
        error: t('core:chat.writeConflict.errors.revisionPreviewUnavailable', { defaultValue: 'Revision preview is unavailable in this renderer session.' }),
        oursLoaded: false,
        oursContent: '',
        theirsLoaded: false,
        theirsContent: '',
      })
      return
    }

    let cancelled = false
    setRevisionPreview((current) => ({
      ...current,
      status: 'loading',
      error: '',
    }))

    async function loadRevisionPreview() {
      try {
        const [oursRevision, theirsRevision] = await Promise.all([
          conflict?.newRevId ? artifactsApi.getRevision(conflict.newRevId) : Promise.resolve(null),
          conflict?.conflictActualRevId ? artifactsApi.getRevision(conflict.conflictActualRevId) : Promise.resolve(null),
        ])
        if (cancelled) return
        setRevisionPreview({
          status: 'ready',
          error: '',
          oursLoaded: !!conflict?.newRevId,
          oursContent: String(oursRevision?.content ?? ''),
          theirsLoaded: !!conflict?.conflictActualRevId,
          theirsContent: String(theirsRevision?.content ?? ''),
        })
      } catch (err) {
        if (cancelled) return
        setRevisionPreview({
          status: 'error',
          error: String(err?.message || t('core:chat.writeConflict.errors.loadRevisionPreviewFailed', { defaultValue: 'Could not load revision preview.' })),
          oursLoaded: false,
          oursContent: '',
          theirsLoaded: false,
          theirsContent: '',
        })
      }
    }

    void loadRevisionPreview()
    return () => {
      cancelled = true
    }
  }, [status, mergedContent, conflict?.newRevId, conflict?.conflictActualRevId, t])

  useEffect(() => {
    if (!showPreMergePreview) return
    const artifactsApi = window?.addom?.artifacts
    if (typeof artifactsApi?.getRevision !== 'function') {
      setPreMergeContext((c) => ({ ...c, status: 'unavailable' }))
      return
    }
    let cancelled = false
    setPreMergeContext((c) => ({ ...c, status: 'loading' }))
    async function load() {
      try {
        const [base, ours, theirs] = await Promise.all([
          conflict?.conflictBaseRevId ? artifactsApi.getRevision(conflict.conflictBaseRevId) : Promise.resolve(null),
          conflict?.newRevId ? artifactsApi.getRevision(conflict.newRevId) : Promise.resolve(null),
          conflict?.conflictActualRevId ? artifactsApi.getRevision(conflict.conflictActualRevId) : Promise.resolve(null),
        ])
        if (cancelled) return
        setPreMergeContext({
          status: 'ready',
          baseContent: String(base?.content ?? ''),
          oursContent: String(ours?.content ?? ''),
          theirsContent: String(theirs?.content ?? ''),
        })
      } catch {
        if (!cancelled) setPreMergeContext((c) => ({ ...c, status: 'error' }))
      }
    }
    void load()
    return () => { cancelled = true }
    // Not the loading status itself: this effect sets it, and running again would drop the load it started.
  }, [showPreMergePreview, conflict?.conflictBaseRevId, conflict?.newRevId, conflict?.conflictActualRevId])

  const previewSections = useMemo(
    () => buildMergePreviewSections({
      mergedContent,
      oursLoaded: revisionPreview.oursLoaded,
      oursContent: revisionPreview.oursContent,
      theirsLoaded: revisionPreview.theirsLoaded,
      theirsContent: revisionPreview.theirsContent,
    }),
    [mergedContent, revisionPreview],
  )

  const handleRequestMerge = useCallback(async () => {
    if (!conflict?.id) return
    onSetMergeProposal?.(conflict.id, {
      status: 'loading',
      content: '',
      explanation: '',
      error: '',
      errorKind: '',
    })

    try {
      const result = await window.addom.artifacts.requestMergeProposal(projectFolder, {
        conflictBaseRevId: conflict.conflictBaseRevId,
        conflictActualRevId: conflict.conflictActualRevId,
        newRevId: conflict.newRevId,
        filePath: conflict.filePath,
        providerId,
        model,
      })

      if (result?.ok) {
        onSetMergeProposal?.(conflict.id, {
          status: 'ready',
          content: result.mergedContent || '',
          explanation: result.explanation || '',
          error: '',
          errorKind: '',
          generatedAt: Date.now(),
        })
        return
      }

      onSetMergeProposal?.(conflict.id, {
        status: 'error',
        content: '',
        explanation: '',
        error: result?.error || t('core:chat.writeConflict.errors.unknown', { defaultValue: 'Unknown error' }),
        errorKind: 'request_failed',
        generatedAt: Date.now(),
      })
    } catch (err) {
      onSetMergeProposal?.(conflict.id, {
        status: 'error',
        content: '',
        explanation: '',
        error: String(err?.message || t('core:chat.writeConflict.errors.requestFailed', { defaultValue: 'Request failed' })),
        errorKind: 'request_failed',
        generatedAt: Date.now(),
      })
    }
  }, [conflict, model, onSetMergeProposal, projectFolder, providerId, t])

  const setApplyError = useCallback((message, nextErrorKind = 'apply_failed') => {
    if (!conflict?.id) return
    onSetMergeProposal?.(conflict.id, {
      status: 'error',
      content: conflict?.mergeProposal?.content || '',
      explanation: conflict?.mergeProposal?.explanation || '',
      error: String(message || t('core:chat.writeConflict.errors.applyFailed', { defaultValue: 'Failed to apply merge resolution.' })),
      errorKind: String(nextErrorKind || 'apply_failed'),
      generatedAt: conflict?.mergeProposal?.generatedAt || Date.now(),
    })
  }, [conflict, onSetMergeProposal, t])

  const handleAcceptMerge = useCallback(async () => {
    if (!conflict?.id || !conflict?.mergeProposal?.content) return

    try {
      const result = await window.addom.artifacts.applyMergeResolution(projectFolder, {
        filePath: conflict.filePath,
        mergedContent: conflict.mergeProposal.content,
        conflictId: conflict.id,
        conflictBaseRevId: conflict.conflictBaseRevId,
        conflictActualRevId: conflict.conflictActualRevId,
        newRevId: conflict.newRevId,
      })

      if (result?.ok) {
        onResolve?.(conflict.id)
        return
      }

      setApplyError(
        result?.error || t('core:chat.writeConflict.errors.applyFailed', { defaultValue: 'Failed to apply merge resolution.' }),
        result?.reason || 'apply_failed',
      )
    } catch (err) {
      setApplyError(String(err?.message || t('core:chat.writeConflict.errors.applyFailed', { defaultValue: 'Failed to apply merge resolution.' })), 'apply_failed')
    }
  }, [conflict, onResolve, projectFolder, setApplyError, t])

  const handleDismiss = useCallback(() => {
    if (!confirmDismiss) {
      setConfirmDismiss(true)
      return
    }
    onDismiss?.(conflict?.id)
  }, [conflict?.id, onDismiss, confirmDismiss])

  // Enter takes the step the card offers now; Escape dismisses, or backs out of a dismiss that is
  // waiting for its confirmation. The card does not take focus: it answers once the user is in it.
  const cardRef = useRef(null)
  const enterStep = confirmDismiss ? 'confirm'
    : status === 'idle' ? (providerId && model ? 'merge' : '')
    : status === 'error' ? (isStaleMergeError ? '' : errorKind === 'apply_failed' ? 'apply' : 'merge')
    : status === 'ready' && mergedContent ? 'apply' : ''
  useCardShortcuts(cardRef, {
    active: !isResolved && status !== 'loading',
    onEnter: { confirm: handleDismiss, merge: handleRequestMerge, apply: handleAcceptMerge }[enterStep] || null,
    onEscape: confirmDismiss ? () => setConfirmDismiss(false) : handleDismiss,
  })
  const mainAction = confirmDismiss
    ? { step: 'confirm', run: handleDismiss, label: t('core:chat.writeConflict.confirm', { defaultValue: 'Confirm' }) }
    : status === 'idle'
      ? { step: 'merge', run: handleRequestMerge, disabled: !providerId || !model, label: t('core:chat.writeConflict.aiMerge', { defaultValue: 'Preview AI merge' }) }
      : status === 'error' && !isStaleMergeError
        ? errorKind === 'apply_failed'
          ? { step: 'apply', run: handleAcceptMerge, label: t('core:chat.writeConflict.tryAgain', { defaultValue: 'Try Again' }) }
          : { step: 'merge', run: handleRequestMerge, label: t('core:chat.writeConflict.retry', { defaultValue: 'Retry' }) }
        : status === 'ready' && mergedContent
          ? { step: 'apply', run: handleAcceptMerge, label: t('core:chat.writeConflict.accept', { defaultValue: 'Accept' }) }
          : null

  if (isResolved) {
    return (
      <PromptSurface tone="success" className="my-2 px-3 py-2">
        <div className="chat-typo-conflict-resolved flex items-center gap-2 text-text-secondary">
          <CheckIcon />
          <span>{t('core:chat.writeConflict.resolved', { defaultValue: 'Resolved {{path}}', path: conflict.filePath })}</span>
        </div>
      </PromptSurface>
    )
  }

  return (
    <PromptSurface ref={cardRef} tabIndex={-1} tone="warning" className="mt-2 last:mb-5 space-y-1.5 pb-1 focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-accent/60">
      {/* Header row */}
      <div className="space-y-1">
        <h2 className="chat-typo-exec-row-label font-medium">{t('core:chat.writeConflict.conflictBadge', { defaultValue: 'Conflicting edits' })}</h2>
        <p className="chat-typo-conflict-header-path select-text break-all font-mono">{conflict.filePath}</p>
      </div>

      {/* Idle state */}
      {status === 'idle' && showPreMergePreview && (
        <div className="space-y-2">
          {preMergeContext.status === 'loading' && (
            <p className="chat-typo-conflict-status text-text-muted">{t('core:chat.writeConflict.loading', { defaultValue: 'Loading...' })}</p>
          )}

          {preMergeContext.status === 'error' && (
            <p className="chat-typo-conflict-status text-text-muted">{t('core:chat.writeConflict.errors.loadRevisionContextFailed', { defaultValue: 'Could not load revision context.' })}</p>
          )}

          {preMergeContext.status === 'ready' && (
            <div className="space-y-2">
              {preMergeContext.oursContent && (
                <MergeDiffView
                  prevContent={preMergeContext.baseContent}
                  newContent={preMergeContext.oursContent}
                  label={t('core:chat.writeConflict.labels.yoursVsBase', { defaultValue: 'Your changes vs. base' })}
                  noChangesLabel={t('core:toolApprovalOverlay.diff.noChanges', { defaultValue: 'No changes detected.' })}
                  filePath={conflict.filePath}
                />
              )}
              {preMergeContext.theirsContent && (
                <MergeDiffView
                  prevContent={preMergeContext.baseContent}
                  newContent={preMergeContext.theirsContent}
                  label={t('core:chat.writeConflict.labels.theirsVsBase', { defaultValue: 'Other changes vs. base' })}
                  noChangesLabel={t('core:toolApprovalOverlay.diff.noChanges', { defaultValue: 'No changes detected.' })}
                  filePath={conflict.filePath}
                />
              )}
            </div>
          )}
        </div>
      )}

      {/* Loading state */}
      {status === 'loading' && (
        <div className="chat-typo-conflict-status flex items-center gap-2 text-text-muted">
          <SpinnerIcon />
          <span>{t('core:chat.writeConflict.generatingMerge', { defaultValue: 'Generating merge...' })}</span>
        </div>
      )}

      {/* Error state */}
      {status === 'error' && (
        <p className="chat-typo-conflict-status text-danger">{conflict.mergeProposal?.error || t('core:chat.writeConflict.errors.mergeFailed', { defaultValue: 'Merge failed.' })}</p>
      )}

      {/* Ready state — merge proposal available */}
      {status === 'ready' && conflict.mergeProposal?.content && (
        <div className="space-y-2">
          {conflict.mergeProposal?.error && (
            <p className="chat-typo-conflict-status text-danger">{conflict.mergeProposal.error}</p>
          )}

          {revisionPreview.status === 'loading' && (
            <p className="chat-typo-conflict-status text-text-muted">{t('core:chat.writeConflict.loadingPreviews', { defaultValue: 'Loading previews...' })}</p>
          )}

          {revisionPreview.status === 'error' && (
            <p className="chat-typo-conflict-status text-text-muted">{revisionPreview.error}</p>
          )}

          {revisionPreview.status !== 'loading' && previewSections.length > 0 && previewSections.map((section) => (
            <MergeDiffView
              key={section.id}
              prevContent={section.prevContent}
              newContent={section.newContent}
              label={section.label}
              noChangesLabel={t('core:toolApprovalOverlay.diff.noChanges', { defaultValue: 'No changes detected.' })}
              filePath={conflict.filePath}
            />
          ))}

          {revisionPreview.status === 'ready' && previewSections.length === 0 && (
            <p className="chat-typo-conflict-status text-text-muted">{t('core:chat.writeConflict.previewUnavailable', { defaultValue: 'Preview unavailable.' })}</p>
          )}

          {conflict.mergeProposal.explanation && (
            <p className="chat-typo-conflict-explanation italic text-text-muted">
              {conflict.mergeProposal.explanation}
            </p>
          )}
        </div>
      )}

      {/* One row of answers for every state, in the approval prompt's order: Escape first, Enter last. */}
      {status !== 'loading' && (
        <div className="flex flex-wrap items-center justify-end gap-1">
          {status === 'idle' && (
            <button
              type="button"
              aria-expanded={showPreMergePreview}
              onClick={() => setShowPreMergePreview(!showPreMergePreview)}
              className="mr-auto -ml-2 inline-flex h-6 items-center rounded-md px-2 text-[11px] text-text-tertiary transition-colors hover:bg-surface-panel-alt hover:text-text-secondary"
            >
              {showPreMergePreview
                ? t('core:chat.writeConflict.hideDetails', { defaultValue: 'Hide details' })
                : t('core:chat.writeConflict.viewChanges', { defaultValue: 'View changes' })}
            </button>
          )}
          {status === 'idle' && (!providerId || !model) && (
            <span className="text-[11px] text-text-tertiary">{t('core:chat.writeConflict.noModelSelected', { defaultValue: 'No model selected' })}</span>
          )}
          <ActionButton
            onClick={confirmDismiss ? () => setConfirmDismiss(false) : handleDismiss}
            aria-keyshortcuts="Escape"
            variant="ghost"
            size="xs"
            className="leading-none"
          >
            {confirmDismiss
              ? t('core:common.cancel', { defaultValue: 'Cancel' })
              : t('core:chat.writeConflict.dismiss', { defaultValue: 'Dismiss' })}
            <ShortcutEscChip />
          </ActionButton>
          {mainAction && (
            <ActionButton
              onClick={mainAction.run}
              disabled={mainAction.disabled}
              aria-keyshortcuts={enterStep === mainAction.step ? 'Enter' : undefined}
              variant={confirmDismiss ? 'danger' : 'quiet'}
              size="xs"
              className="leading-none"
            >
              {mainAction.label}
              {enterStep === mainAction.step ? <ShortcutEnterChip /> : null}
            </ActionButton>
          )}
        </div>
      )}
    </PromptSurface>
  )
}
