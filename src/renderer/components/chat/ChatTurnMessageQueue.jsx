import React, { useLayoutEffect, useRef } from 'react'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import {
  MAX_QUEUED_TURN_MESSAGES,
  MAX_TURN_MESSAGE_CHARS,
  TURN_MESSAGE_STATUS,
  fitsRunningTurn,
  summarizeTurnMessageAttachments,
} from '../../../common/chat/turn-user-message.mjs'
import { messagePreview } from '../../../common/chat/message-notes.mjs'
import Icon from '../ui/Icon.jsx'
import { formatNumber } from '../../i18n/formatters.mjs'
import IconButton from '../ui/IconButton.jsx'

const BUTTON_CLASS = 'min-h-6 shrink-0 rounded-md border border-surface-border px-2 py-0.5 text-[11px] text-text-secondary transition-colors hover:border-border-hover hover:text-text-primary'
// The preview shows the message on at most two lines, its line breaks read as spaces; Edit shows it whole.
// A pending message reads one step below the conversation text. Its 2px padding centres the first line on the 24px
// controls; the 11px labels beside it keep the same 20px line and padding so they centre there too.
const PREVIEW_CLASS = 'line-clamp-2 min-w-0 flex-1 break-words py-0.5 text-[13px] leading-5 text-text-secondary'
// Headings stay in view while the list scrolls under them. A sticky offset counts from inside the list's
// 8px padding, so -top-2 pins the heading to the list's edge and keeps it off the first message at rest.
const HEADING_CLASS = 'sticky -top-2 z-[1] -mx-2 -mt-2 mb-1 flex items-center gap-2 bg-surface px-2 pb-1 pt-2'

function inTurnHeading(t, waitingOnUser = false) {
  if (waitingOnUser) return t('core:chat.turnMessages.inTurnHeadingDecision', { defaultValue: 'Sent to this turn. Read when it continues after your decision, or sent after the turn ends.' })
  return t('core:chat.turnMessages.inTurnHeading', { defaultValue: 'Sent to this turn. Read at its next step, or sent after the turn if it ends first.' })
}

const PAUSED_HEADINGS = {
  stopped: ['queuePausedStopped', 'Queued. Paused because the turn was stopped.'],
  failed: ['queuePausedFailed', 'Queued. Paused because the turn failed.'],
  question: ['queuePausedQuestion', 'Queued. Paused until you answer the question.'],
  away: ['queuePausedAway', 'Queued. Paused because the turn ended while this chat was not open.'],
  restart: ['queuePausedRestart', 'Queued. Paused because ADDOM was restarted before the turn finished.'],
}

function queueHeading(t, { paused, pausedReason, isStreaming }) {
  if (paused) {
    const [key, defaultValue] = PAUSED_HEADINGS[pausedReason] || PAUSED_HEADINGS.stopped
    return t(`core:chat.turnMessages.${key}`, { defaultValue })
  }
  if (isStreaming) return t('core:chat.turnMessages.queueAfterTurn', { defaultValue: 'Queued. Sent when this turn is over, one turn each.' })
  return t('core:chat.turnMessages.queueSending', { defaultValue: 'Queued. Sending the next message.' })
}

// A message added to the list scrolls into view inside the list; the page never scrolls.
function useRevealNewItems(listRef, ids) {
  const seenRef = useRef(null)
  useLayoutEffect(() => {
    const list = listRef.current
    const seen = seenRef.current
    seenRef.current = new Set(ids)
    if (!list || !seen) return
    const added = ids.find((id) => !seen.has(id))
    if (!added) return
    const row = [...list.querySelectorAll('[data-turn-message-id]')].find((node) => node.dataset.turnMessageId === added)
    if (!row) return
    const heading = row.closest('[data-turn-message-group]')?.querySelector('[data-turn-message-heading]')
    const top = row.offsetTop - (heading?.offsetHeight || 0)
    const bottom = row.offsetTop + row.offsetHeight
    if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight
    else if (top < list.scrollTop) list.scrollTop = top
  }, [listRef, ids])
}

// The item's controls sit together on one soft pill: remove, edit, then send as the rightmost action.
// The pill centres on the item's full height; the index and text stay on the first line.
function ItemActions({ t, index, label, disabled = false, onEdit, onRemove, kind, send = null }) {
  return (
    <div className="flex shrink-0 items-center self-center rounded-md bg-surface-panel" data-ui="chat-turn-message-actions">
      <IconButton variant="quiet" onClick={onRemove} disabled={disabled} data-ui={`chat-turn-message-${kind}remove`}
        label={label('remove', index)} title={t('core:chat.turnMessages.remove', { defaultValue: 'Remove' })}>
        <Icon name="trash" size={13} />
      </IconButton>
      <IconButton variant="quiet" onClick={onEdit} disabled={disabled} data-ui={`chat-turn-message-${kind}edit`}
        label={label('edit', index)} title={t('core:chat.turnMessages.edit', { defaultValue: 'Edit' })}>
        <Icon name="pencil-simple" size={13} />
      </IconButton>
      {send && (
        <IconButton variant="quiet" onClick={send.onClick} data-ui="chat-turn-message-send-now" label={send.label} title={send.title}>
          <Icon name="play" size={13} />
        </IconButton>
      )}
    </div>
  )
}

function QueueMessageBody({ item = {} }) {
  const attachments = Array.isArray(item.attachments) ? item.attachments : []
  const attachmentSummary = attachments.length > 0 ? summarizeTurnMessageAttachments(attachments) : ''
  return (
    <div className="min-w-0 flex-1">
      {item.text ? <p className={PREVIEW_CLASS}>{messagePreview(item.text)}</p> : null}
      {attachmentSummary ? (
        <div className="mt-0.5 flex flex-wrap items-center gap-1" data-ui="chat-turn-message-attachments">
          {attachments.map((entry, idx) => (
            <span
              key={entry.id || entry.attachmentId || idx}
              className="inline-flex max-w-[14rem] items-center gap-1 truncate rounded bg-surface-panel px-1.5 py-0.5 text-[11px] text-text-tertiary"
            >
              <Icon name={entry.kind === 'image' ? 'image' : 'paperclip'} size={11} />
              <span className="truncate">{entry.fileName || entry.filename || (entry.kind === 'image' ? 'Image' : 'File')}</span>
            </span>
          ))}
        </div>
      ) : null}
    </div>
  )
}

// Messages sent while a turn runs: the ones handed to the turn, and the ones waiting for it to end.
// The card has a fixed maximum height; more messages scroll inside it, so it never covers the chat.
export default function ChatTurnMessageQueue({ queue = null, waitingOnUser = false }) {
  const { t } = useRendererTranslation(['core'])
  const listRef = useRef(null)
  const queued = Array.isArray(queue?.queued) ? queue.queued : []
  const inTurn = Array.isArray(queue?.inTurn) ? queue.inTurn : []
  useRevealNewItems(listRef, [...inTurn, ...queued].map((item) => item.id))
  if (queued.length === 0 && inTurn.length === 0) return null
  const { paused = false, pausedReason = '', isStreaming = false, supportsTurnMessages = false, actions = {} } = queue
  const canSendNow = !isStreaming || supportsTurnMessages
  const sendNowLabel = isStreaming
    ? t('core:chat.turnMessages.sendIntoTurn', { defaultValue: 'Send into this turn' })
    : t('core:chat.turnMessages.sendNow', { defaultValue: 'Send now' })
  const inTurnLabel = (action, index) => (action === 'edit'
    ? t('core:chat.turnMessages.editInTurnItem', { index, defaultValue: 'Edit message {{index}} sent to this turn' })
    : t('core:chat.turnMessages.removeInTurnItem', { index, defaultValue: 'Remove message {{index}} sent to this turn' }))
  const queuedLabel = (action, index) => (action === 'edit'
    ? t('core:chat.turnMessages.editItem', { index, defaultValue: 'Edit queued message {{index}}' })
    : t('core:chat.turnMessages.removeItem', { index, defaultValue: 'Remove queued message {{index}}' }))
  return (
    <section data-ui="chat-turn-message-queue" aria-label={t('core:chat.turnMessages.regionLabel', { defaultValue: 'Messages sent during the turn' })}
      className="mb-2 overflow-hidden rounded-lg border border-surface-border bg-surface text-sm">
      <div ref={listRef} data-ui="chat-turn-message-list" className="relative max-h-[min(11rem,25dvh)] overflow-y-auto overscroll-contain p-2">
        {inTurn.length > 0 && (
          <div data-turn-message-group="in-turn" data-ui="chat-turn-message-in-turn">
            <p className={`${HEADING_CLASS} text-[11px] text-text-tertiary`} data-turn-message-heading role="status">{inTurnHeading(t, waitingOnUser)}</p>
            <ul className="space-y-1">
              {inTurn.map((item, index) => {
                const sending = item.status === 'sending'
                const editable = item.status === TURN_MESSAGE_STATUS.pending || item.status === 'withdrawing'
                return (
                  <li key={item.id} data-turn-message-id={item.id} className="flex items-start gap-1.5 rounded-md bg-surface-panel/40 px-2 py-1">
                    <QueueMessageBody item={item} />
                    {sending && (
                      <span className="shrink-0 pt-0.5 text-[11px] leading-5 text-text-tertiary" data-ui="chat-turn-message-sending">
                        {t('core:chat.turnMessages.statusSending', { defaultValue: 'Sending to this turn…' })}
                      </span>
                    )}
                    {editable && (
                      <ItemActions t={t} index={index + 1} label={inTurnLabel} kind="in-turn-"
                        disabled={item.status === 'withdrawing'}
                        onEdit={() => actions.editInTurn?.(item.id)} onRemove={() => actions.removeInTurn?.(item.id)} />
                    )}
                  </li>
                )
              })}
            </ul>
          </div>
        )}
        {queued.length > 0 && (
          <div className={inTurn.length > 0 ? 'mt-2' : ''} data-turn-message-group="queued" data-ui="chat-turn-message-queued">
            <div className={HEADING_CLASS} data-turn-message-heading>
              <p className="min-w-0 flex-1 text-[11px] text-text-tertiary" role="status">{queueHeading(t, { paused, pausedReason, isStreaming })}</p>
              <span className="text-[11px] text-text-tertiary" aria-label={t('core:chat.turnMessages.queueCount', {
                count: queued.length, max: MAX_QUEUED_TURN_MESSAGES, defaultValue: '{{count}} of {{max}} queued',
              })}>{`${queued.length}/${MAX_QUEUED_TURN_MESSAGES}`}</span>
              {paused && !isStreaming && (
                <button type="button" className={BUTTON_CLASS} onClick={() => actions.sendNext?.()} data-ui="chat-turn-message-send-next">
                  {t('core:chat.turnMessages.sendNext', { defaultValue: 'Send next' })}
                </button>
              )}
            </div>
            <ol className="space-y-1">
              {queued.map((item, index) => (
                <li key={item.id} data-turn-message-id={item.id} className="flex items-start gap-1.5 rounded-md bg-surface-panel/40 px-2 py-1" data-ui="chat-turn-message-queued-item">
                  <span className="pt-0.5 text-[11px] leading-5 text-text-tertiary">{index + 1}</span>
                  <QueueMessageBody item={item} />
                  {isStreaming && canSendNow && !fitsRunningTurn(item.text) ? (
                    <span className="pt-0.5 text-[11px] leading-5 text-text-tertiary" data-ui="chat-turn-message-too-long">
                      {t('core:chat.turnMessages.tooLongItem', { count: formatNumber(MAX_TURN_MESSAGE_CHARS), defaultValue: 'Over {{count}} characters: starts its own turn' })}
                    </span>
                  ) : null}
                  <ItemActions t={t} index={index + 1} label={queuedLabel} kind=""
                    onEdit={() => actions.edit?.(item.id)} onRemove={() => actions.remove?.(item.id)}
                    send={canSendNow && !(isStreaming && !fitsRunningTurn(item.text))
                      ? { onClick: () => actions.sendNow?.(item.id), label: `${sendNowLabel} (${index + 1})`, title: sendNowLabel }
                      : null} />
                </li>
              ))}
            </ol>
          </div>
        )}
      </div>
    </section>
  )
}
