import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'
import { PANE_SUBHEADER, PANE_SUBHEADER_PX } from '../../src/renderer/components/ui/pane-subheader.mjs'

after(async () => {
  await closeViteSsrLoader()
})

const readSource = (relPath) => fs.readFileSync(path.join(process.cwd(), relPath), 'utf8')

test('the rows under pane headers share one height, so their lines meet across panes', async () => {
  assert.equal(PANE_SUBHEADER_PX, 44)
  assert.match(PANE_SUBHEADER, /\bh-11\b/)

  // The preview toolbar takes the height inline, because the top area adds it to the page height. A narrow
  // pane may wrap it to a second row, so the height is a minimum.
  const { default: BrowserPreviewView } = await ssrLoadRendererModule('/components/chat/BrowserPreviewView.jsx')
  const preview = renderToStaticMarkup(React.createElement(BrowserPreviewView, {
    view: { key: 'preview:t1', type: 'preview', threadId: 't1', label: 'Preview' },
  }))
  assert.match(preview, /style="min-height:44px"[^>]*data-ui="browser-preview-toolbar"/)

  // Project search and the agent conversation bar use the shared class, not their own padding.
  for (const file of ['src/renderer/components/workspace/WorkspaceProjectTree.jsx', 'src/renderer/components/agents/AgentConversationView.jsx']) {
    const source = readSource(file)
    assert.match(source, /className=\{`flex \$\{PANE_SUBHEADER\} items-center[^`]*border-b/, file)
  }
  assert.doesNotMatch(readSource('src/renderer/components/workspace/WorkspaceProjectTree.jsx'), /border-b border-surface-border\/45 px-3\.5 py-2\.5/)
})
