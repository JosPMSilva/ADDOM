import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import { REMARK_MATH_OPTIONS } from '../../../common/chat/markdown-parse-cache.mjs'
import { getHighlightRehypePlugin } from './markdown-highlight-plugin.mjs'
import remarkGithubAlerts from './remark-github-alerts.mjs'

export function getSharedMarkdownRemarkPlugins() {
  return [remarkGfm, [remarkMath, REMARK_MATH_OPTIONS], remarkGithubAlerts]
}

export function getSharedMarkdownRehypePlugins() {
  return [getHighlightRehypePlugin()]
}
