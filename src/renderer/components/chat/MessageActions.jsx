import React from 'react'
import { stripCitationMarkers } from '../../../common/chat/citation-markers.mjs'
import { messageAsWritten } from '../../../common/chat/message-notes.mjs'
import CopyBlockButton from './CopyBlockButton.jsx'
import {
  formatMessageTime, formatMessageTimeFull, getMessageSourceText, getMessageTimestamp,
  MESSAGE_ACTION_ICON_BUTTON_CLASS, MESSAGE_TIME_CLASS,
} from './chat-message-actions.mjs'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import Icon from '../ui/Icon.jsx'

function MessageActions({ message, onEdit, onRetry, canRetry = false, disabled = false }) {
  const { t, locale } = useRendererTranslation()
  if (message.status === 'streaming') return null
  const source = getMessageSourceText(message)
  const text = message.role === 'user' ? messageAsWritten(source) : stripCitationMarkers(source)
  const at = getMessageTimestamp(message)
  const showRetry = message.role === 'assistant' && message.localPromptBudgetBlock?.kind !== 'local_prompt_budget_block'
    && canRetry && typeof onRetry === 'function'
  const isUser = message.role === 'user'
  const time = at > 0 ? (
    <time
      key="time"
      dateTime={new Date(at).toISOString()}
      title={formatMessageTimeFull(at, { locale })}
      className={MESSAGE_TIME_CLASS}
      data-ui="message-time"
    >
      {formatMessageTime(at, { locale })}
    </time>
  ) : null
  const copy = text ? (
    <CopyBlockButton
      key="copy"
      text={text}
      iconOnly
      variant="ghost"
      boxClassName="h-6 w-6"
      iconClassName="text-xs"
      className=""
      idleLabel={t('core:messageActions.copy')}
      copiedLabel={t('core:messageActions.copied')}
      failedLabel={t('core:messageActions.copyFailed')}
    />
  ) : null
  const edit = isUser && typeof onEdit === 'function' ? (
    <button
      key="edit"
      type="button"
      className={MESSAGE_ACTION_ICON_BUTTON_CLASS}
      disabled={disabled}
      aria-label={t('core:messageActions.edit')}
      title={t('core:messageActions.edit')}
      onClick={() => {
        void onEdit(message)
      }}
    >
      <Icon name="pencil-simple" size={13} />
    </button>
  ) : null
  const retry = showRetry ? (
    <button key="retry" type="button" className={MESSAGE_ACTION_ICON_BUTTON_CLASS} disabled={disabled}
      aria-label={t('core:messageActions.retry')} title={t('core:messageActions.retryHint')} onClick={() => onRetry(message)}>
      <Icon name="arrow-clockwise" size={13} />
    </button>
  ) : null
  // The row mirrors its message: the time sits on the chat's outer edge (left for replies, right
  // for the user's prompts), text actions next to it, and the copy icon on the inner end.
  const items = isUser ? [copy, edit, time] : [time, retry, copy]
  return (
    <div
      className={`flex flex-wrap items-center gap-0.5 ${isUser ? 'mt-1 -mr-1.5 justify-end' : '-ml-1.5'}`}
      data-ui="message-actions"
      data-retry-visible={showRetry ? 'true' : undefined}
    >
      {items}
    </div>
  )
}

// Memoized: it re-renders only when its props change (React memo, compared with Object.is).
export default React.memo(MessageActions)
