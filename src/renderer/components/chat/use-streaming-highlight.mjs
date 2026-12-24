import { useEffect, useMemo, useRef, useState } from 'react'

// A fence that is still streaming grows a few characters at a time, and highlighting it again on
// every chunk costs more than the chunk. While the text only grows, the last highlighted text is
// reused with the new tail shown plain, and the whole fence is highlighted again at most once per
// interval (and once more when it stops growing).
export const STREAMING_HIGHLIGHT_INTERVAL_MS = 250

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#x27;' }
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, (character) => ESCAPES[character])

export function nextStreamingHighlight(last, { content, label, highlight, now, intervalMs = STREAMING_HIGHLIGHT_INTERVAL_MS }) {
  // A new highlight function (a grammar arrived) highlights the text again.
  const same = Boolean(last) && last.label === label && last.highlight === highlight
  const grows = same && content !== last.content && content.startsWith(last.content)
  if (grows && now - last.at < intervalMs) {
    return { last, html: last.html + escapeHtml(content.slice(last.content.length)), pending: true }
  }
  if (same && last.content === content) return { last, html: last.html, pending: false }
  const html = highlight(content, label)
  return { last: { content, label, highlight, html, at: now }, html, pending: false }
}

export function useStreamingHighlight({ content = '', label = '', enabled = true, highlight, intervalMs = STREAMING_HIGHLIGHT_INTERVAL_MS }) {
  const lastRef = useRef(null)
  const [refresh, setRefresh] = useState(0)
  const result = useMemo(() => {
    if (!enabled) return { html: '', pending: false }
    const next = nextStreamingHighlight(lastRef.current, { content, label, highlight, now: Date.now(), intervalMs })
    lastRef.current = next.last
    return next
    // refresh re-runs the highlight once the interval has passed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [content, label, enabled, highlight, intervalMs, refresh])
  useEffect(() => {
    if (!result.pending) return undefined
    const timer = setTimeout(() => setRefresh((value) => value + 1), intervalMs)
    return () => clearTimeout(timer)
  }, [result, intervalMs])
  return result.html
}
