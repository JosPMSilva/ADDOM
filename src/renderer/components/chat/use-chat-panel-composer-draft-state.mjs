import { useCallback, useEffect, useRef, useState } from 'react'
import { composerDraftStorage } from './composer-draft-storage.mjs'
import { requestAppAlert } from '../../store/useAppStore.js'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import {
  CHAT_DRAFT_STORAGE_KEY,
  CHAT_DRAFT_SAVE_DEBOUNCE_MS,
} from './chat-utils.js'
import {
  createPageNoteBlock,
  createReplyQuoteBlock,
  normalizeComposerBlocks,
  serializeComposerBlocksAndDraft,
} from './composer-segments.mjs'
import { splitMessageNotes } from '../../../common/chat/message-notes.mjs'
import { publishPageNotes, takeNotesOfferedToComposer, withPageNote } from './page-note-exchange.mjs'
import { isDirectAgentCommandText } from './direct-agent-command-parser.mjs'
import {
  normalizeInjectedComposerBlocksPayload,
  normalizePendingEditorDraftPrelude,
} from './chat-panel-helpers.mjs'
import { appendComposerSnippet } from './markdown-reference-example-cells.mjs'
import { normalizeComposerRoleTargets, restoreComposerDraft } from '../../../common/chat/composer-role-targets.mjs'

function normalizeBlocks(blocks = []) {
  return normalizeComposerBlocks(blocks, {
    ensureTextSegment: false,
    ensureTrailingTextSegment: false,
    mergeAdjacentText: false,
  })
}

function hasMeaningfulComposerBlocks(blocks = [], { emptyCodeCounts = true } = {}) {
  return (Array.isArray(blocks) ? blocks : []).some((block) => {
    if (!block || typeof block !== 'object') return false
    if (String(block.type || '').trim().toLowerCase() === 'code') {
      return emptyCodeCounts || String(block.code || '').trim().length > 0
    }
    return String(block.text || block.quote || '').trim().length > 0
  })
}

export function deriveComposerDraftMetadata({
  composerBlocks = [],
  composerDraftText = '',
} = {}) {
  const hasBlockContent = hasMeaningfulComposerBlocks(composerBlocks)
  const draftText = String(composerDraftText || '')
  return {
    // An empty code block would send only an empty fence, so it does not enable Send.
    hasComposerContent: hasMeaningfulComposerBlocks(composerBlocks, { emptyCodeCounts: false }) || draftText.trim().length > 0,
    isDirectAgentDraft: !hasBlockContent && isDirectAgentCommandText(draftText),
  }
}

/** Adds the text below what was typed; `once` leaves a draft that already has it as it is. */
export function appendInjectedText(draft, text, mode) {
  const current = String(draft || '')
  if (mode === 'once' && current.includes(text)) return current
  const typed = current.trimEnd()
  return typed ? `${typed}\n\n${text}` : text
}

export function flushComposerDraftBeforeThreadChange({
  currentThreadId = '',
  nextThreadId = '',
  clearScheduledDraftPersist = () => {},
  persistComposerDraftNow = () => {},
} = {}) {
  clearScheduledDraftPersist()
  const current = String(currentThreadId || '').trim()
  const next = String(nextThreadId || '').trim()
  if (!current || current === next) return false
  persistComposerDraftNow()
  return true
}

export function useChatPanelComposerDraftState({
  activeThreadId = '',
  pendingChatDraftInjection = null,
  clearPendingChatDraftInjection = () => {},
  setPendingContextPrefix = () => {},
  composerInputRef = null,
} = {}) {
  const { t } = useRendererTranslation(['core'])
  const translateRef = useRef(t)
  translateRef.current = t
  const [composerDraftText, setComposerDraftTextState] = useState('')
  const [composerRoleTargets, setComposerRoleTargetsState] = useState([])
  const composerRoleTargetsRef = useRef([])
  const [composerDraftSyncVersion, setComposerDraftSyncVersion] = useState(0)
  const [composerBlocksSyncVersion, setComposerBlocksSyncVersion] = useState(0)
  const [composerBlocks, setComposerBlocksState] = useState(() => normalizeBlocks([]))
  const [pendingEditorDraftPreludes, setPendingEditorDraftPreludes] = useState([])
  const [autoSendRequest, setAutoSendRequest] = useState(null)
  const [hasComposerContent, setHasComposerContent] = useState(false)
  const [isDirectAgentDraft, setIsDirectAgentDraft] = useState(false)

  const composerDraftTextRef = useRef('')
  const composerBlocksRef = useRef(normalizeBlocks([]))
  const activeThreadIdRef = useRef(String(activeThreadId || ''))
  const persistDraftTimerRef = useRef(null)
  const snapshotVersionRef = useRef(0)
  const hydratedThreadRef = useRef('')
  const editedThreadRef = useRef('')
  const storageWarningRef = useRef(false)
  const warnStorageFailure = useCallback(() => {
    if (storageWarningRef.current) return
    storageWarningRef.current = true
    void requestAppAlert({ title: translateRef.current('core:composerReferences.draftStorageTitle'), message: translateRef.current('core:composerReferences.draftStorageError') })
  }, [])

  const syncComposerMetadata = useCallback((nextBlocks = composerBlocksRef.current, nextDraftText = composerDraftTextRef.current) => {
    const nextMeta = deriveComposerDraftMetadata({
      composerBlocks: nextBlocks,
      composerDraftText: nextDraftText,
    })
    setHasComposerContent((prev) => (
      prev === nextMeta.hasComposerContent ? prev : nextMeta.hasComposerContent
    ))
    setIsDirectAgentDraft((prev) => (
      prev === (nextMeta.isDirectAgentDraft || composerRoleTargetsRef.current.length > 0) ? prev : (nextMeta.isDirectAgentDraft || composerRoleTargetsRef.current.length > 0)
    ))
    return nextMeta
  }, [])

  const clearScheduledDraftPersist = useCallback(() => {
    const timer = persistDraftTimerRef.current
    if (!timer) return
    clearTimeout(timer)
    persistDraftTimerRef.current = null
  }, [])

  const persistComposerDraftNow = useCallback(() => {
    const threadId = String(activeThreadIdRef.current || '').trim()
    if (!threadId) return
    if (hydratedThreadRef.current !== threadId && editedThreadRef.current !== threadId) return
    // Chips are kept as they are, beside the typed text, so they come back as chips.
    const snapshot = {
      text: String(composerDraftTextRef.current || ''),
      blocks: normalizeBlocks(composerBlocksRef.current),
      roleTargets: composerRoleTargetsRef.current,
    }
    void composerDraftStorage.write(threadId, snapshot).then(() => { storageWarningRef.current = false }, warnStorageFailure)
    try {
      const raw = window.localStorage.getItem(CHAT_DRAFT_STORAGE_KEY)
      const byThread = raw ? JSON.parse(raw) : {}
      const next = byThread && typeof byThread === 'object' ? { ...byThread } : {}
      if (snapshot.text.trim() || snapshot.blocks.length || snapshot.roleTargets.length) {
        next[threadId] = snapshot
      } else {
        delete next[threadId]
      }
      window.localStorage.setItem(CHAT_DRAFT_STORAGE_KEY, JSON.stringify(next))
    } catch {
      // Non-fatal.
    }
  }, [warnStorageFailure])

  const scheduleComposerDraftPersist = useCallback(() => {
    clearScheduledDraftPersist()
    if (!String(activeThreadIdRef.current || '').trim()) return
    persistDraftTimerRef.current = setTimeout(() => {
      persistDraftTimerRef.current = null
      persistComposerDraftNow()
    }, CHAT_DRAFT_SAVE_DEBOUNCE_MS)
  }, [clearScheduledDraftPersist, persistComposerDraftNow])

  const applyComposerSnapshot = useCallback(({
    nextBlocks = composerBlocksRef.current,
    nextDraftText = composerDraftTextRef.current,
    nextRoleTargets = composerRoleTargetsRef.current,
    assumeBlocksNormalized = false,
    syncExternalBlocks = true,
    forceBlocksSync = false,
    syncExternalDraftText = false,
    forceDraftSync = false,
    focusComposer = false,
    schedulePersist = true,
  } = {}) => {
    snapshotVersionRef.current += 1
    if (schedulePersist) editedThreadRef.current = activeThreadIdRef.current
    const normalizedBlocks = nextBlocks === composerBlocksRef.current
      ? composerBlocksRef.current
      : (assumeBlocksNormalized ? nextBlocks : normalizeBlocks(nextBlocks))
    const normalizedDraftText = String(nextDraftText ?? '')
    const blocksChanged = normalizedBlocks !== composerBlocksRef.current
    const draftChanged = normalizedDraftText !== composerDraftTextRef.current
    const targets = normalizeComposerRoleTargets(nextRoleTargets)
    if (JSON.stringify(targets) !== JSON.stringify(composerRoleTargetsRef.current)) {
      composerRoleTargetsRef.current = targets
      setComposerRoleTargetsState(targets)
    }

    if (blocksChanged) {
      composerBlocksRef.current = normalizedBlocks
      publishPageNotes(activeThreadIdRef.current, normalizedBlocks)
    }

    if (syncExternalBlocks && (blocksChanged || forceBlocksSync)) {
      setComposerBlocksState((prev) => (prev === normalizedBlocks ? prev : normalizedBlocks))
      setComposerBlocksSyncVersion((prev) => prev + 1)
    }

    if (draftChanged) {
      composerDraftTextRef.current = normalizedDraftText
    }

    if (syncExternalDraftText && (draftChanged || forceDraftSync)) {
      setComposerDraftTextState((prev) => (
        prev === normalizedDraftText ? prev : normalizedDraftText
      ))
      setComposerDraftSyncVersion((prev) => prev + 1)
    }

    syncComposerMetadata(normalizedBlocks, normalizedDraftText)
    if (schedulePersist) {
      scheduleComposerDraftPersist()
    }
    if (focusComposer) {
      requestAnimationFrame(() => {
        composerInputRef?.current?.focus?.()
      })
    }

    return {
      blocks: normalizedBlocks,
      draftText: normalizedDraftText,
      blocksChanged,
      draftChanged,
    }
  }, [
    composerInputRef,
    scheduleComposerDraftPersist,
    syncComposerMetadata,
  ])

  const focusComposerDraftInput = useCallback(() => {
    requestAnimationFrame(() => {
      composerInputRef?.current?.focus?.()
    })
  }, [composerInputRef])

  const setComposerDraftText = useCallback((valueOrUpdater, options = {}) => {
    const nextDraftText = typeof valueOrUpdater === 'function'
      ? valueOrUpdater(composerDraftTextRef.current)
      : valueOrUpdater
    return applyComposerSnapshot({
      nextBlocks: composerBlocksRef.current,
      nextDraftText,
      nextRoleTargets: options.roleTargets ?? (String(nextDraftText ?? '') ? composerRoleTargetsRef.current : []),
      syncExternalDraftText: options.syncExternalDraftText !== false,
      forceDraftSync: options.forceDraftSync === true,
      focusComposer: options.focusComposer === true,
      schedulePersist: options.schedulePersist !== false,
    }).draftText
  }, [applyComposerSnapshot])

  const setComposerRoleTargets = useCallback((value) => {
    applyComposerSnapshot({ nextRoleTargets: value })
  }, [applyComposerSnapshot])

  const setComposerBlocks = useCallback((valueOrUpdater, options = {}) => {
    const nextBlocks = typeof valueOrUpdater === 'function'
      ? valueOrUpdater(composerBlocksRef.current)
      : valueOrUpdater
    return applyComposerSnapshot({
      nextBlocks,
      assumeBlocksNormalized: options.assumeBlocksNormalized === true,
      syncExternalBlocks: options.syncExternalBlocks !== false,
      forceBlocksSync: options.forceBlocksSync === true,
      nextDraftText: composerDraftTextRef.current,
      syncExternalDraftText: options.syncExternalDraftText === true,
      forceDraftSync: options.forceDraftSync === true,
      focusComposer: options.focusComposer === true,
      schedulePersist: options.schedulePersist !== false,
    }).blocks
  }, [applyComposerSnapshot])

  const syncComposerBlocks = useCallback((nextBlocks, options = {}) => ({
    blocks: setComposerBlocks(nextBlocks, {
      ...options,
      assumeBlocksNormalized: options.assumeBlocksNormalized !== false,
      syncExternalBlocks: options.syncExternalBlocks === true,
    }),
  }), [setComposerBlocks])

  const setComposerFromMarkdownText = useCallback((valueOrUpdater, options = {}) => {
    const currentMarkdown = serializeComposerBlocksAndDraft({
      blocks: composerBlocksRef.current,
      draftText: composerDraftTextRef.current,
      trimOuterWhitespace: false,
    })
    const nextValue = typeof valueOrUpdater === 'function'
      ? valueOrUpdater(currentMarkdown)
      : valueOrUpdater
    const nextMarkdown = String(nextValue ?? '')

    // A message brought back for editing is plain text in the input; only its quotes and notes are chips again.
    // With `append` it goes after the draft already there, which keeps its own chips and roles.
    const { quotes, notes, text } = splitMessageNotes(nextMarkdown)
    applyComposerSnapshot({
      nextBlocks: normalizeBlocks([...(options.append ? composerBlocksRef.current : []), ...quotes.map((quote) => createReplyQuoteBlock(quote)), ...notes.map((note) => createPageNoteBlock(note))]),
      nextDraftText: options.append ? [composerDraftTextRef.current.trim(), text].filter(Boolean).join('\n\n') : text,
      nextRoleTargets: options.append ? composerRoleTargetsRef.current : options.roleTargets || [],
      syncExternalDraftText: true,
      forceDraftSync: true,
      focusComposer: options.focusComposer === true,
    })
    return nextMarkdown
  }, [applyComposerSnapshot])

  // What the user types stays in the input, fences included; chips come only from pastes and
  // from the app (an editor selection, a quote, terminal output).
  const handleComposerDraftTextChange = useCallback((nextDraftValue, options = {}) => {
    const nextSnapshot = applyComposerSnapshot({
      nextBlocks: composerBlocksRef.current,
      assumeBlocksNormalized: true,
      syncExternalBlocks: false,
      nextDraftText: String(nextDraftValue ?? ''),
      nextRoleTargets: options.roleTargets ?? composerRoleTargetsRef.current,
      syncExternalDraftText: false,
    })
    return nextSnapshot.draftText
  }, [applyComposerSnapshot])

  useEffect(() => {
    const nextThreadId = String(activeThreadId || '')
    flushComposerDraftBeforeThreadChange({
      currentThreadId: activeThreadIdRef.current,
      nextThreadId,
      clearScheduledDraftPersist,
      persistComposerDraftNow,
    })
    activeThreadIdRef.current = nextThreadId
    hydratedThreadRef.current = ''
    editedThreadRef.current = ''
    setPendingEditorDraftPreludes([])
    if (!activeThreadId) {
      applyComposerSnapshot({
        nextBlocks: normalizeBlocks([]),
        nextDraftText: '',
        nextRoleTargets: [],
        syncExternalDraftText: true,
        forceDraftSync: true,
        schedulePersist: false,
      })
      return
    }

    try {
      const raw = window.localStorage.getItem(CHAT_DRAFT_STORAGE_KEY)
      const byThread = raw ? JSON.parse(raw) : {}
      const draft = restoreComposerDraft(byThread?.[activeThreadId])
      applyComposerSnapshot({
        nextBlocks: normalizeBlocks(draft.blocks),
        nextDraftText: draft.text,
        nextRoleTargets: draft.roleTargets,
        syncExternalDraftText: true,
        forceDraftSync: true,
        schedulePersist: false,
      })
    } catch {
      applyComposerSnapshot({
        nextBlocks: normalizeBlocks([]),
        nextDraftText: '',
        nextRoleTargets: [],
        syncExternalDraftText: true,
        forceDraftSync: true,
        schedulePersist: false,
      })
    }
    let cancelled = false
    const version = snapshotVersionRef.current
    void composerDraftStorage.read(nextThreadId).then((stored) => {
      if (cancelled || activeThreadIdRef.current !== nextThreadId || snapshotVersionRef.current !== version) return
      hydratedThreadRef.current = nextThreadId
      if (stored === undefined) return
      const draft = restoreComposerDraft(stored)
      applyComposerSnapshot({ nextBlocks: normalizeBlocks(draft.blocks), nextDraftText: draft.text,
        nextRoleTargets: draft.roleTargets, syncExternalDraftText: true, forceDraftSync: true, schedulePersist: false })
    }).catch(() => { if (!cancelled) warnStorageFailure() })
    return () => { cancelled = true }
  }, [
    activeThreadId,
    applyComposerSnapshot,
    clearScheduledDraftPersist,
    persistComposerDraftNow,
    warnStorageFailure,
  ])

  // Notes written beside the browser's page and quotes from replies, after this thread's draft is back.
  useEffect(() => takeNotesOfferedToComposer(activeThreadId, (notes) => {
    setComposerBlocks((blocks) => notes.reduce(withPageNote, blocks))
  }), [activeThreadId, setComposerBlocks])

  useEffect(() => {
    const pending = pendingChatDraftInjection
    if (!pending?.id) return
    if (!activeThreadId) return
    const targetThreadId = String(pending.threadId || '').trim()
    if (targetThreadId && targetThreadId !== activeThreadId) return

    const injectedText = String(pending.text || '').trim()
    const injectedBlocks = normalizeInjectedComposerBlocksPayload(
      pending.composerBlocks || pending.composerSegments || [],
    )
    if (!injectedText && injectedBlocks.length === 0) {
      clearPendingChatDraftInjection()
      return
    }

    let nextComposerBlocks = null
    let nextComposerDraftText = ''
    let insertedCodeBlockIds = []

    if (injectedBlocks.length > 0) {
      const currentBlocks = normalizeBlocks(composerBlocksRef.current)
      const currentDraftText = String(composerDraftTextRef.current || '')
      const replaceMode = pending.mode === 'replace'
      // Injected content joins the chips; what the user typed stays in the input.
      if (replaceMode) {
        nextComposerBlocks = normalizeBlocks(injectedBlocks)
        nextComposerDraftText = ''
      } else {
        nextComposerBlocks = normalizeBlocks([...currentBlocks, ...injectedBlocks])
        nextComposerDraftText = currentDraftText
      }
      // A request sent with the chips goes into the input, after what the user typed, to edit before sending.
      const requestText = String(pending.draftText || '').trim()
      if (requestText) {
        const typed = nextComposerDraftText.replace(/\s+$/, '')
        nextComposerDraftText = typed ? `${typed}\n\n${requestText}` : requestText
      }
      insertedCodeBlockIds = injectedBlocks
        .filter((block) => block?.type === 'code')
        .map((block) => String(block.id || '').trim())
        .filter(Boolean)
    } else if (pending.mode === 'snippet') {
      nextComposerBlocks = normalizeBlocks(composerBlocksRef.current)
      nextComposerDraftText = appendComposerSnippet(
        composerDraftTextRef.current,
        injectedText,
      )
    } else if (pending.mode === 'replace') {
      nextComposerBlocks = normalizeBlocks([])
      nextComposerDraftText = injectedText
    } else {
      nextComposerBlocks = normalizeBlocks(composerBlocksRef.current)
      nextComposerDraftText = appendInjectedText(composerDraftTextRef.current, injectedText, pending.mode)
    }

    applyComposerSnapshot({
      nextBlocks: nextComposerBlocks,
      nextDraftText: nextComposerDraftText,
      syncExternalDraftText: true,
      nextRoleTargets: pending.mode === 'replace' ? [] : composerRoleTargetsRef.current,
      forceDraftSync: true,
      focusComposer: pending.focusComposer !== false,
    })
    if (pending.autoSend) setAutoSendRequest({ id: pending.id, threadId: activeThreadId, text: nextComposerDraftText.trim() })

    const editorPrelude = normalizePendingEditorDraftPrelude({
      ...pending,
      blockIds: insertedCodeBlockIds,
    })
    if (editorPrelude) {
      setPendingEditorDraftPreludes((prev) => {
        const next = prev.filter((item) => item && item.id !== editorPrelude.id)
        next.push(editorPrelude)
        return next
      })
    } else if (pending.hiddenPrefix) {
      setPendingContextPrefix(
        pending.hiddenPrefix,
        activeThreadId ? { threadId: activeThreadId } : undefined,
      )
    }

    clearPendingChatDraftInjection()
  }, [
    activeThreadId,
    clearPendingChatDraftInjection,
    pendingChatDraftInjection,
    setPendingContextPrefix,
    applyComposerSnapshot,
  ])

  useEffect(() => () => {
    clearScheduledDraftPersist()
    persistComposerDraftNow()
  }, [clearScheduledDraftPersist, persistComposerDraftNow])

  return {
    composerDraftText,
    composerRoleTargets, composerRoleTargetsRef, setComposerRoleTargets,
    composerDraftSyncVersion,
    composerBlocksSyncVersion,
    setComposerDraftText,
    composerBlocks,
    setComposerBlocks,
    pendingEditorDraftPreludes,
    setPendingEditorDraftPreludes,
    composerDraftTextRef,
    composerBlocksRef,
    autoSendRequest,
    setAutoSendRequest,
    hasComposerContent,
    isDirectAgentDraft,
    focusComposerDraftInput,
    syncComposerBlocks,
    setComposerFromMarkdownText,
    handleComposerDraftTextChange,
  }
}
