import React from 'react'
import ReactMarkdown from 'react-markdown'
import { sanitizePreviewHref } from '../editor/editor-markdown-preview-utils.mjs'
import { useHighlightRehypePlugin } from './markdown-highlight-plugin.mjs'
import { resolveMarkdownRuntimeRemarkPlugins, withMathRehypePlugin } from './markdown-runtime-plugins.mjs'
import { prepareMarkdownMath } from '../../../common/chat/markdown-math.mjs'
import { loadMathRehypePlugin, loadedMathRehypePlugin } from './markdown-math-loader.mjs'
import '../../styles/highlight-theme.css'

function MarkdownRuntimeClient({
  text,
  components,
  remarkPlugins,
  rehypePlugins,
  remarkRehypeOptions,
  cacheKey,
  softLineBreaks = false,
}) {
  const cachedRemarkPlugins = React.useMemo(
    () => resolveMarkdownRuntimeRemarkPlugins({ remarkPlugins, cacheKey, softLineBreaks }),
    [cacheKey, remarkPlugins, softLineBreaks],
  )
  const math = React.useMemo(() => prepareMarkdownMath(text), [text])
  const highlightPlugin = useHighlightRehypePlugin(math.text)
  // Suspends once, on the first message with math, while KaTeX loads.
  const mathPlugin = math.hasMath ? (loadedMathRehypePlugin() || React.use(loadMathRehypePlugin())) : null
  const resolvedRehypePlugins = React.useMemo(
    () => withMathRehypePlugin(Array.isArray(rehypePlugins) ? rehypePlugins : [highlightPlugin], mathPlugin),
    [highlightPlugin, mathPlugin, rehypePlugins],
  )
  return (
    <ReactMarkdown
      remarkPlugins={cachedRemarkPlugins}
      rehypePlugins={resolvedRehypePlugins}
      remarkRehypeOptions={remarkRehypeOptions}
      components={components}
      urlTransform={sanitizePreviewHref}
    >
      {math.text}
    </ReactMarkdown>
  )
}

const MemoMarkdownRuntimeClient = React.memo(
  MarkdownRuntimeClient,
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

export default MemoMarkdownRuntimeClient
