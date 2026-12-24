import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

after(closeViteSsrLoader)

test('completed compaction is a quiet inline row with technical detail in its tooltip', async () => {
  const { default: StreamActivityRow } = await ssrLoadRendererModule('/components/chat/live-execution-stream-activity.jsx')
  const html = renderToStaticMarkup(React.createElement(StreamActivityRow, {
    row: { id: 'compacted', type: 'compaction_milestone', label: 'Context compacted',
      detail: 'Codex account thread compaction', milestoneTone: 'provider' },
  }))
  assert.match(html, /timeline-compaction-milestone/)
  assert.match(html, /title="Codex account thread compaction"/)
  assert.match(html, />Context compacted<\/span>/)
  assert.doesNotMatch(html, /uppercase|tracking-|rounded-md border|h-px|<p(?:\s|>)/)
  assert.match(html, /aria-hidden="true"/)
})
