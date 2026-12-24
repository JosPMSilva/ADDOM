import React, { useMemo, useRef } from 'react'
import { projectStreamingFinalDocument } from '../../../common/chat/final-document-stream-projector.mjs'
import { stripCitationMarkers } from '../../../common/chat/citation-markers.mjs'
import { hasDelegationPayload } from '../../../common/chat/strip-delegation-payload.mjs'
import { groupPatchSegments, parseChatRenderSegments } from './chat-render-segments.mjs'
import { ensureUniqueSegmentIds, MemoProseMarkdown, normalizeAssistantDisplayProse, renderPlainProseText } from './message-bubble-render-utils.mjs'
import { renderChatRichContentSegments, useChatMarkdownComponents } from './chat-rich-content-renderer.jsx'

const TYPOGRAPHY_ROLE_CLASSNAME = {
  'assistant-bubble': 'chat-typo-content-prose',
  'exec-reasoning': 'chat-typo-exec-reasoning-prose',
  'agent-task': 'chat-typo-agent-task',
  'agent-result': 'chat-typo-agent-result',
}

const TYPOGRAPHY_ROLE_SURFACE_CLASSNAME = {
  'exec-reasoning': 'text-text-secondary',
}

const PLAIN_PROSE_CLASSNAME_BY_ROLE = {
  'exec-reasoning': 'whitespace-pre-wrap break-words text-text-secondary',
}

const DEFAULT_PLAIN_PROSE_CLASSNAME = 'whitespace-pre-wrap break-words text-chat-text'
const RAW_PATCH_LINE_RE = /^(?:diff --git\b|---\s+\S|\+\+\+\s+\S|@@(?:\s|$))/m
const TRAILING_NEWLINES_RE = /(?:\r?\n)+$/

const RichContentBlock = React.memo(function RichContentBlock({
  text = '',
  keyPrefix = 'assistant-rich',
  mode = 'assistant-message',
  isStreaming = false,
  typographyRole = '',
  featurePolicy = null,
  markdownComponents,
  plainProseClassName = DEFAULT_PLAIN_PROSE_CLASSNAME,
  keepParagraphs = false,
}) {
  const segments = useMemo(() => {
    try {
      const parsed = parseChatRenderSegments(text, {
        mode: isStreaming ? 'streaming' : 'final',
        parseStablePrefixOnly: false,
        // Reasoning is prose full of code-like symbols (=, ->, !==); detecting unfenced code there
        // turns paragraphs into code blocks. Fenced code still renders as code.
        extractStandaloneCode: typographyRole !== 'exec-reasoning',
        tailStrategy: 'raw_fallback',
      })
      return groupPatchSegments(ensureUniqueSegmentIds(parsed.segments))
    } catch {
      return [{
        id: 'assistant-rich-fallback',
        type: 'prose_markdown',
        text,
      }]
    }
  }, [text, typographyRole, isStreaming])

  const renderMarkdown = ({ key, text: proseText }) => (
    <MemoProseMarkdown
      key={key}
      text={keepParagraphs ? proseText : normalizeAssistantDisplayProse(proseText)}
      components={markdownComponents}
    />
  )
  const renderPlainProse = ({ key, text: proseText }) => renderPlainProseText(proseText, {
    keyPrefix: key,
    className: plainProseClassName,
    keepParagraphs,
  })

  return renderChatRichContentSegments(segments, {
    keyPrefix,
    mode,
    featurePolicy,
    isStreaming,
    renderMarkdown,
    renderPlainProse,
  })
})

export default function AssistantRichContent({
  text = '',
  keyPrefix = 'assistant-rich',
  mode = 'assistant-message',
  isStreaming = false,
  markdownComponentConfig = null,
  typographyRole = '',
  featurePolicy = null,
  className = '',
}) {
  const normalizedText = stripCitationMarkers(text)
  const normalizedTypographyRole = String(typographyRole || '').trim()
  const typographyRoleClassName = TYPOGRAPHY_ROLE_CLASSNAME[normalizedTypographyRole] || ''
  const typographySurfaceClassName = TYPOGRAPHY_ROLE_SURFACE_CLASSNAME[normalizedTypographyRole] || 'text-chat-text'
  const plainProseClassName = PLAIN_PROSE_CLASSNAME_BY_ROLE[normalizedTypographyRole] || DEFAULT_PLAIN_PROSE_CLASSNAME
  const markdownComponents = useChatMarkdownComponents({
    mode,
    config: markdownComponentConfig,
  })
  // Reasoning keeps the model's paragraphs: the answer-side join of stream-broken paragraphs would
  // merge every "Edge case N:" paragraph into one block (reasoning has its own word repair).
  const keepParagraphs = normalizedTypographyRole === 'exec-reasoning'

  // While streaming long reasoning, freeze completed top-level Markdown blocks behind React.memo
  // so each 32 ms chunk only re-parses the active tail. Keep projecting with settled:true once the
  // stream settles so already-mounted blocks do not unmount and drop selection on turn transition.
  const projectionRef = useRef(null)
  const canSplitStreamingBlocks = keepParagraphs
    && normalizedText.trim().length > 0
    && !RAW_PATCH_LINE_RE.test(normalizedText)
    && !hasDelegationPayload(normalizedText)
    && (isStreaming || projectionRef.current?.messageId === keyPrefix)
  const streamingProjection = useMemo(() => {
    if (!canSplitStreamingBlocks) {
      projectionRef.current = null
      return null
    }
    const next = projectStreamingFinalDocument({
      previous: projectionRef.current,
      messageId: keyPrefix,
      text: normalizedText,
      settled: !isStreaming,
    })
    projectionRef.current = next
    return next
  }, [canSplitStreamingBlocks, isStreaming, keyPrefix, normalizedText])

  if (!normalizedText.trim()) return null

  const useIncrementalBlocks = Boolean(
    streamingProjection
    && !streamingProjection.requiresDocumentContext,
  )
  const tailRenderText = useIncrementalBlocks ? String(streamingProjection.tail.renderText || '') : ''

  return (
    <div className={`min-w-0 break-words select-text ${typographySurfaceClassName} prose-chat ${typographyRoleClassName} ${className}`.trim()}>
      {useIncrementalBlocks ? (
        <>
          {streamingProjection.blocks.map((block) => {
            const blockText = String(block.text || '').replace(TRAILING_NEWLINES_RE, '')
            if (!blockText.trim()) return null
            return (
              <RichContentBlock
                key={block.id}
                text={blockText}
                keyPrefix={`${keyPrefix}:${block.id}`}
                mode={mode}
                isStreaming={false}
                typographyRole={normalizedTypographyRole}
                featurePolicy={featurePolicy}
                markdownComponents={markdownComponents}
                plainProseClassName={plainProseClassName}
                keepParagraphs={keepParagraphs}
              />
            )
          })}
          {tailRenderText.trim() ? (
            <RichContentBlock
              key={streamingProjection.tail.id}
              text={tailRenderText}
              keyPrefix={`${keyPrefix}:${streamingProjection.tail.id}`}
              mode={mode}
              isStreaming={isStreaming}
              typographyRole={normalizedTypographyRole}
              featurePolicy={featurePolicy}
              markdownComponents={markdownComponents}
              plainProseClassName={plainProseClassName}
              keepParagraphs={keepParagraphs}
            />
          ) : null}
        </>
      ) : (
        <RichContentBlock
          text={normalizedText}
          keyPrefix={keyPrefix}
          mode={mode}
          isStreaming={isStreaming}
          typographyRole={normalizedTypographyRole}
          featurePolicy={featurePolicy}
          markdownComponents={markdownComponents}
          plainProseClassName={plainProseClassName}
          keepParagraphs={keepParagraphs}
        />
      )}
    </div>
  )
}

export const MemoAssistantRichContent = React.memo(AssistantRichContent)
