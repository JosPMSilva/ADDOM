import { useCallback, useEffect, useMemo, useRef } from 'react'
import useTurnMessageQueueStore from '../../store/useTurnMessageQueueStore.js'
import useChatStore from '../../store/useChatStore.js'
import {
  MAX_QUEUED_TURN_MESSAGES,
  MAX_TURN_MESSAGE_CHARS,
  TURN_MESSAGE_STATUS,
  fitsRunningTurn,
  normalizeTurnMessageAttachments,
} from '../../../common/chat/turn-user-message.mjs'
import { isDirectAgentCommandText } from './direct-agent-command-parser.mjs'
import { formatNumber } from '../../i18n/formatters.mjs'
import { useBackgroundHelperWake } from './use-background-helper-wake.mjs'

// A provider that runs the whole turn on its own side takes no input until the turn ends, so its
// messages wait in the queue. No current provider works this way.
export function providerTakesTurnMessages(manifest = null) {
  if (!manifest || typeof manifest !== 'object') return true
  if (String(manifest.providerClass || '').trim() === 'agent_runtime') return false
  return manifest.capabilities?.agentRuntime !== true
}

// Plain text and staged attachments can join a running turn or wait in the queue;
// slash commands and explicit agent mentions keep the replace-the-turn flow.
export function isTurnMessageCandidate(content = '', { attachmentCount = 0 } = {}) {
  const text = String(content || '').trim()
  const hasAttachments = Number(attachmentCount) > 0
  if (!text && !hasAttachments) return false
  if (text.startsWith('/')) return false
  return !isDirectAgentCommandText(text)
}

function newMessageId() {
  try {
    return crypto.randomUUID()
  } catch {
    return `turn-message-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
  }
}

// Whether the queue may start its next turn now. A stopped turn shows as not streaming
// before its end event pauses the queue, so only a completed turn (which bumps flushSeq)
// releases it; the count seen first counts as handled.
export function decideQueueFlush({ handledSeq, thread = {}, isStreaming = false } = {}) {
  const flushSeq = Number(thread?.flushSeq || 0)
  if (handledSeq === undefined) return { handledSeq: flushSeq, send: false }
  const ready = !isStreaming && thread?.paused !== true && (thread?.queued?.length || 0) > 0 && handledSeq !== flushSeq
  return { handledSeq, send: ready }
}

const EMPTY_THREAD = Object.freeze({ queued: [], inTurn: [], paused: false, pausedReason: '', flushSeq: 0 })

export async function startQueuedTurnMessage({ threadId, messageId, sendMessage, store = useTurnMessageQueueStore.getState() } = {}) {
  const entry = store.getThread(threadId).queued.find((item) => item.id === messageId)
  if (!entry || typeof sendMessage !== 'function') return false
  const attachments = Array.isArray(entry.attachments) && entry.attachments.length > 0 ? entry.attachments : undefined
  try {
    const sendOptions = { preserveComposerContext: true, ...(attachments ? { attachmentsOverride: attachments } : {}) }
    if (await sendMessage(entry.text, undefined, sendOptions) === false) return false
  } catch { return false }
  store.removeQueued(threadId, messageId)
  store.resume(threadId, { flush: false })
  return true
}

// A message sent to the running turn can change only while the turn has not read it. It is
// taken back from the turn first; only then does it leave the list (and, to edit, go to the
// composer). The turn may end meanwhile and return it to the queue, where the same action
// applies to it. Returns what happened: withdrawn, queued, read, ending, or skipped.
export async function withdrawTurnMessageFromTurn({
  threadId = '', id = '', toEdit = false, toComposer = () => {}, edit = () => {}, remove = () => {},
  notice = () => {}, t = (key, options) => options?.defaultValue || key,
  withdraw = (payload) => window.addom?.chat?.withdrawTurnMessage?.(payload),
  store = () => useTurnMessageQueueStore.getState(),
  isOpen = () => true,
} = {}) {
  const item = store().getThread(threadId).inTurn.find((entry) => entry.id === id)
  if (!item || item.status !== TURN_MESSAGE_STATUS.pending) return 'skipped'
  store().setInTurnStatus(threadId, id, 'withdrawing')
  let result = null
  try {
    result = await withdraw({ threadId, clientMessageId: id })
  } catch {
    result = null
  }
  const current = store()
  const thread = current.getThread(threadId)
  if (result?.withdrawn === true) {
    current.dropInTurn(threadId, id)
    // The composer belongs to the open thread: a message taken back for editing after the user
    // left its thread waits in its own thread's queue instead.
    if (toEdit && isOpen(threadId)) toComposer(item.text, item.attachments)
    else if (toEdit) current.enqueue(threadId, { id, text: item.text, attachments: item.attachments, returned: true })
    return 'withdrawn'
  }
  if (thread.queued.some((entry) => entry.id === id)) {
    if (!toEdit) remove(id)
    else if (isOpen(threadId)) edit(id)
    return 'queued'
  }
  const alreadyRead = t('core:chat.turnMessages.alreadyRead', { defaultValue: 'The turn already read this message, so it stays as sent.' })
  if (!thread.inTurn.some((entry) => entry.id === id)) {
    notice(alreadyRead)
    return 'read'
  }
  current.setInTurnStatus(threadId, id, TURN_MESSAGE_STATUS.pending)
  if (result?.reason === 'turn_ended') {
    notice(t('core:chat.turnMessages.turnEnding', { defaultValue: 'The turn is ending. This message goes back to the queue, where you can edit or remove it.' }))
    return 'ending'
  }
  notice(alreadyRead)
  return 'read'
}

export function useTurnMessageComposer({
  activeThreadId = '',
  isStreaming = false,
  selectedProviderManifest = null,
  sendMessage = () => {},
  pushNotice = () => {},
  setComposerFromMarkdownText = () => {},
  setAttachedImages = () => {},
  attachedImagesRef,
  composerDraftTextRef,
  composerBlocksRef,
  t = (key, options) => options?.defaultValue || key,
} = {}) {
  const supportsTurnMessages = providerTakesTurnMessages(selectedProviderManifest)
  const thread = useTurnMessageQueueStore((s) => s.threads[activeThreadId] || EMPTY_THREAD)
  const handledFlushSeqRef = useRef({})
  const startingThreadsRef = useRef(new Set())
  useBackgroundHelperWake({ activeThreadId, isStreaming, sendMessage, queueBusy: thread.paused || thread.queued.length > 0 })

  const noticeQueueFull = useCallback(() => {
    pushNotice({
      type: 'warning',
      text: t('core:chat.turnMessages.queueFull', {
        count: MAX_QUEUED_TURN_MESSAGES,
        defaultValue: 'The queue holds {{count}} messages. Remove one or wait for the turn to end.',
      }),
    })
  }, [pushNotice, t])

  const noticeTooLongForTurn = useCallback(() => {
    pushNotice({
      type: 'info',
      text: t('core:chat.turnMessages.tooLongForTurn', {
        count: formatNumber(MAX_TURN_MESSAGE_CHARS),
        defaultValue: 'Messages added to a running turn hold up to {{count}} characters. This one is queued and starts its own turn.',
      }),
    })
  }, [pushNotice, t])

  const deliverToTurn = useCallback(async (threadId, id, text, attachments = []) => {
    const normalizedAttachments = normalizeTurnMessageAttachments(attachments)
    const store = useTurnMessageQueueStore.getState()
    store.trackInTurn(threadId, { id, text, attachments: normalizedAttachments, status: 'sending' })
    let result = null
    try {
      result = await window.addom?.chat?.sendTurnMessage?.({
        threadId,
        clientMessageId: id,
        text,
        ...(normalizedAttachments.length > 0 ? { attachments: normalizedAttachments } : {}),
      })
    } catch {
      result = null
    }
    const status = String(result?.status || '')
    if (status === TURN_MESSAGE_STATUS.pending || status === TURN_MESSAGE_STATUS.delivered) {
      useTurnMessageQueueStore.getState().setInTurnStatus(threadId, id, status)
      return
    }
    // The turn could not take it. Unless the turn already ended and moved it back to the
    // queue, it waits there for the next turn.
    const current = useTurnMessageQueueStore.getState()
    if (!current.getThread(threadId).inTurn.some((item) => item.id === id)) return
    current.dropInTurn(threadId, id)
    if (current.enqueue(threadId, { id, text, attachments: normalizedAttachments })) return
    noticeQueueFull()
    const draft = String(composerDraftTextRef?.current || '').trim()
    if (!draft && !(composerBlocksRef?.current?.length > 0) && text) setComposerFromMarkdownText(text)
    if (normalizedAttachments.length > 0 && !(attachedImagesRef?.current?.length > 0)) {
      setAttachedImages(normalizedAttachments)
    }
  }, [attachedImagesRef, composerBlocksRef, composerDraftTextRef, noticeQueueFull, setAttachedImages, setComposerFromMarkdownText])

  // Returns true when the message left the composer (sent into the turn or queued).
  const sendDuringTurn = useCallback((content, { queue = false, attachments = [] } = {}) => {
    const threadId = String(activeThreadId || '').trim()
    const text = String(content || '').trim()
    const normalizedAttachments = normalizeTurnMessageAttachments(attachments)
    if (!threadId || (!text && normalizedAttachments.length === 0)) return false
    const tooLong = !queue && supportsTurnMessages && !fitsRunningTurn(text)
    if (queue || !supportsTurnMessages || tooLong) {
      if (useTurnMessageQueueStore.getState().enqueue(threadId, { text, attachments: normalizedAttachments })) {
        if (tooLong) noticeTooLongForTurn()
        return true
      }
      noticeQueueFull()
      return false
    }
    void deliverToTurn(threadId, newMessageId(), text, normalizedAttachments)
    return true
  }, [activeThreadId, deliverToTurn, noticeQueueFull, noticeTooLongForTurn, supportsTurnMessages])

  const startQueuedTurn = useCallback((entry) => {
    if (!entry || startingThreadsRef.current.has(activeThreadId)) return
    // The queue moves on only after this turn completes, not while it is starting.
    handledFlushSeqRef.current[activeThreadId] = useTurnMessageQueueStore.getState().getThread(activeThreadId).flushSeq
    startingThreadsRef.current.add(activeThreadId)
    void startQueuedTurnMessage({ threadId: activeThreadId, messageId: entry.id, sendMessage })
      .finally(() => { startingThreadsRef.current.delete(activeThreadId) })
  }, [activeThreadId, sendMessage])

  // One queued message starts one turn, after the previous turn completed.
  useEffect(() => {
    if (!activeThreadId) return
    const decision = decideQueueFlush({ handledSeq: handledFlushSeqRef.current[activeThreadId], thread, isStreaming })
    handledFlushSeqRef.current[activeThreadId] = decision.handledSeq
    if (!decision.send) return
    startQueuedTurn(useTurnMessageQueueStore.getState().getThread(activeThreadId).queued[0])
  }, [activeThreadId, isStreaming, startQueuedTurn, thread])

  const queueActions = useMemo(() => {
    const toComposer = (text, attachments = []) => {
      const draft = String(composerDraftTextRef?.current || '').trim()
      if (text) setComposerFromMarkdownText(draft ? `${draft}\n\n${text}` : text)
      const normalizedAttachments = normalizeTurnMessageAttachments(attachments)
      if (normalizedAttachments.length > 0) {
        setAttachedImages((prev) => {
          const existing = Array.isArray(prev) ? prev : []
          const seen = new Set(existing.map((entry) => entry?.attachmentId || entry?.id).filter(Boolean))
          return [...existing, ...normalizedAttachments.filter((entry) => !seen.has(entry.attachmentId || entry.id))]
        })
      }
    }
    const remove = (id) => { useTurnMessageQueueStore.getState().removeQueued(activeThreadId, id) }
    const edit = (id) => {
      const entry = useTurnMessageQueueStore.getState().removeQueued(activeThreadId, id)
      if (entry) toComposer(entry.text, entry.attachments)
    }
    const withdrawInTurn = (id, { toEdit = false } = {}) => withdrawTurnMessageFromTurn({
      threadId: activeThreadId, id, toEdit, toComposer, edit, remove, isOpen: (threadId) => useChatStore.getState().activeThreadId === threadId,
      notice: (text) => pushNotice({ type: 'info', text }), t,
    })
    return {
      remove,
      edit,
      removeInTurn: (id) => withdrawInTurn(id),
      editInTurn: (id) => withdrawInTurn(id, { toEdit: true }),
      sendNow: (id) => {
        const store = useTurnMessageQueueStore.getState()
        if (isStreaming) {
          if (!supportsTurnMessages) return
          const waiting = store.getThread(activeThreadId).queued.find((item) => item.id === id)
          if (waiting && !fitsRunningTurn(waiting.text)) { noticeTooLongForTurn(); return }
          const entry = store.removeQueued(activeThreadId, id)
          if (entry) void deliverToTurn(activeThreadId, entry.id, entry.text, entry.attachments)
          return
        }
        const entry = store.getThread(activeThreadId).queued.find((item) => item.id === id)
        if (!entry) return
        startQueuedTurn(entry)
      },
      sendNext: () => {
        if (isStreaming) return
        const store = useTurnMessageQueueStore.getState()
        const entry = store.getThread(activeThreadId).queued[0]
        if (!entry) return
        startQueuedTurn(entry)
      },
    }
  }, [activeThreadId, composerDraftTextRef, deliverToTurn, isStreaming, noticeTooLongForTurn, pushNotice, setAttachedImages, setComposerFromMarkdownText, startQueuedTurn, supportsTurnMessages, t])

  const turnMessageQueue = useMemo(() => ({
    queued: thread.queued,
    inTurn: thread.inTurn,
    paused: thread.paused,
    pausedReason: thread.pausedReason,
    isStreaming,
    supportsTurnMessages,
    actions: queueActions,
  }), [thread.queued, thread.inTurn, thread.paused, thread.pausedReason, isStreaming, supportsTurnMessages, queueActions])

  return {
    supportsTurnMessages,
    sendDuringTurn,
    turnMessageQueue,
  }
}
