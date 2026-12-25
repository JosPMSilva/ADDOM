import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import useAppStore from '../../store/useAppStore.js'
import useChatStore from '../../store/useChatStore.js'
import useEditorStore from '../../store/useEditorStore.js'
import useWorkspaceStore from '../../store/useWorkspaceStore.js'
import { threadSessionHasLiveState } from '../../store/chat/thread-session-store-utils.mjs'
import { MemoProseMarkdown } from '../markdown/LazyMarkdownRenderer.jsx'
import Icon from '../ui/Icon.jsx'
import ScrollTopFade from '../ui/ScrollTopFade.jsx'
import DocumentCompanionSearch from './DocumentCompanionSearch.jsx'
import ManagedPlanProgress from './ManagedPlanProgress.jsx'
import PlanRevisionNote from './PlanRevisionNote.jsx'
import PlanPendingChanges from './PlanPendingChanges.jsx'
import usePlanRevisionMarks from './use-plan-revision-marks.mjs'
import {
  fetchCompanionDocumentSnapshot,
  isSameManagedPlanSnapshot,
  managedPlanReadKey,
  subscribeManagedPlanReads,
} from './managed-plan-refresh.mjs'
import { createFinalAnswerMarkdownComponents } from './final-document/final-answer-markdown-components.jsx'
import { FinalAnswerMarkdownOptionsContext } from './final-document/final-answer-markdown-options-context.mjs'
import { readAbsoluteEvidenceFile, resolveDocumentCompanionReferencePath } from './evidence-file-navigation.mjs'
import { hasPlanAnnotationTextSelection, resolvePlanAnnotationHeadingContext } from './document-companion-plan-annotation.mjs'
import { buildManagedPlanEditorDocument, canOpenManagedPlanInEditor, documentReadingCursorClass, isManagedPlanReviewable, resolveManagedPlanPrimaryAction } from './document-companion-plan-review.mjs'
import {
  clampPlanReviewComposerHeight,
  createPlanReviewComposerDragSession,
  MAX_PLAN_REVIEW_COMPOSER_HEIGHT,
  MIN_PLAN_REVIEW_COMPOSER_HEIGHT,
  startPlanReviewComposerDragPresentation,
} from './document-companion-plan-review-resize.mjs'
import {
  SAVED_COPY_STATUS_DURATION_MS,
  shouldShowDocumentCompanionSearch,
} from './document-companion-toolbar-layout.mjs'
import { isPlanInProgress } from './chat-companion-plan.mjs'
import { notifyTaskListChanged } from './use-thread-task-list.mjs'
import { peekThreadRead, shareThreadRead } from './thread-read-share.mjs'
import { resolveDocumentShownPath, useDocumentCompanionPathStore } from './document-companion-path.mjs'
import { documentErrorCopy, planActionErrorText } from './document-companion-errors.mjs'

function normalizedPath(value = '') {
  return String(value || '')
    .trim()
    .replace(/\\/g, '/')
    .toLowerCase()
}

export default function DocumentCompanionView({ view, shown = true }) {
  const { t } = useRendererTranslation(['core'])
  const setActivePanel = useAppStore((state) => state.setActivePanel)
  const [documentState, setDocumentState] = useState(() => view?.initialDocument || null)
  const [loading, setLoading] = useState(() => !view?.initialDocument)
  const hasDocumentRef = useRef(Boolean(view?.initialDocument?.ok))
  const shownRef = useRef(shown)
  const dirtyWhileHiddenRef = useRef(false)
  const managedPlanKeyRef = useRef('')
  shownRef.current = shown
  managedPlanKeyRef.current = managedPlanReadKey(view)
  const [actionError, setActionError] = useState('')
  const [fileActionBusy, setFileActionBusy] = useState(false)
  const [savedCopyPath, setSavedCopyPath] = useState('')
  const [activePlanBlock, setActivePlanBlock] = useState(null)
  const [reviewHintDismissed, setReviewHintDismissed] = useState(false)
  const [reviewInstruction, setReviewInstruction] = useState('')
  const [reviewComposerHeight, setReviewComposerHeight] = useState(MIN_PLAN_REVIEW_COMPOSER_HEIGHT)
  const [planActionBusy, setPlanActionBusy] = useState(false)
  // A project whose folder is gone starts no turn, so Implement and Submit changes wait for Locate:
  // both change the stored plan before the turn would start.
  const folderMissing = useWorkspaceStore((state) => Boolean(state.activeProjectId && state.missingProjectIds[state.activeProjectId]))
  const refreshTimerRef = useRef(null)
  const savedCopyTimerRef = useRef(null)
  const markdownRootRef = useRef(null)
  const toolbarRef = useRef(null)
  const toolbarActionsRef = useRef(null)
  const reviewInstructionRef = useRef(null)
  const reviewComposerRef = useRef(null)
  const reviewComposerResizeSessionRef = useRef(null)

  const viewSourceKind = view?.sourceKind
  const viewProjectRoot = view?.projectRoot
  const viewThreadId = view?.threadId
  const viewPlanId = view?.planId
  const viewProjectId = view?.projectId
  const viewFilePath = view?.filePath
  const viewSourceFilePath = view?.sourceFilePath

  const loadDocument = useCallback(async ({ showSpinner = false } = {}) => {
    if (showSpinner || !hasDocumentRef.current) setLoading(true)
    const fallbackError = viewSourceKind === 'managed_plan' ? 'plan_document_unavailable' : 'document_unavailable'
    try {
      const next = await fetchCompanionDocumentSnapshot({
        sourceKind: viewSourceKind,
        projectRoot: viewProjectRoot,
        threadId: viewThreadId,
        planId: viewPlanId,
        projectId: viewProjectId,
        filePath: viewFilePath,
        sourceFilePath: viewSourceFilePath,
      }, {
        readEvidence: readAbsoluteEvidenceFile,
        shareRead: shareThreadRead,
      })
      hasDocumentRef.current = Boolean(next?.ok)
      setDocumentState((prev) => (viewSourceKind === 'managed_plan' && isSameManagedPlanSnapshot(prev, next) ? prev : next))
      return next
    } catch {
      hasDocumentRef.current = false
      setDocumentState({ ok: false, error: fallbackError })
      return null
    } finally {
      setLoading(false)
    }
  }, [viewFilePath, viewPlanId, viewProjectId, viewProjectRoot, viewSourceFilePath, viewSourceKind, viewThreadId])

  useEffect(() => {
    const managedKey = managedPlanKeyRef.current
    const cached = managedKey ? peekThreadRead('managed-plan', managedKey) : null
    const seed = cached?.ok ? cached : (view?.initialDocument || null)
    hasDocumentRef.current = Boolean(seed?.ok)
    setDocumentState((prev) => (managedKey && isSameManagedPlanSnapshot(prev, seed) ? prev : seed))
    setLoading(!seed)
    setActionError('')
    if (savedCopyTimerRef.current) window.clearTimeout(savedCopyTimerRef.current)
    setSavedCopyPath('')
    setActivePlanBlock(null)
    setReviewInstruction('')
    setReviewComposerHeight(MIN_PLAN_REVIEW_COMPOSER_HEIGHT)
    setReviewHintDismissed(false)
    // The view keeps the document it was opened with, which goes stale while a plan runs.
    // Moving the view to another area remounts it, so always read the current copy; the
    // snapshot stays on screen until the read returns.
    void loadDocument()
  }, [loadDocument, view?.initialDocument, view?.key])

  useEffect(() => {
    if (shown && dirtyWhileHiddenRef.current) {
      dirtyWhileHiddenRef.current = false
      void loadDocument()
    }
  }, [loadDocument, shown])

  useEffect(() => {
    const subscribe = window?.addom?.file?.onTreeChanged
    if (typeof subscribe !== 'function') return undefined
    return subscribe((payload = {}) => {
      if (normalizedPath(payload.filePath) !== normalizedPath(view.filePath)) return
      if (!shownRef.current) {
        dirtyWhileHiddenRef.current = true
        return
      }
      if (refreshTimerRef.current) window.clearTimeout(refreshTimerRef.current)
      refreshTimerRef.current = window.setTimeout(() => {
        void loadDocument()
      }, 120)
    })
  }, [loadDocument, view.filePath])

  useEffect(() => {
    if (view?.sourceKind !== 'managed_plan') return undefined
    return subscribeManagedPlanReads(window?.addom?.chat, { threadId: view.threadId, planId: view.planId }, () => {
      if (!shownRef.current) {
        dirtyWhileHiddenRef.current = true
        return
      }
      // The plan moved on; an error about its earlier state no longer applies.
      void loadDocument().then((next) => { if (next?.ok) setActionError('') })
    })
  }, [loadDocument, view.sourceKind, view.threadId, view.planId])

  useEffect(() => {
    if (!shown || view?.sourceKind !== 'managed_plan' || typeof document === 'undefined') {
      return undefined
    }
    const syncPlanDocumentSelection = () => {
      const root = markdownRootRef.current
      if (!root) return
      root.dataset.planAnnotationActions = activePlanBlock || hasPlanAnnotationTextSelection(root)
        ? 'disabled'
        : 'enabled'
    }
    document.addEventListener('selectionchange', syncPlanDocumentSelection)
    syncPlanDocumentSelection()
    return () => document.removeEventListener('selectionchange', syncPlanDocumentSelection)
  }, [activePlanBlock, shown, view?.key, view?.sourceKind])

  useEffect(
    () => () => {
      if (refreshTimerRef.current) window.clearTimeout(refreshTimerRef.current)
      if (savedCopyTimerRef.current) window.clearTimeout(savedCopyTimerRef.current)
      reviewComposerResizeSessionRef.current?.cleanup()
    },
    [],
  )

  const openInEditor = async () => {
    if (view?.sourceKind === 'managed_plan') {
      if (!canOpenManagedPlanInEditor(documentState)) return
      setActionError('')
      try {
        const result = useEditorStore.getState().openReadOnlyContent(buildManagedPlanEditorDocument({
          threadId: view.threadId,
          planId: view.planId,
          label: String(documentState?.document?.projectCopyPath || '').split('/').pop() || 'Plan.md',
          content: documentState?.content,
        }))
        if (!result?.ok) throw new Error('plan_document_unavailable')
        setActivePanel('editor')
      } catch {
        setActionError(documentErrorCopy(t, 'document_unavailable'))
      }
      return
    }
    setActivePanel('editor')
    if (view?.sourceKind === 'evidence') {
      void useEditorStore.getState().openEvidenceFileAtLocation?.(view.filePath)
      return
    }
    const activeProjectFolder = useAppStore.getState().projectFolder
    if (!activeProjectFolder) return
    void useEditorStore.getState().openFileAtLocation(activeProjectFolder, view.filePath, undefined, undefined, {
      source: 'document_companion_action',
    })
  }

  const reveal = async () => {
    setActionError('')
    try {
      if (view?.sourceKind === 'managed_plan') {
        const result = await window.addom.documents.revealManagedPlan({
          projectRoot: view.projectRoot, threadId: view.threadId, planId: view.planId,
        })
        if (!result?.ok) setActionError(documentErrorCopy(t, result?.error))
        return
      }
      if (view?.sourceKind === 'evidence') {
        await window?.addom?.shell?.openPath?.(view.sourceRoot)
        return
      }
      const result = await window?.addom?.documents?.reveal?.(view.projectId, view.filePath)
      if (result?.ok === false) setActionError(documentErrorCopy(t, result.error))
    } catch {
      setActionError(documentErrorCopy(t, 'document_unavailable'))
    }
  }

  const saveCopy = async () => {
    if (fileActionBusy) return
    setFileActionBusy(true)
    setActionError('')
    if (savedCopyTimerRef.current) window.clearTimeout(savedCopyTimerRef.current)
    savedCopyTimerRef.current = null
    setSavedCopyPath('')
    try {
      const result = await window.addom.documents.saveManagedPlanCopy({
        projectRoot: view.projectRoot, threadId: view.threadId, planId: view.planId,
        expectedRevision: documentState?.document?.revision,
      })
      if (result?.cancelled) return
      if (result?.error === 'plan_revision_conflict') {
        setActionError(t('core:companionDock.document.stalePlan'))
      } else if (!result?.ok) {
        setActionError(t('core:companionDock.document.saveCopyFailed'))
      } else {
        setSavedCopyPath(result.filePath)
        if (savedCopyTimerRef.current) window.clearTimeout(savedCopyTimerRef.current)
        savedCopyTimerRef.current = window.setTimeout(() => {
          savedCopyTimerRef.current = null
          setSavedCopyPath('')
        }, SAVED_COPY_STATUS_DURATION_MS)
      }
    } catch {
      setActionError(t('core:companionDock.document.saveCopyFailed'))
    } finally {
      setFileActionBusy(false)
    }
  }

  const content = documentState?.ok === true ? String(documentState.content || '') : ''
  const pendingReviewChanges = useMemo(() => (Array.isArray(documentState?.review?.pendingChanges) ? documentState.review.pendingChanges : []), [documentState?.review?.pendingChanges])
  const planReviewable = isManagedPlanReviewable(documentState)
  const threadRunning = useChatStore((s) => view?.sourceKind === 'managed_plan'
    && threadSessionHasLiveState(s.activeThreadId === view.threadId ? s : s.threadStateById?.[view.threadId]))
  const primaryPlanAction = resolveManagedPlanPrimaryAction(documentState, { turnRunning: Boolean(threadRunning) })
  const managedPlanEditorAvailable = view?.sourceKind === 'managed_plan'
    && canOpenManagedPlanInEditor(documentState)
    && !!content
  const [searchVisible, setSearchVisible] = useState(true)
  useEffect(() => {
    const toolbar = toolbarRef.current
    const actions = toolbarActionsRef.current
    if (!toolbar || !actions) return undefined
    const syncVisibility = () => {
      setSearchVisible(shouldShowDocumentCompanionSearch({
        toolbarWidth: toolbar.clientWidth,
        actionsWidth: actions.scrollWidth,
      }))
    }
    syncVisibility()
    if (typeof ResizeObserver !== 'function') return undefined
    const observer = new ResizeObserver(syncVisibility)
    observer.observe(toolbar)
    observer.observe(actions)
    return () => observer.disconnect()
  }, [pendingReviewChanges.length, primaryPlanAction?.kind, view?.key, view?.sourceKind])
  const annotationActionsEnabled = !activePlanBlock
  const handleReviewComposerResizePointerDown = useCallback((event) => {
    if (event.button !== 0 || event.isPrimary === false) return
    event.preventDefault()
    reviewComposerResizeSessionRef.current?.cleanup()
    const captureTarget = event.currentTarget
    const restorePresentation = startPlanReviewComposerDragPresentation({
      rowElement: reviewComposerRef.current,
      bodyElement: document.body,
    })
    reviewComposerResizeSessionRef.current = createPlanReviewComposerDragSession({
      eventTarget: window,
      captureTarget,
      pointerId: event.pointerId,
      startClientY: event.clientY,
      startHeight: reviewComposerHeight,
      onPreview: (nextHeight) => {
        reviewComposerRef.current?.style.setProperty('height', `${nextHeight}px`)
      },
      onCancel: () => {
        reviewComposerResizeSessionRef.current = null
        reviewComposerRef.current?.style.setProperty('height', `${reviewComposerHeight}px`)
      },
      onCleanup: restorePresentation,
      onCommit: (nextHeight) => {
        reviewComposerResizeSessionRef.current = null
        setReviewComposerHeight(nextHeight)
      },
    })
  }, [reviewComposerHeight])
  const handleReviewComposerResizeKeyDown = useCallback((event) => {
    if (!['ArrowDown', 'ArrowUp', 'End', 'Home'].includes(event.key)) return
    event.preventDefault()
    const nextHeight = event.key === 'Home'
      ? MIN_PLAN_REVIEW_COMPOSER_HEIGHT
      : event.key === 'End'
        ? MAX_PLAN_REVIEW_COMPOSER_HEIGHT
        : clampPlanReviewComposerHeight(reviewComposerHeight + (event.key === 'ArrowDown' ? 16 : -16))
    setReviewComposerHeight(nextHeight)
  }, [reviewComposerHeight])
  const beginPlanAnnotation = useCallback(
    (target = {}) => {
      if (view?.sourceKind !== 'managed_plan' || !planReviewable) return
      const heading = resolvePlanAnnotationHeadingContext(markdownRootRef.current, target.element)
      setActivePlanBlock({
        blockId: String(target.blockId || ''),
        blockKind: String(target.blockKind || ''),
        blockText: String(target.blockText || '').slice(0, 4_000),
        headingAnchor: heading.anchor,
        headingLabel: heading.label,
      })
      setReviewInstruction('')
      setReviewHintDismissed(true)
      window.requestAnimationFrame?.(() => reviewInstructionRef.current?.focus())
    },
    [planReviewable, view?.sourceKind],
  )

  // A plan action names the revision this view shows. When it fails, read the plan again: if the revision moved
  // on, the plan changed under the view, and the view now shows the new one; otherwise the error stands.
  const reportPlanActionError = useCallback(async (error, fallback, sentRevision) => {
    const fresh = await loadDocument()
    if (fresh?.ok && Number(fresh.revision || 0) !== sentRevision) {
      setActionError(t('core:companionDock.document.planChanged'))
      return
    }
    setActionError(planActionErrorText(error, fallback))
  }, [loadDocument, t])

  const addReviewChange = useCallback(async () => {
    const instruction = reviewInstruction.trim()
    if (!activePlanBlock?.blockId || !instruction || planActionBusy) return
    const sentRevision = Number(documentState?.revision || 0)
    setPlanActionBusy(true)
    setActionError('')
    try {
      const result = await window?.addom?.documents?.addPlanReviewChange?.({
        projectRoot: view.projectRoot,
        threadId: view.threadId,
        planId: view.planId,
        expectedRevision: sentRevision,
        headingAnchor: activePlanBlock.headingAnchor,
        blockId: activePlanBlock.blockId,
        blockKind: activePlanBlock.blockKind,
        blockText: activePlanBlock.blockText,
        instruction,
      })
      if (!result?.plan) throw new Error('The review change could not be saved.')
      setDocumentState((current) => ({
        ...current,
        revision: result.plan.revision,
        lifecycle: result.plan.lifecycle,
        review: result.plan.review,
      }))
      setActivePlanBlock(null)
      setReviewInstruction('')
    } catch (error) {
      await reportPlanActionError(error, 'The review change could not be saved.', sentRevision)
    } finally {
      setPlanActionBusy(false)
    }
  }, [activePlanBlock, documentState?.revision, planActionBusy, reportPlanActionError, reviewInstruction, view.planId, view.projectRoot, view.threadId])

  const removeReviewChange = useCallback(
    async (changeId) => {
      if (view?.sourceKind !== 'managed_plan' || planActionBusy) return
      const sentRevision = Number(documentState?.revision || 0)
      setPlanActionBusy(true)
      setActionError('')
      try {
        const result = await window?.addom?.documents?.removePlanReviewChange?.({
          projectRoot: view.projectRoot,
          threadId: view.threadId,
          planId: view.planId,
          expectedRevision: sentRevision,
          changeId,
        })
        if (!result?.plan) throw new Error('The review change could not be removed.')
        setDocumentState((current) => ({
          ...current,
          revision: result.plan.revision,
          lifecycle: result.plan.lifecycle,
          review: result.plan.review,
        }))
      } catch (error) {
        await reportPlanActionError(error, 'The review change could not be removed.', sentRevision)
      } finally {
        setPlanActionBusy(false)
      }
    },
    [documentState?.revision, planActionBusy, reportPlanActionError, view?.planId, view?.projectRoot, view?.sourceKind, view?.threadId],
  )

  const submitReviewChanges = useCallback(async () => {
    if (view?.sourceKind !== 'managed_plan' || planActionBusy || folderMissing || pendingReviewChanges.length === 0) return
    const sentRevision = Number(documentState?.revision || 0)
    setPlanActionBusy(true)
    setActionError('')
    try {
      const result = await window?.addom?.documents?.submitPlanReviewChanges?.({
        projectRoot: view.projectRoot,
        threadId: view.threadId,
        planId: view.planId,
        expectedRevision: sentRevision,
      })
      if (!result?.plan || !result?.action) throw new Error('The review changes could not be submitted.')
      setDocumentState((current) => ({
        ...current,
        revision: result.plan.revision,
        lifecycle: result.plan.lifecycle,
        review: result.plan.review,
      }))
      useChatStore.getState().setChatMode('plan', { threadId: view.threadId })
      useAppStore.getState().queueManagedPlanTurnRequest({
        kind: 'revise_plan',
        threadId: view.threadId,
        planAction: result.action,
      })
      useAppStore.getState().setActivePanel('chat')
    } catch (error) {
      await reportPlanActionError(error, 'The review changes could not be submitted.', sentRevision)
    } finally {
      setPlanActionBusy(false)
    }
  }, [documentState?.revision, folderMissing, pendingReviewChanges.length, planActionBusy, reportPlanActionError, view?.planId, view?.projectRoot, view?.sourceKind, view?.threadId])

  const implementManagedPlan = useCallback(async () => {
    if (view?.sourceKind !== 'managed_plan' || planActionBusy || folderMissing || !content) return
    const sentRevision = Number(documentState?.revision || 0)
    setPlanActionBusy(true)
    setActionError('')
    try {
      const result = await window?.addom?.documents?.implementManagedPlan?.({
        projectRoot: view.projectRoot,
        threadId: view.threadId,
        planId: view.planId,
        expectedRevision: sentRevision,
      })
      if (!result?.plan || !result?.handoff) throw new Error('The plan could not be started.')
      setDocumentState((current) => ({
        ...current,
        revision: result.plan.revision,
        lifecycle: result.plan.lifecycle,
        review: result.plan.review,
      }))
      // Approval emits no plan event: the composer would keep offering "Change direction" for an implemented plan.
      useChatStore.getState().setPendingPlanDirection(null, { threadId: view.threadId })
      // Approval also cleared a list left open from earlier work; the task dock reads again now.
      notifyTaskListChanged(view.threadId)
      useChatStore.getState().setChatMode('execute', { threadId: view.threadId })
      useAppStore.getState().queueManagedPlanTurnRequest({
        kind: 'implement_plan',
        threadId: view.threadId,
        handoff: result.handoff,
        content,
      })
      useAppStore.getState().setActivePanel('chat')
    } catch (error) {
      await reportPlanActionError(error, 'The plan could not be started.', sentRevision)
    } finally {
      setPlanActionBusy(false)
    }
  }, [content, documentState?.revision, folderMissing, planActionBusy, reportPlanActionError, view?.planId, view?.projectRoot, view?.sourceKind, view?.threadId])

  const referencePath = resolveDocumentCompanionReferencePath(view)
  // The copy in the project is where the plan can be found again; the managed file shows only for a plan without
  // one. A copy that does not hold this revision says so instead of pointing at ADDOM's own storage.
  const managedPlanCopyPath = documentState?.document?.projectCopyPath || ''
  const managedPlanCopyBehind = Boolean(managedPlanCopyPath) && documentState?.document?.projectCopySaved !== true
  // The path shows in the dock header's title card and tab menu, not as a row above the document.
  const projectPath = useWorkspaceStore((state) => (state.projects || []).find((project) => project.id === view?.projectId)?.path || '')
  const shownPath = resolveDocumentShownPath(view, documentState?.document, projectPath)
  const setShownPath = useDocumentCompanionPathStore((state) => state.setPath)
  useEffect(() => {
    setShownPath(view?.key, shownPath)
  }, [setShownPath, shownPath, view?.key])
  useEffect(() => () => setShownPath(view?.key, ''), [setShownPath, view?.key])
  const stagedBlockIds = useMemo(() => pendingReviewChanges.map((change) => change.blockId).filter(Boolean), [pendingReviewChanges])
  const revisionMarks = usePlanRevisionMarks({
    previousContent: documentState?.previousContent, content, active: view?.sourceKind === 'managed_plan' && planReviewable,
  })
  const markdownOptions = useMemo(() => ({
    currentFilePath: referencePath,
    planAnnotations: view?.sourceKind === 'managed_plan' && planReviewable
      ? { activeBlockId: activePlanBlock?.blockId || '', stagedBlockIds: new Set(stagedBlockIds),
        onAnnotate: beginPlanAnnotation, actionLabel: t('core:companionDock.document.annotateChange', { defaultValue: 'Annotate change' }) }
      : null,
  }), [activePlanBlock?.blockId, beginPlanAnnotation, planReviewable, referencePath, stagedBlockIds, t, view?.sourceKind])
  const components = useMemo(() => createFinalAnswerMarkdownComponents(), [])

  return (
    <section className="flex h-full min-h-0 flex-col bg-surface" data-ui="document-companion-view">
      {/* Same height as the other pane subheaders (PANE_SUBHEADER), so the borders line up across panes. */}
      <div ref={toolbarRef} className="relative flex min-h-11 shrink-0 items-center gap-2 border-b border-divider px-3">
        <DocumentCompanionSearch
          compact={!searchVisible}
          content={content}
          contentRootRef={markdownRootRef}
          documentKey={view.key}
        />
        <div ref={toolbarActionsRef} className="ml-auto flex shrink-0 items-center gap-1">
          {view?.sourceKind === 'managed_plan' && pendingReviewChanges.length > 0 ? (
            <>
              <span data-ui="managed-plan-change-count" className="px-1 text-[11px] text-text-tertiary">
                {t('core:companionDock.document.changeCount', {
                  count: pendingReviewChanges.length,
                  defaultValue: pendingReviewChanges.length === 1 ? '1 change' : '{{count}} changes',
                })}
              </span>
              <button
                type="button"
                data-ui="managed-plan-undo-last-change"
                onClick={() => {
                  void removeReviewChange(pendingReviewChanges.at(-1)?.id)
                }}
                disabled={planActionBusy || !planReviewable}
                aria-label={t('core:companionDock.document.undoLastChange', {
                  defaultValue: 'Undo latest change',
                })}
                title={t('core:companionDock.document.undoLastChange', {
                  defaultValue: 'Undo latest change',
                })}
                className="flex size-7 items-center justify-center rounded-md text-text-tertiary outline-none hover:bg-surface-panel hover:text-text-primary disabled:opacity-50"
              >
                <Icon name="arrow-counter-clockwise" size={14} />
              </button>
            </>
          ) : null}
          {view?.sourceKind === 'managed_plan' && primaryPlanAction ? (
            <button
              type="button"
              onClick={() => {
                if (primaryPlanAction.kind === 'submit_changes') void submitReviewChanges()
                else void implementManagedPlan()
              }}
              disabled={planActionBusy || folderMissing || primaryPlanAction.disabled}
              data-ui="managed-plan-primary-action"
              className="rounded-md bg-text-primary/8 px-2.5 py-1 text-xs font-medium text-text-primary outline-none transition-colors hover:bg-text-primary/12 focus-visible:ring-1 focus-visible:ring-accent disabled:opacity-50"
            >
              {primaryPlanAction.kind === 'submit_changes'
                ? t('core:companionDock.document.submitChanges', {
                    defaultValue: 'Submit changes',
                  })
                : t('core:companionDock.document.implementPlan', {
                    defaultValue: 'Implement',
                  })}
            </button>
          ) : null}
          {view?.sourceKind === 'managed_plan' && isPlanInProgress(documentState) ? <button
            type="button"
            data-ui="managed-plan-terminate"
            onClick={() => {
              // Stops the turn, drops the plan (its files stay) and has the agent ask what next.
              useAppStore.getState().queueManagedPlanTurnRequest({ kind: 'terminate_plan', threadId: view.threadId, projectRoot: view.projectRoot })
              useAppStore.getState().setActivePanel('chat')
            }}
            aria-label={t('core:companionDock.document.terminatePlan', { defaultValue: 'Terminate plan' })}
            title={t('core:companionDock.document.terminatePlan', { defaultValue: 'Terminate plan' })}
            className="flex size-7 items-center justify-center rounded-md text-text-tertiary outline-none hover:bg-surface-panel hover:text-text-primary"
          ><Icon name="stop-circle" size={14} /></button> : null}
          {view?.sourceKind === 'managed_plan' ? <button
            type="button"
            data-ui="managed-plan-save-copy"
            onClick={saveCopy}
            disabled={fileActionBusy || !content || loading}
            aria-label={t('core:companionDock.document.saveCopy')}
            title={t('core:companionDock.document.saveCopy')}
            className="flex size-7 items-center justify-center rounded-md text-text-tertiary outline-none hover:bg-surface-panel hover:text-text-primary disabled:opacity-50"
          ><Icon name="floppy-disk" size={14} /></button> : null}
          {view?.sourceKind !== 'managed_plan' || managedPlanEditorAvailable ? <button
            type="button"
            data-ui={view?.sourceKind === 'managed_plan' ? 'managed-plan-open-editor' : undefined}
            onClick={openInEditor}
            aria-label={t(view?.sourceKind === 'managed_plan' ? 'core:companionDock.document.openReadOnly' : 'core:companionDock.document.openInEditor', {
              defaultValue: 'Open in editor',
            })}
            title={t(view?.sourceKind === 'managed_plan' ? 'core:companionDock.document.openReadOnly' : 'core:companionDock.document.openInEditor', {
              defaultValue: 'Open in editor',
            })}
            className="flex size-7 items-center justify-center rounded-md text-text-tertiary outline-none transition-colors hover:bg-surface-panel hover:text-text-primary"
          >
            <Icon name="code" size={14} />
          </button> : null}
          <button
            type="button"
            onClick={() => {
              void reveal()
            }}
            aria-label={t('core:companionDock.document.reveal', {
              defaultValue: 'Reveal in file explorer',
            })}
            title={t('core:companionDock.document.reveal', {
              defaultValue: 'Reveal in file explorer',
            })}
            className="flex size-7 items-center justify-center rounded-md text-text-tertiary outline-none transition-colors hover:bg-surface-panel hover:text-text-primary"
          >
            <Icon name="folder-open" size={14} />
          </button>
          <button
            type="button"
            onClick={() => {
              setActionError('')
              void loadDocument({ showSpinner: true })
            }}
            aria-label={t('core:companionDock.document.reload', {
              defaultValue: 'Reload document',
            })}
            title={t('core:companionDock.document.reload', {
              defaultValue: 'Reload document',
            })}
            className="flex size-7 items-center justify-center rounded-md text-text-tertiary outline-none transition-colors hover:bg-surface-panel hover:text-text-primary"
          >
            <Icon name="arrows-clockwise" size={14} className={loading ? 'animate-spin' : ''} />
          </button>
        </div>
      </div>
      {view?.sourceKind === 'managed_plan' && managedPlanCopyBehind ? <p
        data-ui="managed-plan-copy-behind"
        className="shrink-0 px-3 pb-1 text-[11px] text-text-tertiary"
        role="status"
      >{t('core:companionDock.document.planCopyBehind')}</p> : null}
      {view?.sourceKind === 'managed_plan' ? <ManagedPlanProgress key={view?.key} documentState={documentState} planKey={view?.key} /> : null}
      {savedCopyPath ? <p className="shrink-0 break-all px-3 py-1 text-xs text-text-secondary" role="status">
        {t('core:companionDock.document.savedCopy', { path: savedCopyPath })}
      </p> : null}

      {view?.sourceKind === 'managed_plan' ? (
        <PlanPendingChanges changes={pendingReviewChanges} disabled={planActionBusy || !planReviewable} onRemove={removeReviewChange} />
      ) : null}
      {view?.sourceKind === 'managed_plan' && activePlanBlock ? (
        <div className="relative shrink-0 border-b border-divider bg-surface px-3 py-2" data-ui="managed-plan-review-tray">
          <div className="space-y-2">
            <div className="flex items-end gap-2" data-ui="managed-plan-review-composer">
              <div className="min-w-0 flex-1">
                <p className="truncate text-[11px] text-text-tertiary">{[activePlanBlock.headingLabel, activePlanBlock.blockText].filter(Boolean).join(' · ') || activePlanBlock.headingAnchor}</p>
                <div
                  ref={reviewComposerRef}
                  className="relative mt-1 flex min-h-0 items-center gap-2"
                  style={{ height: `${reviewComposerHeight}px` }}
                >
                  <div data-ui="managed-plan-review-composer-input" className="h-full min-w-0 flex-1">
                    <textarea
                      ref={reviewInstructionRef}
                      data-ui="managed-plan-review-instruction"
                      value={reviewInstruction}
                      onChange={(event) => setReviewInstruction(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key !== 'Escape') return
                        setActivePlanBlock(null)
                        setReviewInstruction('')
                      }}
                      placeholder={t('core:companionDock.document.changePlaceholder', { defaultValue: 'Describe the change…' })}
                      aria-label={t('core:companionDock.document.changePlaceholder', { defaultValue: 'Describe the change…' })}
                      rows={2}
                      className="h-full w-full resize-none rounded-md border border-surface-border bg-surface px-2 py-1.5 text-xs text-text-primary outline-none placeholder:text-text-muted"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      void addReviewChange()
                    }}
                    disabled={!reviewInstruction.trim() || planActionBusy}
                    className="shrink-0 rounded-md px-2 py-1.5 text-xs text-text-secondary outline-none hover:bg-surface-panel hover:text-text-primary disabled:opacity-50"
                  >
                    {t('core:companionDock.document.addChange', {
                      defaultValue: 'Add change',
                    })}
                  </button>
                </div>
              </div>
            </div>
            {documentState?.review?.submission?.status === 'failed' && documentState.review.submission.error ? (
              <p className="text-[11px] text-danger-soft" role="status">
                {documentState.review.submission.error}
              </p>
            ) : null}
          </div>
          <div
            data-ui="managed-plan-review-composer-resizer"
            role="separator"
            aria-orientation="horizontal"
            aria-label={t('core:companionDock.document.resizeChangeEditor', { defaultValue: 'Resize change editor' })}
            aria-valuemin={MIN_PLAN_REVIEW_COMPOSER_HEIGHT}
            aria-valuemax={MAX_PLAN_REVIEW_COMPOSER_HEIGHT}
            aria-valuenow={reviewComposerHeight}
            tabIndex={0}
            onKeyDown={handleReviewComposerResizeKeyDown}
            onPointerDown={handleReviewComposerResizePointerDown}
            // The grab zone is 8 px; keyboard focus lights a 2 px line in its middle, like the other handles.
            className="absolute inset-x-0 -bottom-1 z-10 h-2 cursor-row-resize touch-none outline-none after:absolute after:inset-x-0 after:top-1/2 after:h-0.5 after:-translate-y-1/2 after:content-[''] focus-visible:after:bg-accent"
          />
        </div>
      ) : null}

      <div className="min-h-0 flex-1 overflow-auto px-5 py-5" data-scroll-fade-root="" aria-busy={loading ? 'true' : undefined}>
        <ScrollTopFade inset="-top-5 -mx-5" />
        {loading && !documentState ? (
          <p className="text-sm text-text-muted">
            {t('core:companionDock.document.loading', {
              defaultValue: 'Loading document…',
            })}
          </p>
        ) : documentState?.ok === true ? (
          <div
            ref={markdownRootRef}
            className={`final-answer-document mx-auto min-w-0 w-full max-w-[960px] select-text ${documentReadingCursorClass(view?.sourceKind)}`}
            data-document-markdown="true"
            data-selection-thread-id={view?.threadId || undefined}
            data-document-reading-column="true"
            data-plan-review-surface={view?.sourceKind === 'managed_plan' ? 'true' : undefined}
            data-plan-annotation-actions={view?.sourceKind === 'managed_plan' && planReviewable ? (annotationActionsEnabled ? 'enabled' : 'disabled') : undefined}
          >
            <PlanRevisionNote places={revisionMarks.places} showRemoved={revisionMarks.showRemoved} onShowRemovedChange={revisionMarks.setShowRemoved} />
            {view?.sourceKind === 'managed_plan' && planReviewable && pendingReviewChanges.length === 0 && !activePlanBlock && !reviewHintDismissed ? (
              <p className="mb-3 text-[11px] text-text-muted" data-ui="managed-plan-review-hint">
                {t('core:companionDock.document.reviewHint', {
                  defaultValue: 'Hover a paragraph to suggest a change.',
                })}
              </p>
            ) : null}
            <FinalAnswerMarkdownOptionsContext.Provider value={markdownOptions}>
              <MemoProseMarkdown text={content} components={components} rehypePlugins={revisionMarks.rehypePlugins} cacheKey={view?.key ? `companion-doc:${view.key}` : undefined} />
            </FinalAnswerMarkdownOptionsContext.Provider>
          </div>
        ) : (
          <div className="py-8 text-center">
            <p className="text-sm text-text-secondary">{documentErrorCopy(t, documentState?.error)}</p>
            <button
              type="button"
              onClick={() => {
                void loadDocument()
              }}
              className="mt-3 rounded-md px-2 py-1 text-xs text-text-secondary outline-none hover:bg-surface-panel hover:text-text-primary"
            >
              {t('core:companionDock.document.retry', {
                defaultValue: 'Retry',
              })}
            </button>
          </div>
        )}
      </div>
      {actionError ? (
        <div className="shrink-0 border-t border-divider px-3 py-2 text-[11px] text-danger-soft" role="status">
          {actionError}
        </div>
      ) : null}
    </section>
  )
}
