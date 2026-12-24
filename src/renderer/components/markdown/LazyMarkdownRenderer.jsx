import React, { Suspense } from 'react'
import { loadClientMarkdownRuntime, ServerMarkdownContent } from './markdown-runtime-loader.mjs'

// Asked for at startup, beside the history, so the first replies do not show their raw Markdown.
if (!import.meta.env.SSR) loadClientMarkdownRuntime().catch(() => {})

const LazyClientMarkdownContent = React.lazy(async () => {
  const mod = await loadClientMarkdownRuntime()
  return { default: mod.default }
})

function MarkdownFallback({ text = '' }) {
  const normalizedText = String(text ?? '')
  if (!normalizedText) return null
  return <span className="whitespace-pre-wrap break-words">{normalizedText}</span>
}

function ProseMarkdown({
  text,
  components,
  remarkPlugins,
  rehypePlugins,
  remarkRehypeOptions,
  cacheKey,
  softLineBreaks = false,
  fallback = null,
}) {
  const normalizedText = String(text ?? '')
  if (!normalizedText) return null

  if (import.meta.env.SSR && ServerMarkdownContent) {
    return (
      <ServerMarkdownContent
        text={normalizedText}
        components={components}
        remarkPlugins={remarkPlugins}
        rehypePlugins={rehypePlugins}
        remarkRehypeOptions={remarkRehypeOptions}
        cacheKey={cacheKey}
        softLineBreaks={softLineBreaks}
      />
    )
  }

  return (
    <Suspense fallback={fallback ?? <MarkdownFallback text={normalizedText} />}>
      <LazyClientMarkdownContent
        text={normalizedText}
        components={components}
        remarkPlugins={remarkPlugins}
        rehypePlugins={rehypePlugins}
        remarkRehypeOptions={remarkRehypeOptions}
        cacheKey={cacheKey}
        softLineBreaks={softLineBreaks}
      />
    </Suspense>
  )
}

const MemoProseMarkdown = React.memo(
  ProseMarkdown,
  (prev, next) => (
    prev.text === next.text
    && prev.components === next.components
    && prev.remarkPlugins === next.remarkPlugins
    && prev.rehypePlugins === next.rehypePlugins
    && prev.remarkRehypeOptions === next.remarkRehypeOptions
    && prev.cacheKey === next.cacheKey
    && prev.softLineBreaks === next.softLineBreaks
  ),
)

export { MemoProseMarkdown }
