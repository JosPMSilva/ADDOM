import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

let EditorTabBar = null

before(async () => {
  const mod = await ssrLoadRendererModule('/components/editor/EditorTabBar.jsx')
  EditorTabBar = mod?.default || null
})

after(async () => {
  await closeViteSsrLoader()
})

function renderTabBar(overrides = {}) {
  return renderToStaticMarkup(React.createElement(EditorTabBar, {
    tabs: [{
      id: 'fixture-tab',
      label: 'editor_fixture_markdown.md',
      dirty: false,
      externalChanged: false,
    }],
    activeTab: 'fixture-tab',
    problemsByTab: {},
    onActivate: () => {},
    onClose: () => {},
    onSave: () => {},
    onFormatActive: () => {},
    onFixActive: () => {},
    onTogglePreview: () => {},
    onAiSelectionAction: () => {},
    onToggleFormatOnSave: () => {},
    ...overrides,
  }))
}

test('EditorTabBar enables Format and keeps Fix disabled for format-only toolbar state', () => {
  assert.equal(typeof EditorTabBar, 'function')

  const html = renderTabBar({
    canFormatActive: true,
    canFixActive: false,
    canPreviewActive: true,
  })

  assert.match(html, /<button[^>]*disabled=""[^>]*title="Apply the automatic fixes available for this file"/)
  assert.doesNotMatch(html, /title="Format this file \(Shift\+Alt\+F\)"[^>]*disabled=""/)
  assert.match(html, /role="tablist"/)
  assert.match(html, /<button[^>]*role="tab"[^>]*aria-selected="true"/)
  // Icon buttons: the label is the accessible name, the tooltip explains the action.
  assert.match(html, /<button[^>]*aria-label="Fix"[^>]*disabled=""/)
  assert.match(html, /<button[^>]*aria-label="Format"/)
  assert.match(html, /aria-label="Format options" aria-haspopup="menu"/)
  assert.doesNotMatch(html, />Format on save</, 'Format on save lives in the Format menu')
})

test('EditorTabBar keeps Format and Fix enabled when semantic languages expose both actions', () => {
  const html = renderTabBar({
    canFormatActive: true,
    canFixActive: true,
  })

  assert.doesNotMatch(html, /title="Apply the automatic fixes available for this file"[^>]*disabled=""/)
  assert.doesNotMatch(html, /title="Format this file \(Shift\+Alt\+F\)"[^>]*disabled=""/)
  assert.doesNotMatch(html, /Toggle markdown preview/)
})

test('EditorTabBar puts AI menu attributes on the trigger rather than its style expression', () => {
  const html = renderTabBar({ canAiSelectionActive: true })
  assert.match(html, /<button[^>]*aria-label="AI actions for selected code"[^>]*aria-haspopup="menu"/)
  assert.doesNotMatch(html, /ref=\{|role="menuitem"[^>]*<\/div>/)
})

test('EditorTabBar surfaces provider-aware disabled titles for setup gaps', () => {
  const html = renderTabBar({
    canFormatActive: false,
    canFixActive: false,
    formatActionTitle: 'Format unavailable: uses clang-format. clang-format was not found on PATH.',
    fixActionTitle: 'Fix unavailable: uses ESLint. Code actions require a project-configured ESLint provider.',
  })

  assert.match(html, /title="Fix unavailable: uses ESLint\. Code actions require a project-configured ESLint provider\."/)
  assert.match(html, /title="Format unavailable: uses clang-format\. clang-format was not found on PATH\."/)
})

test('EditorTabBar identifies read-only documents without weakening the tab label', () => {
  const html = renderTabBar({
    tabs: [{
      id: 'fixture-tab',
      label: 'Plan.md',
      readOnly: true,
      dirty: false,
      externalChanged: false,
    }],
  })

  assert.match(html, /data-ui="editor-read-only-indicator"/)
  assert.match(html, /title="Read-only"/)
  assert.match(html, /aria-label="Close Plan\.md"/)
})

test('EditorTabBar hides the tool rail where there is no code to act on, and pins it right otherwise', () => {
  assert.doesNotMatch(renderTabBar({ showEditorActions: false }), /aria-label="Format"/)
  assert.match(renderTabBar({ showEditorActions: false }), /role="tablist"/)
  const html = renderTabBar()
  assert.ok(html.includes('justify-end') && html.indexOf('justify-end') < html.indexOf('aria-label="Format"'))
})

test('EditorTabBar never shows two separators in a row when Preview is hidden', () => {
  for (const canPreviewActive of [false, true]) {
    const html = renderTabBar({ canFormatActive: true, canFixActive: true, canPreviewActive })
    assert.doesNotMatch(html, /\|<\/span><span[^>]*>\|<\/span>/, `canPreviewActive=${canPreviewActive}`)
    assert.equal(html.includes('aria-label="Preview"'), canPreviewActive)
  }
})

test('EditorTabBar marks Format on save on the Format menu button, and the open tab keeps its close button', () => {
  const off = renderTabBar({ formatOnSaveEnabled: false })
  const on = renderTabBar({ formatOnSaveEnabled: true })
  assert.doesNotMatch(off, /data-ui="editor-format-on-save-dot"/)
  assert.match(on, /data-ui="editor-format-on-save-dot"/)
  assert.match(on, /aria-label="Close editor_fixture_markdown\.md"[^>]*class="[^"]*opacity-100/)
  assert.doesNotMatch(on, /border-t-2 border-t-accent/)
})
