import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { ssrLoadRendererModule, closeViteSsrLoader } from '../helpers/vite-ssr-loader.mjs'
let TabBar, UnsavedDialog
before(async () => {
  TabBar = (await ssrLoadRendererModule('/components/editor/EditorTabBar.jsx')).default
  UnsavedDialog = (await ssrLoadRendererModule('/components/editor/EditorUnsavedChangesDialog.jsx')).default
})
after(closeViteSsrLoader)
test('modified and deleted tabs expose their state in their accessible name', () => {
  const html = renderToStaticMarkup(
    React.createElement(TabBar, {
      tabs: [{ id: 't', label: 'math.js', filePath: 'src/math.js', dirty: true, deletedOnDisk: true }],
      activeTab: 't',
      canAiSelectionActive: true,
    }),
  )
  assert.match(html, /aria-label="math.js, Modified, Deleted on disk"/)
  assert.match(html, /aria-label="AI actions for selected code" aria-haspopup="menu"/)
  assert.match(html, /relative z-\[100\]/)
  assert.match(html, />Deleted on disk<\/span>/)
})
test('the single unsaved dialog offers three named choices for the exact path', () => {
  const t = (_key, opts) => (opts?.defaultValue || '').replace('{{fileLabel}}', opts.fileLabel || '')
  const html = renderToStaticMarkup(
    React.createElement(UnsavedDialog, { fileLabel: 'src/math.js', t, onChoose: () => {} }),
  )
  assert.match(html, /role="dialog" aria-modal="true"/)
  assert.match(html, /Save changes to src\/math.js before closing\?/)
  assert.match(html, />Cancel<\/button>/)
  assert.match(html, />Don&#x27;t save<\/button>/)
  assert.match(html, />Save<\/button>/)
  assert.doesNotMatch(html, /More Options|Save &amp; Close/)
})
