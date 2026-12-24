import React from 'react'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import MessageBubbleUserAttachments from './MessageBubbleUserAttachments.jsx'
import FinalAnswerDocument from './final-document/FinalAnswerDocument.jsx'
import MessageActions from './MessageActions.jsx'
import TurnUsageDetails from './TurnUsageDetails.jsx'
import TurnWebSources from './TurnWebSources.jsx'
import useChatStore from '../../store/useChatStore.js'
import { isTurnQuestionPending } from './pending-turn-question.mjs'
import ComposerRoleChips from './ComposerRoleChips.jsx'
import UserMessageCollapse from './UserMessageCollapse.jsx'
import { splitComposerRoleMentions } from './composer-reference-utils.mjs'
import { useChatMarkdownComponents } from './chat-rich-content-renderer.jsx'
import {
  MemoProseMarkdown,
  messageTextNeedsMarkdownRuntime,
} from './message-bubble-render-utils.mjs'
import TurnNotices from './TurnNotices.jsx'
import { turnNotices } from './turn-notices.mjs'

function MessageBubble({ message, onCompact, onEdit, onRetry, canRetry = false, actionsDisabled = false, noticesInHeader = false, turnActivities }) {
  const { t, locale } = useRendererTranslation(['core'])
  const isUser = message.role === 'user'
  const isError = message.status === 'error'
  const isStreaming = message.status === 'streaming'

  const assistantDisplayText = String(message.content ?? '')
  const canonicalFinalText = !isStreaming && typeof message?.finalDocument?.text === 'string'
    ? message.finalDocument.text
    : assistantDisplayText
  const userReferenceText = isUser && typeof message.content === 'string'
    ? splitComposerRoleMentions(message.content, message.composerRoleTargets) : splitComposerRoleMentions('', message.composerRoleTargets)
  const userMessageNeedsMarkdownRuntime = isUser && messageTextNeedsMarkdownRuntime(userReferenceText.text)

  const markdownComponents = useChatMarkdownComponents({ mode: 'assistant-message' })
  const questionPending = useChatStore((state) => Boolean(message.questionUser) && isTurnQuestionPending(state, {
    turnId: message.streamMeta?.turnId || message.questionUser?.turnId,
    threadId: message.streamMeta?.threadId || message.questionUser?.threadId,
    requestId: message.questionUser?.requestId,
  }))
  const renderMarkdownText = ({ key, text }) => (
    <MemoProseMarkdown
      key={key}
      text={text}
      components={markdownComponents}
    />
  )

  const bubbleClassName = [
    'min-w-0 break-words select-text',
    isUser
      ? 'max-w-[58%] rounded-xl rounded-br-sm bg-chat-user-surface text-chat-user-text whitespace-pre-wrap px-4 py-3 chat-typo-user-body'
      : isError
        ? 'w-full max-w-none pr-2 py-1'
        : 'w-full max-w-none pr-2 py-1 text-chat-text prose-chat chat-typo-content-prose',
  ].join(' ')

  // The question card is this turn's next step; its details return with the answer.
  if (questionPending) return null

  return (
    <div data-ui="chat-message" className="min-w-0">
      <div className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}>
        <div className={bubbleClassName}>
          {isUser || isError ? (
            <>
              {isUser && <ComposerRoleChips roles={userReferenceText.roles} />}
              {isError && message.partialAssistantText && (
                <div className="mb-3 border-b border-divider pb-3 text-text-primary whitespace-normal prose-chat chat-typo-content-prose">
                  <p className="mb-1 text-xs text-text-muted">{t('core:contextSafety.partialResponse')}</p>
                  {renderMarkdownText({ key: `${message.id}:partial-markdown`, text: message.partialAssistantText })}
                </div>
              )}
              {isUser && Array.isArray(message.content) ? (
                <MessageBubbleUserAttachments
                  messageId={message.id}
                  parts={message.content}
                />
              ) : isUser && userMessageNeedsMarkdownRuntime ? (
                <UserMessageCollapse stateKey={message.id}>
                  <div className="whitespace-normal prose-chat chat-user-markdown-prose" data-ui="user-message-markdown">
                    {renderMarkdownText({ key: `${message.id}:user-markdown`, text: userReferenceText.text })}
                  </div>
                </UserMessageCollapse>
              ) : (
                isError
                  ? (noticesInHeader ? null : <TurnNotices notices={turnNotices(message, { t, locale })} onCompact={onCompact} actionsDisabled={actionsDisabled} />)
                  : <UserMessageCollapse stateKey={message.id}>{userReferenceText.text}</UserMessageCollapse>
              )}
              {isStreaming && <span className="inline-block w-1.5 h-3.5 ml-0.5 bg-accent thinking-cursor-strong rounded-sm align-middle" />}
            </>
          ) : (
            <>
              <FinalAnswerDocument
                text={canonicalFinalText}
                messageId={message.id}
                threadId={message?.streamMeta?.threadId}
                isStreaming={isStreaming}
                generatedArtifacts={message.generatedArtifacts}
              />
            </>
          )}
        </div>
      </div>
      {!isUser && !isError && !noticesInHeader && message.declinedActions ? <TurnNotices notices={turnNotices(message, { t, locale })} /> : null}
      {!isUser && !isStreaming ? <TurnWebSources activities={turnActivities} /> : null}
      <MessageActions message={message} onEdit={onEdit} onRetry={onRetry} canRetry={canRetry} disabled={actionsDisabled}>
        {!isUser && <TurnUsageDetails activities={turnActivities} icon="info" />}
      </MessageActions>
    </div>
  )
}

const MemoMessageBubble = React.memo(
  MessageBubble,
  (prev, next) => (
    prev.message?.id === next.message?.id
    && prev.message?.role === next.message?.role
    && prev.message?.status === next.message?.status
    && prev.message?.content === next.message?.content
    && prev.message?.providerErrorCode === next.message?.providerErrorCode
    && prev.message?.providerErrorReasonCode === next.message?.providerErrorReasonCode
    && prev.message?.accountPlanLimitResetHint === next.message?.accountPlanLimitResetHint
    && prev.message?.contextLimitError === next.message?.contextLimitError
    && prev.message?.localPromptBudgetBlock === next.message?.localPromptBudgetBlock
    && prev.message?.compactionRateLimit === next.message?.compactionRateLimit
    && prev.message?.compactionFailureReason === next.message?.compactionFailureReason
    && prev.message?.partialAssistantText === next.message?.partialAssistantText
    && prev.message?.failureReason === next.message?.failureReason
    && prev.message?.maxToolRounds === next.message?.maxToolRounds
    && prev.message?.finalDocument?.text === next.message?.finalDocument?.text
    && prev.message?.generatedArtifacts === next.message?.generatedArtifacts
    && prev.message?.declinedActions === next.message?.declinedActions
    && prev.message?.questionUser === next.message?.questionUser
    && prev.message?.streamMeta?.threadId === next.message?.streamMeta?.threadId
    && prev.message?.streamMeta?.turnId === next.message?.streamMeta?.turnId
    && prev.message?.streamMeta?.completedAt === next.message?.streamMeta?.completedAt
    && prev.message?.createdAt === next.message?.createdAt
    && prev.actionsDisabled === next.actionsDisabled
    && prev.noticesInHeader === next.noticesInHeader
    && prev.turnActivities === next.turnActivities
    && prev.onCompact === next.onCompact
    && prev.onEdit === next.onEdit && prev.onRetry === next.onRetry && prev.canRetry === next.canRetry
  ),
)

export { MessageBubble, MemoMessageBubble }
