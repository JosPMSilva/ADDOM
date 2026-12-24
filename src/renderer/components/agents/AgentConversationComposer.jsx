import React from 'react'

import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import { SendIcon, StopIcon } from '../chat/ChatComposerIcons.jsx'
import ChatComposerDraftTextarea from '../chat/ChatComposerDraftTextarea.jsx'
import ChatTurnMessageQueue from '../chat/ChatTurnMessageQueue.jsx'
import { TaskDockView } from '../chat/ComposerTaskDock.jsx'
import { useEscapeStop } from '../chat/use-escape-stop.mjs'
import ContextMeter from '../chat/ContextMeter.jsx'
import { ProviderMark } from '../chat/ProviderMark.jsx'
import { getLogoUrl } from '../../utils/model-logos.js'
import { RAIL_LABEL_TEXT } from '../chat/rail-label-text.mjs'
import ConversationComposerFoundation, {
  ConversationComposerActionButton,
  ConversationComposerInputSurface,
} from '../chat/ConversationComposerFoundation.jsx'

// The main chat's composer shape: one box with the draft and its buttons on one row, and the
// route in the line under it, lined up with the draft text, at the main status line's text size.
export default function AgentConversationComposer({
  disabled = false,
  submitting = false,
  active = false,
  running = false,
  stopping = false,
  placeholder = '',
  sendLabel = 'Send',
  sendTitle = '',
  sendingLabel = '',
  stopLabel = 'Stop',
  stoppingLabel = '',
  route = null,
  taskList = null,
  taskDockKey = '',
  taskRunning = null,
  contextUsage = null,
  queue = null,
  draftText = undefined,
  lastPrompt = '',
  onDraftChange = null,
  onSubmit = () => {},
  onStop = () => {},
}) {
  const { t } = useRendererTranslation(['core'])
  const [internalText, setInternalText] = React.useState('')
  const controlled = draftText !== undefined
  const text = controlled ? String(draftText ?? '') : internalText
  const setText = React.useCallback((next) => {
    if (controlled) onDraftChange?.(next)
    else setInternalText(next)
  }, [controlled, onDraftChange])
  const submitLockRef = React.useRef(false)
  // As in the main chat: a second Escape stops the running turn.
  const { armed: stopArmed, handleKeyDown: handleEscapeStop } = useEscapeStop({ active: active && !stopping, scopeKey: taskDockKey, onStop })
  const stopHint = stopArmed ? t('core:chat.turnMessages.escapeAgain', { defaultValue: 'Press Esc again to stop' }) : ''
  const providerLabel = String(route?.providerLabel || '').trim()
  const modelLabel = String(route?.modelLabel || '').trim()
  const routeLabel = String(route?.label || '').trim()
  const busyLabel = submitting ? (sendingLabel || `${sendLabel}…`) : stopping ? (stoppingLabel || `${stopLabel}…`) : ''
  const agentTaskList = Array.isArray(taskList?.tasks) && taskList.tasks.length > 0
    ? { ...taskList, notes: [] }
    : null
  const isTaskRunning = typeof taskRunning === 'boolean' ? taskRunning : active
  const canSend = !disabled && !submitting && text.trim().length > 0
  const submit = async ({ queue: queueNext = false } = {}) => {
    const value = text.trim()
    if (!value || !canSend || submitLockRef.current) return
    submitLockRef.current = true
    setText('')
    let accepted = false
    try {
      accepted = (await onSubmit(value, { queue: queueNext })) !== false
    } catch {
      accepted = false
    } finally {
      submitLockRef.current = false
    }
    if (!accepted) setText((current) => current || value)
  }
  return (
    <ConversationComposerFoundation variant="agent">
      <div
        className="mx-auto w-full"
        style={{ maxWidth: 'var(--app-chat-composer-max-width)' }}
        data-ui="agent-conversation-composer"
        aria-busy={submitting || stopping}
      >
        {agentTaskList ? <TaskDockView key={taskDockKey} taskList={agentTaskList} running={isTaskRunning} /> : null}
        {queue ? <ChatTurnMessageQueue queue={queue} /> : null}
        <ConversationComposerInputSurface data-ui="agent-conversation-composer-input-surface">
          <div className="flex min-h-[38px] items-stretch gap-2 py-1.5 pl-4 pr-2.5">
            <div className="min-w-0 flex-1 self-start text-sm text-text-primary">
              <ChatComposerDraftTextarea
                composerDraftText={text}
                onDraftTextChange={(value) => {
                  setText(value)
                  return value
                }}
                onKeyDown={(event) => {
                  const plain = !event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey && !event.isComposing
                  if (handleEscapeStop(event)) return
                  // As in the main chat: Up in an empty draft brings back the user's last message.
                  if (event.key === 'ArrowUp' && plain && !running && !text && lastPrompt) {
                    event.preventDefault()
                    setText(lastPrompt)
                    return
                  }
                  if (event.key === 'Enter' && !event.shiftKey) {
                    event.preventDefault()
                    void submit({ queue: false })
                    return
                  }
                  if (running && event.key === 'Tab' && !event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey && text.trim().length > 0) {
                    event.preventDefault()
                    void submit({ queue: true })
                  }
                }}
                // Stays on while a message goes out: switching it off would drop the cursor.
                disabled={disabled}
                placeholder={stopHint || placeholder}
                draftTextareaMaxHeight={160}
                slashCommandsEnabled={false}
              />
            </div>
            {/* One button, as in the main composer: Stop while the agent runs and nothing can be sent;
                a typed follow-up turns it back into Send. */}
            <div className="flex h-[38px] shrink-0 items-center self-end">
              {active && !canSend ? (
                <ConversationComposerActionButton
                  tone="stop"
                  onClick={() => { void onStop() }}
                  disabled={stopping}
                  aria-label={stopLabel}
                  title={stopLabel}
                  data-ui="agent-conversation-composer-stop"
                >
                  <StopIcon />
                </ConversationComposerActionButton>
              ) : (
                <ConversationComposerActionButton
                  onClick={() => { void submit({ queue: false }) }}
                  disabled={!canSend}
                  aria-label={sendLabel}
                  title={sendTitle || sendLabel}
                  data-ui="agent-conversation-composer-send"
                >
                  <SendIcon />
                </ConversationComposerActionButton>
              )}
            </div>
          </div>
        </ConversationComposerInputSurface>
        <div className="@container/agent-rail flex min-h-8 items-center gap-2 pl-[17px] pr-[11px] pt-1" data-ui="agent-conversation-composer-status-line">
          {providerLabel && modelLabel ? (
            <div
              // Set like the main composer's rail: the provider's mark, the model, then the effort.
              className="flex min-w-0 flex-1 items-center gap-2 text-[11.5px]"
              title={routeLabel}
              aria-label={routeLabel}
              data-ui="agent-conversation-composer-route"
            >
              <span className="shrink-0 text-text-secondary"><ProviderMark providerId={route?.providerId} logoUrl={getLogoUrl(route?.logoPath)} label={providerLabel} /></span>
              <span className={`min-w-0 truncate font-medium text-text-subtle ${RAIL_LABEL_TEXT}`}>{modelLabel}</span>
              {route?.effortLabel ? <span className={`max-w-[35%] shrink-0 truncate border-l border-text-muted/35 pl-2 text-text-secondary ${RAIL_LABEL_TEXT}`}><span className="text-text-tertiary @max-2xs/agent-rail:hidden">{t('core:chat.controlRail.reasoningEffort.chipLabel', { defaultValue: 'Effort' })} </span>{route.effortLabel}</span> : null}
            </div>
          ) : <span className="flex-1" aria-hidden="true" />}
          <p
            className={stopHint && !text.trim() ? 'sr-only' : `shrink-0 text-[11.5px] ${stopHint ? 'text-text-secondary' : 'text-text-tertiary'}`}
            role="status"
            aria-live="polite"
          >
            {busyLabel || stopHint}
          </p>
          {contextUsage ? (
            <div className="flex w-8 shrink-0 justify-center" data-ui="agent-conversation-composer-status-meter">
              <ContextMeter usage={contextUsage} compact />
            </div>
          ) : null}
        </div>
      </div>
    </ConversationComposerFoundation>
  )
}
