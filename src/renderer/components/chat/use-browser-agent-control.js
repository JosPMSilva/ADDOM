import { useEffect } from 'react'
import { stopActiveChatTurn } from './stop-active-chat-turn.js'

function themeColor(name) {
  return window.getComputedStyle(document.documentElement).getPropertyValue(name).trim()
}

/**
 * Covers the page from the agent's first input until its turn ends, so the user and the agent
 * never act on it at once. The page host draws the cover above the page; its Stop ends the turn.
 * `beside` puts the message in the empty room next to a narrow page instead of over its top.
 */
export default function useBrowserAgentControl({ threadId, touched, running, message, stop, zoom, beside = false }) {
  useEffect(() => {
    const api = window.addom?.browserPreview
    if (!api?.setControl || !threadId || !touched) return undefined
    if (!running) {
      api.setControl(threadId, null)
      return undefined
    }
    const send = () => api.setControl(threadId, { message, stop, zoom, beside, colors: {
      surface: themeColor('--color-surface-panel'), text: themeColor('--color-text-primary'),
      border: themeColor('--color-border-strong'), hover: themeColor('--color-surface-selected'),
    } })
    send()
    // A theme sets its colors on the root element.
    const observer = new MutationObserver(send)
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['style', 'class'] })
    return () => observer.disconnect()
  }, [beside, message, running, stop, threadId, touched, zoom])

  useEffect(() => window.addom?.browserPreview?.onStopTurn?.((payload) => {
    if (payload?.threadId === threadId) stopActiveChatTurn(threadId)
  }), [threadId])
}
