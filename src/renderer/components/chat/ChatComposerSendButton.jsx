import React from 'react'
import { SendIcon, StopIcon } from './ChatComposerIcons.jsx'
import { ConversationComposerActionButton } from './ConversationComposerFoundation.jsx'

/** The composer's one action button: Send, or Stop during a turn until something is typed. */
export default function ChatComposerSendButton({
  isStreaming = false,
  sendDisabled = true,
  onSend = () => {},
  onStop = () => {},
  streamingSendTakesTurnMessages = true,
  t,
}) {
  if (isStreaming && !sendDisabled) {
    // Typing during a turn turns Stop into Send; a second Escape still stops.
    const label = streamingSendTakesTurnMessages
      ? t('core:chat.turnMessages.sendIntoTurnEnter', { defaultValue: 'Send into this turn (Enter). Tab queues it for after the turn. Esc twice stops the turn.' })
      : t('core:chat.turnMessages.queueEnter', { defaultValue: 'Queue for after this turn (Enter). Esc twice stops the turn.' })
    return (
      <ConversationComposerActionButton onClick={onSend} aria-label={label} title={label} data-ui="chat-composer-send">
        <SendIcon />
      </ConversationComposerActionButton>
    )
  }
  if (isStreaming) {
    return (
      <ConversationComposerActionButton
        tone="stop"
        onClick={onStop}
        aria-label={t('core:chat.controlRail.stopResponse', { defaultValue: 'Stop response' })}
        title={t('core:chat.attachments.common.cancel', { defaultValue: 'Cancel' })}
        data-ui="chat-composer-stop"
      >
        <StopIcon />
      </ConversationComposerActionButton>
    )
  }
  return (
    <ConversationComposerActionButton
      onClick={onSend}
      disabled={sendDisabled}
      aria-label={t('core:chat.controlRail.sendMessage', { defaultValue: 'Send message' })}
      title={t('core:chat.controlRail.sendEnter', { defaultValue: 'Send (Enter)' })}
      data-ui="chat-composer-send"
    >
      <SendIcon />
    </ConversationComposerActionButton>
  )
}
