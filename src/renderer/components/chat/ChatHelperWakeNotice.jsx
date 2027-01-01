import React, { useState } from 'react'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import useBackgroundHelperWakeStore from '../../store/useBackgroundHelperWakeStore.js'

// Shown when agents finished but ADDOM will not start the turn itself. A question has its own card,
// and a thread that was closed goes on by itself once it is open.
const HOLD_TEXT = {
  failed: ['helperWakeFailed', 'Agents finished. Their results are waiting because the last turn failed.'],
  stopped: ['helperWakeStopped', 'Agents ended. Their results are waiting because you stopped the turn.'],
  interrupted: ['helperWakeStopped', 'Agents ended. Their results are waiting because you stopped the turn.'],
  helpers_stopped: ['helperWakeHelpersStopped', 'Agents stopped. Their partial results are waiting.'],
  commands_stopped: ['commandWakeStoppedByUser', 'Background command stopped. Its result is waiting.'],
  blocked: ['helperWakeBlocked', 'Agents finished. ADDOM could not start a turn for their results.'],
  limit: ['helperWakeLimit', 'Agents finished. ADDOM paused after three automatic turns.'],
  restored: ['helperWakeRestored', 'Agents finished before ADDOM closed. Their results are waiting.'],
}

const COMMAND_HOLD_TEXT = {
  failed: ['commandWakeFailed', 'A background command finished. Its result is waiting because the last turn failed.'],
  stopped: ['commandWakeStopped', 'A background command finished. Its result is waiting because you stopped the turn.'],
  interrupted: ['commandWakeStopped', 'A background command finished. Its result is waiting because you stopped the turn.'],
  helpers_stopped: ['commandWakeStopped', 'A background command finished. Its result is waiting because you stopped the turn.'],
  commands_stopped: ['commandWakeStoppedByUser', 'Background command stopped. Its result is waiting.'],
  blocked: ['commandWakeBlocked', 'A background command finished. ADDOM could not start a turn for its result.'],
  limit: ['commandWakeLimit', 'A background command finished. ADDOM paused after three automatic turns.'],
}

// One waiting command is named; several share the sentences above.
const NAMED_COMMAND_HOLD_TEXT = {
  failed: ['commandWakeFailedNamed', '{{command}} finished, but the last turn failed.'],
  stopped: ['commandWakeStoppedNamed', '{{command}} finished after you stopped the turn.'],
  interrupted: ['commandWakeStoppedNamed', '{{command}} finished after you stopped the turn.'],
  helpers_stopped: ['commandWakeStoppedNamed', '{{command}} finished after you stopped the turn.'],
  commands_stopped: ['commandWakeStoppedByUserNamed', '{{command}} was stopped. Its result is waiting.'],
  blocked: ['commandWakeBlockedNamed', '{{command}} finished. ADDOM could not start a turn for its result.'],
  limit: ['commandWakeLimitNamed', '{{command}} finished. ADDOM paused after three automatic turns.'],
}
const COMMAND_MARK = '\u0000'

function NamedCommandText({ t, text, command }) {
  // Each language puts the command where its sentence needs it.
  const [before, after = ''] = t(`core:chat.turnMessages.${text[0]}`, { command: COMMAND_MARK, defaultValue: text[1] }).split(COMMAND_MARK)
  return (
    <>
      {before}
      <code title={command} className="inline-block max-w-80 truncate align-bottom font-mono text-[0.92em] text-text-primary">{command}</code>
      {after}
    </>
  )
}

export default function ChatHelperWakeNotice({ threadId = '', isStreaming = false }) {
  const { t } = useRendererTranslation(['core'])
  const [stoppingCommands, setStoppingCommands] = useState(false)
  const hold = useBackgroundHelperWakeStore(state => state.threads[threadId]?.hold || '')
  const pending = useBackgroundHelperWakeStore(state => state.threads[threadId]?.pending)
  const pendingKinds = useBackgroundHelperWakeStore(state => state.threads[threadId]?.pendingKinds)
  const pendingCommands = useBackgroundHelperWakeStore(state => state.threads[threadId]?.pendingCommands)
  const count = pending?.length || 0
  const running = useBackgroundHelperWakeStore(state => state.threads[threadId]?.running || 0)
  const runningCommands = useBackgroundHelperWakeStore(state => state.threads[threadId]?.runningCommands || 0)
  const commandOnlyHold = count > 0 && pending.every((id) => pendingKinds?.[id] === 'command')
  const text = (commandOnlyHold ? COMMAND_HOLD_TEXT[hold] : null) || HOLD_TEXT[hold]
  const namedCommand = commandOnlyHold && count === 1 && NAMED_COMMAND_HOLD_TEXT[hold] ? pendingCommands?.[pending[0]] || '' : ''
  if (isStreaming) return null
  const showRunning = running > 0 || runningCommands > 0
  const showHold = Boolean(text && count > 0)
  if (!showRunning && !showHold) return null
  const handleStopCommands = async () => {
    if (stoppingCommands) return
    setStoppingCommands(true)
    useBackgroundHelperWakeStore.getState().commandsStopped(threadId)
    try {
      await window.addom?.chat?.stopWakeBackgroundCommands?.(threadId)
    } catch {
      // Main process emits live running counts when state settles; leave UI unlocked for retry.
    } finally {
      setStoppingCommands(false)
    }
  }
  const commandRunningText = hold
    ? t('core:chat.turnMessages.commandRunningPaused', { defaultValue: 'Background command is running. Automatic continuation is paused.' })
    : t('core:chat.turnMessages.commandRunning', { defaultValue: 'Background command is running. ADDOM will continue when it finishes.' })
  return (
    <>
      {running > 0 ? (
        <section data-ui="chat-helper-running" className="mb-2 flex items-center gap-2 rounded-lg border border-surface-border bg-surface px-3 py-2 chat-typo-exec-header-meta">
          <p role="status" className="min-w-0 flex-1 text-text-secondary">{t('core:chat.turnMessages.helperRunning', { defaultValue: 'Agents are running.' })}</p>
          <button type="button" data-ui="chat-helper-stop"
            className="min-h-6 shrink-0 rounded-md border border-surface-border px-2 py-0.5 text-text-secondary transition-colors hover:border-border-hover hover:text-text-primary"
            onClick={() => { useBackgroundHelperWakeStore.getState().helpersStopped(threadId); window.addom.chat.cancel(threadId) }}>
            {t('core:chat.turnMessages.helperStop', { defaultValue: 'Stop agents' })}
          </button>
        </section>
      ) : null}
      {runningCommands > 0 ? (
        <section data-ui="chat-command-running" className="mb-2 flex items-center gap-2 rounded-lg border border-surface-border bg-surface px-3 py-2 chat-typo-exec-header-meta">
          <p role="status" className="min-w-0 flex-1 text-text-secondary">{commandRunningText}</p>
          <button type="button" data-ui="chat-command-stop" disabled={stoppingCommands}
            className="min-h-6 shrink-0 rounded-md border border-surface-border px-2 py-0.5 text-text-secondary transition-colors hover:border-border-hover hover:text-text-primary disabled:opacity-50"
            onClick={() => { void handleStopCommands() }}>
            {t('core:chat.turnMessages.commandStop', { defaultValue: 'Stop command' })}
          </button>
        </section>
      ) : null}
      {showHold ? (
        <section data-ui="chat-helper-wake-notice" className="mb-2 flex items-center gap-2 rounded-lg border border-surface-border bg-surface px-3 py-2 chat-typo-exec-header-meta">
          <p role="status" className="min-w-0 flex-1 text-text-secondary">
            {namedCommand
              ? <NamedCommandText t={t} text={NAMED_COMMAND_HOLD_TEXT[hold]} command={namedCommand} />
              : t(`core:chat.turnMessages.${text[0]}`, { count, defaultValue: text[1] })}
          </p>
          <button type="button" data-ui="chat-helper-wake-continue"
            className="min-h-6 shrink-0 rounded-md border border-surface-border px-2 py-0.5 text-text-secondary transition-colors hover:border-border-hover hover:text-text-primary"
            onClick={() => useBackgroundHelperWakeStore.getState().release(threadId, { byUser: true })}>
            {t('core:chat.turnMessages.wakeUseResult', { count, defaultValue: count === 1 ? 'Use the result' : 'Use the results' })}
          </button>
        </section>
      ) : null}
    </>
  )
}
