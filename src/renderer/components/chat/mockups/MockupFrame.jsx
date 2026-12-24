import React from 'react'
import { MOCKUP_SCHEME, buildMockupDocument, mockupThemeCss } from '../../../../common/chat/mockup-spec.mjs'
import { subscribeAppearanceChanges } from '../../../theme/appearance-runtime.mjs'
import { readMockupTheme } from './mockup-theme.mjs'

const MIN_HEIGHT = 48
const MAX_HEIGHT = 900
const CHECK_MS = 4000
// A busy mockup may miss one check; one stuck in a loop misses them all.
const MISSED_CHECKS = 3

/**
 * One live mockup, in a frame that can reach nothing: no network, files or app. Its host is its own,
 * so it runs apart from the app and from other mockups; `onStuck` reports one that stopped answering.
 */
export default function MockupFrame({ html, title, height, onHeight, onWidth, onStuck }) {
  const frameRef = React.useRef(null)
  const [host] = React.useState(() => `m${crypto.randomUUID().replaceAll('-', '')}`)

  React.useEffect(() => {
    let missed = 0
    let running = false
    const post = (message) => frameRef.current?.contentWindow?.postMessage(message, '*')
    const onMessage = (event) => {
      if (!event.source || event.source !== frameRef.current?.contentWindow) return
      const kind = event.data?.mockup
      if (kind === 'ready' && !running) {
        running = true
        post(buildMockupDocument(html, { theme: readMockupTheme(), framed: true }))
      } else if (kind === 'pong') {
        missed = 0
      } else if (kind === 'size' && Number.isFinite(event.data.height)) {
        onHeight(Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, Math.ceil(event.data.height))))
      } else if (kind === 'width' && Number.isFinite(event.data.width)) {
        onWidth(Math.max(0, Math.ceil(event.data.width)))
      }
    }
    window.addEventListener('message', onMessage)
    const timer = setInterval(() => {
      if (!running) return
      missed += 1
      if (missed > MISSED_CHECKS) onStuck()
      else post({ mockup: 'ping' })
    }, CHECK_MS)
    const stopTheme = subscribeAppearanceChanges(() => post({ mockup: 'theme', css: mockupThemeCss(readMockupTheme()) }))
    return () => {
      window.removeEventListener('message', onMessage)
      clearInterval(timer)
      stopTheme()
    }
  }, [html, onHeight, onWidth, onStuck])

  return (
    <iframe
      ref={frameRef}
      className="mockup-frame"
      aria-label={title}
      sandbox="allow-scripts"
      referrerPolicy="no-referrer"
      src={`${MOCKUP_SCHEME}://${host}/`}
      style={{ height }}
    />
  )
}
