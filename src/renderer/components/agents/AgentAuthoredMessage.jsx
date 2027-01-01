import React from 'react'

import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import { MemoMessageBubble } from '../chat/MessageBubble.jsx'
import UserMessageCollapse from '../chat/UserMessageCollapse.jsx'
import { agentAuthorLabel } from './agent-author-label.mjs'

export default function AgentAuthoredMessage({ message, parentLabel = '', parentNodeId = '' }) {
  const { t } = useRendererTranslation(['core'])
  const label = agentAuthorLabel(message, { parentLabel, parentNodeId, t })
  if (!label) return <MemoMessageBubble message={message} />
  return (
    <section
      className="min-w-0"
      aria-label={label}
      data-ui="agent-authored-brief"
      data-author-kind={String(message?.authorKind || 'orchestrator')}
    >
      <p className="mb-1 text-[11px] text-text-tertiary">{label}</p>
      {/* The chat's message bubble, on the other side and only outlined: the user did not write this. */}
      <div className="w-fit max-w-[max(58%,min(100%,22rem))] whitespace-pre-wrap break-words rounded-xl rounded-bl-sm border border-divider px-4 py-3 text-text-primary select-text chat-typo-user-body">
        <UserMessageCollapse stateKey={message?.id}>{String(message?.content || '')}</UserMessageCollapse>
      </div>
    </section>
  )
}
