import React from 'react'
import ReactMarkdown from 'react-markdown'
import { sanitizePreviewHref } from '../editor/editor-markdown-preview-utils.mjs'
import { loadExtraHighlightLanguages } from '../../syntax/highlight-languages.mjs'
import { getHighlightRehypePlugin } from './markdown-highlight-plugin.mjs'
import { resolveMarkdownRuntimeRemarkPlugins, withMathRehypePlugin } from './markdown-runtime-plugins.mjs'
import { prepareMarkdownMath } from '../../../common/chat/markdown-math.mjs'
import { MATH_REHYPE_PLUGIN } from './markdown-math-runtime.mjs'

// Server rendering has no second pass, so every grammar is loaded before it renders.
await loadExtraHighlightLanguages()
const DEFAULT_REHYPE_PLUGINS = Object.freeze([getHighlightRehypePlugin()])

function MarkdownRuntimeServer({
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
  const math = prepareMarkdownMath(text)
  const base = Array.isArray(rehypePlugins) ? rehypePlugins : DEFAULT_REHYPE_PLUGINS
  return (
    <ReactMarkdown
      remarkPlugins={cachedRemarkPlugins}
      rehypePlugins={withMathRehypePlugin(base, math.hasMath ? MATH_REHYPE_PLUGIN : null)}
      remarkRehypeOptions={remarkRehypeOptions}
      components={components}
      urlTransform={sanitizePreviewHref}
    >
      {math.text}
    </ReactMarkdown>
  )
}

const MemoMarkdownRuntimeServer = React.memo(
  MarkdownRuntimeServer,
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

export default MemoMarkdownRuntimeServer
