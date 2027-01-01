import React, { useEffect, useMemo, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { stripCitationMarkers } from '../../../../common/chat/citation-markers.mjs'
import { projectStreamingFinalDocument } from '../../../../common/chat/final-document-stream-projector.mjs'
import {
  hasDelegationPayload,
  stripDelegationPayloads,
} from '../../../../common/chat/strip-delegation-payload.mjs'
import { MemoProseMarkdown } from '../../markdown/LazyMarkdownRenderer.jsx'
import { ChartStreamingContext } from '../charts/chart-streaming-context.mjs'
import { AnswerBlockContext } from './answer-block-context.mjs'
import { createFinalAnswerMarkdownComponents } from './final-answer-markdown-components.jsx'
import { FinalAnswerMarkdownOptionsContext } from './final-answer-markdown-options-context.mjs'
import { collectInlineImageAttachmentIds, normalizeGeneratedArtifactMarkdownImages, orderArtifactsByMention } from './generated-artifact-image.mjs'
import { TurnFileStrip, TurnImageGalleryProvider } from './TurnFileGallery.jsx'

const CHAT_RENDER_DEBUG = import.meta.env.DEV && import.meta.env.VITE_CHAT_PERF_DEBUG === '1'
const EMPTY_GENERATED_ARTIFACTS = Object.freeze([])

function finalAnswerFootnotePrefix(messageId = '') {
  const source = String(messageId || 'message')
  let hash = 0x811c9dc5
  for (let index = 0; index < source.length; index += 1) {
    hash ^= source.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193)
  }
  const label = source.toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(-32)
  return `addom-${label || 'message'}-${(hash >>> 0).toString(36)}-`
}

function FinalAnswerFallback({ text = '' }) {
  return <p className="final-answer-fallback whitespace-pre-wrap break-words">{String(text ?? '')}</p>
}

const FinalAnswerMarkdownBlock = React.memo(function FinalAnswerMarkdownBlock({
  block = null,
  components = null,
  remarkRehypeOptions = null,
  messageId = '',
  cacheParse = true,
  originalSource,
}) {
  useEffect(() => {
    if (!CHAT_RENDER_DEBUG || !block?.id) return undefined
    console.debug(`[chat perf] final-block:mount block=${block.id}`)
    return () => console.debug(`[chat perf] final-block:unmount block=${block.id}`)
  }, [block?.id])

  const text = String(block?.renderText ?? block?.text ?? '')
  if (!text) return null
  return (
    <AnswerBlockContext.Provider value={{ block, complete: cacheParse, originalSource }}>
      <MemoProseMarkdown
        text={text}
        components={components}
        remarkRehypeOptions={remarkRehypeOptions}
        cacheKey={cacheParse ? messageId : undefined}
        softLineBreaks
        fallback={<FinalAnswerFallback text={text} />}
      />
    </AnswerBlockContext.Provider>
  )
})

export default function FinalAnswerDocument({
  text = '',
  messageId = '',
  threadId = '',
  isStreaming = false,
  generatedArtifacts = EMPTY_GENERATED_ARTIFACTS,
}) {
  const { t } = useTranslation('core')
  const sourceText = stripCitationMarkers(text)
  const strippedText = useMemo(() => stripDelegationPayloads(sourceText), [sourceText])
  const echoSuppressed = !strippedText && hasDelegationPayload(sourceText)
  const normalizedText = echoSuppressed
    ? t('agentStream.delegationEchoSuppressed', {
      defaultValue: 'Delegation finished. Open Agents for the details.',
    })
    : strippedText
  const renderText = useMemo(
    () => normalizeGeneratedArtifactMarkdownImages(normalizedText, generatedArtifacts),
    [generatedArtifacts, normalizedText],
  )
  const orderedArtifacts = useMemo(
    () => orderArtifactsByMention(renderText, generatedArtifacts),
    [generatedArtifacts, renderText],
  )
  const inlineAttachmentIds = useMemo(
    () => collectInlineImageAttachmentIds(renderText, generatedArtifacts),
    [generatedArtifacts, renderText],
  )
  const markdownOptions = useMemo(
    () => ({ generatedArtifacts, messageId, threadId, footnoteLabelId: finalAnswerFootnotePrefix(messageId) + 'footnote-label' }),
    [generatedArtifacts, messageId, threadId],
  )
  const components = useMemo(() => createFinalAnswerMarkdownComponents(), [])
  const remarkRehypeOptions = useMemo(
    () => ({ clobberPrefix: finalAnswerFootnotePrefix(messageId) }),
    [messageId],
  )
  const projectionRef = useRef(null)
  const projection = useMemo(() => projectStreamingFinalDocument({
    previous: projectionRef.current,
    messageId,
    text: renderText,
    settled: !isStreaming,
  }), [isStreaming, messageId, renderText])
  projectionRef.current = projection
  // A turn can answer with a provider-generated image and no text.
  if (!renderText && orderedArtifacts.length === 0) return null
  const renderedBlocks = projection.requiresDocumentContext
    ? [projection.document]
    : projection.blocks
  const originalSource = sourceText === renderText
  const visible = !projection.requiresDocumentContext && projection.tail.renderText
    ? [...renderedBlocks, projection.tail]
    : renderedBlocks

  return (
    <TurnImageGalleryProvider artifacts={orderedArtifacts} inlineAttachmentIds={inlineAttachmentIds} messageId={messageId}>
      <FinalAnswerMarkdownOptionsContext.Provider value={markdownOptions}>
        <div
          className="final-answer-document min-w-0"
        data-final-answer-document="true"
        data-final-answer-message-id={String(messageId || '').trim() || undefined}
        data-final-answer-streaming={isStreaming ? 'true' : 'false'}
        data-final-answer-completed-blocks={renderedBlocks.length}
        data-final-answer-document-context={projection.requiresDocumentContext ? 'true' : undefined}
        data-final-answer-delegation-echo-suppressed={echoSuppressed ? 'true' : undefined}
      >
        {visible.map(block => {
          // A live tail keeps its React parent and slot when it becomes a completed block.
          // Content hashes still identify parse results independently of view identity.
          const live = isStreaming && (projection.requiresDocumentContext || block === projection.tail)
          const slot = projection.requiresDocumentContext ? 'document' : block.start
          return (
            <ChartStreamingContext.Provider key={messageId + ':' + slot} value={live ? block.text : ''}>
              <FinalAnswerMarkdownBlock
                block={block}
                originalSource={originalSource}
                components={components}
                remarkRehypeOptions={remarkRehypeOptions}
                messageId={messageId}
                cacheParse={!live}
              />
            </ChartStreamingContext.Provider>
          )
        })}
        {isStreaming ? null : (
          <TurnFileStrip
            artifacts={orderedArtifacts}
            inlineAttachmentIds={inlineAttachmentIds}
            messageId={messageId}
            threadId={threadId}
          />
        )}
        </div>
      </FinalAnswerMarkdownOptionsContext.Provider>
    </TurnImageGalleryProvider>
  )
}
