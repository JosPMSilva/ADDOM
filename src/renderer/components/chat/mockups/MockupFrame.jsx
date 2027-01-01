import React from 'react'
import { MOCKUP_SCHEME, buildMockupDocument, mockupThemeCss } from '../../../../common/chat/mockup-spec.mjs'
import { subscribeAppearanceChanges } from '../../../theme/appearance-runtime.mjs'
import { readMockupTheme } from './mockup-theme.mjs'
import { withProjectFiles } from './mockup-project-files.mjs'

const CHECK_MS = 4000
// A busy mockup may miss one check; one stuck in a loop misses them all.
const MISSED_CHECKS = 3

/**
 * One live mockup, in a frame that can reach nothing: no network, files or app. The project images it
 * names are put into its text first. Its host is its own,
 * so it runs apart from the app and from other mockups; `onStuck` reports one that stopped answering.
 * A page wider than the chat is laid out at its `pageWidth` and drawn smaller by `scale`.
 */
export default function MockupFrame({ html, projectFolder = '', threadId = '', title, height, pageWidth = 0, scale = 1, clipped, onHeight, onWidth, onStuck }) {
  const frameRef = React.useRef(null)
  const [host] = React.useState(() => `m${crypto.randomUUID().replaceAll('-', '')}`)

  React.useEffect(() => {
    let missed = 0
    let started = false
    let running = false
    let closed = false
    const post = (message) => frameRef.current?.contentWindow?.postMessage(message, '*')
    const onMessage = (event) => {
      if (!event.source || event.source !== frameRef.current?.contentWindow) return
      const kind = event.data?.mockup
      if (kind === 'ready' && !started) {
        started = true
        void withProjectFiles(html, projectFolder, threadId).then((whole) => {
          if (closed) return
          running = true
          post(buildMockupDocument(whole, { theme: readMockupTheme(), framed: true }))
        })
      } else if (kind === 'pong') {
        missed = 0
      } else if (kind === 'size' && Number.isFinite(event.data.height)) {
        onHeight(Math.max(0, Math.ceil(event.data.height)))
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
      closed = true
      window.removeEventListener('message', onMessage)
      clearInterval(timer)
      stopTheme()
    }
  }, [html, projectFolder, threadId, onHeight, onWidth, onStuck])

  return (
    <iframe
      ref={frameRef}
      className="mockup-frame"
      aria-label={title}
      tabIndex={clipped ? -1 : undefined}
      sandbox="allow-scripts"
      referrerPolicy="no-referrer"
      src={`${MOCKUP_SCHEME}://${host}/`}
      style={scale < 1 ? { width: pageWidth, height, transform: `scale(${scale})`, transformOrigin: '0 0' } : { height }}
    />
  )
}
