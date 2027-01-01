import React from 'react'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import {
  normalizeTimelineReviewNotes,
  normalizeTimelineUserAction,
  timelineActionKeepsNotes,
  timelineActionStartedByAddom,
} from '../../../common/chat/timeline-user-action.mjs'

const ACTION_LABELS = {
  synthesize_direction: 'Plan direction response sent',
  draft_plan: 'Create implementation plan',
  revise_plan: 'Revise implementation plan',
  implement_plan: 'Implement plan',
  terminate_plan: 'Terminate plan',
  continue_helpers: 'Use the result',
}

// A button the user pressed to start a turn, shown as what they said: a user bubble like a typed message.
// Turns ADDOM starts itself have no row here; their reason opens the turn's execution stream.
export default function UserActionMarker({ action = '', reviewNotes = [] }) {
  const { t } = useRendererTranslation(['core'])
  const normalized = normalizeTimelineUserAction(action)
  if (!normalized || timelineActionStartedByAddom(normalized)) return null
  const notes = timelineActionKeepsNotes(normalized) ? normalizeTimelineReviewNotes(reviewNotes) : []
  // Answers to the plan's questions speak for themselves; a direction change says so above the words that asked for it.
  const answered = normalized === 'synthesize_direction' && notes.some((note) => note.excerpt)
  const label = normalized === 'synthesize_direction' && notes.length > 0
    ? t('core:chat.planDirection.change', { defaultValue: 'Change direction' })
    : t(`core:chat.timelineActions.${normalized}`, { defaultValue: ACTION_LABELS[normalized] })
  return (
    <div data-ui="chat-user-action" className="flex min-w-0 justify-end pb-7">
      <div className="min-w-0 max-w-[max(58%,min(100%,22rem))] select-text break-words rounded-xl rounded-br-sm bg-chat-user-surface px-4 py-3 text-chat-user-text chat-typo-user-body">
        {answered ? null : <div>{label}</div>}
        {/* The comments the revision was asked to address, so they stay readable after the plan changes. */}
        {notes.length > 0 ? (
          <ul data-ui="chat-user-action-review-notes" className={answered ? 'flex flex-col gap-2' : 'mt-2 flex flex-col gap-2 border-t border-chat-user-border pt-2'}>
            {notes.map((note, index) => (
              <li key={index} className="min-w-0">
                {note.excerpt ? <div className="truncate text-xs text-text-muted">{'“'}{note.excerpt}{'”'}</div> : null}
                <div className="whitespace-pre-wrap">{note.instruction}</div>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </div>
  )
}
