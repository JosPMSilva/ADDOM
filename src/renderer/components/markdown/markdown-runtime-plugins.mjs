import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import { REMARK_MATH_OPTIONS, createCachedMarkdownRemarkPlugin } from '../../../common/chat/markdown-parse-cache.mjs'
import remarkGithubAlerts from './remark-github-alerts.mjs'
import remarkSoftBreaks from './remark-soft-breaks.mjs'

const MATH_REMARK_PLUGIN = Object.freeze([remarkMath, REMARK_MATH_OPTIONS])
const DEFAULT_REMARK_PLUGINS = Object.freeze([remarkGfm, MATH_REMARK_PLUGIN, remarkGithubAlerts])

// KaTeX runs before highlighting, so a formula is typeset and never treated as code.
export function withMathRehypePlugin(rehypePlugins = [], mathPlugin = null) {
  return mathPlugin ? [mathPlugin, ...rehypePlugins] : rehypePlugins
}

// Explicit plugins win over the cached parser; chat surfaces opt in to soft line breaks.
export function resolveMarkdownRuntimeRemarkPlugins({ remarkPlugins, cacheKey, softLineBreaks = false } = {}) {
  const basePlugins = Array.isArray(remarkPlugins)
    ? remarkPlugins
    : (cacheKey ? [remarkGfm, MATH_REMARK_PLUGIN, remarkGithubAlerts, createCachedMarkdownRemarkPlugin(cacheKey)] : DEFAULT_REMARK_PLUGINS)
  return softLineBreaks ? [...basePlugins, remarkSoftBreaks] : basePlugins
}
