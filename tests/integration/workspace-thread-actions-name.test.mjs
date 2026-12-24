import test from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

test.after(closeViteSsrLoader)
test('thread menu trigger names all actions while retaining the thread identity', async () => {
  const { default: ThreadRow } = await ssrLoadRendererModule('/components/workspace/WorkspaceThreadRow.jsx')
  const html = renderToStaticMarkup(
    React.createElement(ThreadRow, {
      thread: { id: 'thread', title: 'Inspect source' },
    }),
  )
  assert.match(html, /aria-label="Thread actions: Inspect source"/)
  assert.doesNotMatch(html, /aria-label="Rename thread:/)
})
