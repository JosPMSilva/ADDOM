import { useCallback, useEffect, useRef } from 'react'
import { createInterruptedTurnContinuation } from './interrupted-turn-action.mjs'
import { formatInterruptedAgentSummaries, loadInterruptedAgentSummaries, selectInterruptedAgentSummaries } from './interrupted-agent-summaries.mjs'
import useAgentRunStore from '../../store/useAgentRunStore.js'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'

export function useInterruptedTurnContinuation({
  activeThreadId,
  activeProjectId,
  continuationText,
  queueChatDraftInjection,
  setActiveThread,
  clearPendingChatDraftInjection,
  getComposerRevision = () => '',
}) {
  const { t } = useRendererTranslation(['core'])
  const requestSequence = useRef(0)
  useEffect(() => { requestSequence.current += 1 }, [activeProjectId, activeThreadId])
  return useCallback(async (turn = {}) => {
    const requestId = ++requestSequence.current
    const composerRevision = getComposerRevision()
    const scope = { projectId: activeProjectId, threadId: turn?.threadId || activeThreadId, turnId: turn?.turnId || '' }
    let nodes = selectInterruptedAgentSummaries(useAgentRunStore.getState(), scope)
    let unavailable = false
    if (scope.turnId && scope.projectId) {
      try {
        nodes = await loadInterruptedAgentSummaries(window.addom.agentRuns, scope)
      } catch { unavailable = true }
    }
    if (requestId !== requestSequence.current || composerRevision !== getComposerRevision()) return false
    const summaries = formatInterruptedAgentSummaries(nodes, {
      text: t('core:executionStream.actions.continueWithAgents', { defaultValue: 'Continue the interrupted work. Use the saved agent summaries below. Finish unfinished tasks; repeat completed tasks only if their inputs changed or verification is needed. Summaries may be shortened; inspect the saved agent conversation for details.' }),
      formatStatus: status => t(`core:agentNavigator.status.${status}`, { defaultValue: status }),
    })
    const unavailableNote = unavailable ? t('core:executionStream.actions.agentSummariesUnavailable', {
      defaultValue: 'Saved agent summaries could not be loaded. Check completed agent conversations before repeating their tasks.',
    }) : ''
    const continuation = createInterruptedTurnContinuation({
      threadId: scope.threadId,
      text: [summaries || continuationText, unavailableNote].filter(Boolean).join('\n\n'),
    })
    if (!continuation) return false
    queueChatDraftInjection({
      threadId: continuation.threadId,
      text: continuation.text,
      mode: 'replace',
      source: 'interrupted_turn_continue',
      focusComposer: continuation.focusComposer,
    })
    if (continuation.threadId === activeThreadId) return true
    const selected = await setActiveThread(continuation.threadId)
    if (selected) return true
    if (requestId === requestSequence.current) clearPendingChatDraftInjection()
    return false
  }, [
    activeThreadId,
    activeProjectId,
    clearPendingChatDraftInjection,
    continuationText,
    queueChatDraftInjection,
    setActiveThread,
    t,
    getComposerRevision,
  ])
}
