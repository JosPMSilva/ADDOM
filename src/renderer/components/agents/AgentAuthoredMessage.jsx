import React from 'react'

import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import { MemoMessageBubble } from '../chat/MessageBubble.jsx'
import { agentAuthorLabel } from './agent-author-label.mjs'

export default function AgentAuthoredMessage({ message, parentLabel = '', parentNodeId = '' }) {
  const { t } = useRendererTranslation(['core'])
  const label = agentAuthorLabel(message, { parentLabel, parentNodeId, t })
  if (!label) return <MemoMessageBubble message={message} />
  return (
    <section
      className="min-w-0 border-l-2 border-divider py-1 pl-3"
      aria-label={label}
      data-ui="agent-authored-brief"
      data-author-kind={String(message?.authorKind || 'orchestrator')}
    >
      <p className="mb-1 text-[11px] text-text-tertiary">{label}</p>
      <div className="whitespace-pre-wrap break-words select-text text-text-secondary chat-typo-user-body">{String(message?.content || '')}</div>
    </section>
  )
}
