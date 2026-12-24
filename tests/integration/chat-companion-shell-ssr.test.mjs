import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

let ChatCompanionShell = null
let AgentNavigatorPanel = null

before(async () => {
  const mod = await ssrLoadRendererModule('/components/chat/ChatCompanionShell.jsx')
  ChatCompanionShell = mod?.default || null
  const agentMod = await ssrLoadRendererModule('/components/agents/AgentNavigatorPanel.jsx')
  AgentNavigatorPanel = agentMod?.default || null
})

after(async () => {
  await closeViteSsrLoader()
})

test('shared companion chrome renders contextual settings, closable tabs, and window-aligned actions', () => {
  assert.equal(typeof ChatCompanionShell, 'function')
  const html = renderToStaticMarkup(React.createElement(ChatCompanionShell, {
    activeCompanion: 'agents',
    visible: true,
    views: [
      { key: 'agents', type: 'agents', label: 'Agents' },
      { key: 'document:plan', type: 'document', label: 'Plan.md' },
    ],
    onMoveView: () => {},
    headerAction: (view) => (view.type === 'agents'
      ? { key: 'agent-settings', icon: 'gear', label: 'Agent settings', onSelect: () => {} }
      : null),
    renderView: (view) => React.createElement('div', null, `${view.label} content`),
  }))

  assert.match(html, /data-companion-header-action="agent-settings"/)
  assert.match(html, /data-ui="chat-companion-header-actions"/)
  assert.match(html, /data-companion-tab="agents"/)
  assert.match(html, /data-companion-tab="document:plan"/)
  assert.match(html, /data-companion-tab-close="agents"/)
  assert.match(html, /data-companion-tab-close="document:plan"/)
  assert.ok(html.indexOf('Agent settings') < html.indexOf('title="Expand panel"'))
  // The header close button names the open panel, after the expand button.
  assert.ok(html.indexOf('title="Expand panel"') < html.lastIndexOf('title="Close Agents"'))
  assert.doesNotMatch(html, /Close companion view|Focus companion/)
})

test('two areas stack with their own tabs, actions, and a divider between them', () => {
  const html = renderToStaticMarkup(React.createElement(ChatCompanionShell, {
    activeCompanion: 'document:plan',
    visible: true,
    views: [
      { key: 'git', type: 'git', label: 'Git', area: 'top' },
      { key: 'agents', type: 'agents', label: 'Agents', area: 'top' },
      { key: 'document:plan', type: 'document', label: 'Plan.md', area: 'bottom' },
    ],
    areaKeys: { top: 'agents', bottom: 'document:plan' },
    onMoveView: () => {},
    headerAction: (view) => (view.type === 'agents'
      ? { key: 'agent-settings', icon: 'gear', label: 'Agent settings', onSelect: () => {} }
      : null),
    renderView: (view) => React.createElement('p', null, `${view.label} content`),
  }))

  assert.match(html, /data-companion-areas="2"/)
  assert.match(html, /data-companion-area-header="top"[^>]*style="grid-row:1/)
  assert.match(html, /data-companion-area-header="bottom"[^>]*style="grid-row:4/)
  assert.match(html, /data-companion-area-divider="true" role="separator" aria-orientation="horizontal"/)
  // The grab zone lies below the line only: a native browser page in the upper area is drawn
  // above all app content, so a zone over it would cut a strip off the page.
  assert.match(html, /data-companion-area-divider="true"[^>]*>(?:<!--[^>]*-->)?<span aria-hidden="true" class="absolute inset-x-0 top-0 -bottom-\[5px\] cursor-row-resize/)
  assert.match(html, /aria-label="Open panels, bottom"/)
  // The bottom area shows its one tab so it can be dragged back up.
  assert.match(html, /data-companion-tab="document:plan"/)
  // Agents' settings sit in the top header only, beside that area's own close button.
  assert.equal(html.match(/data-companion-header-action="agent-settings"/g)?.length, 1)
  assert.match(html, /title="Close Agents"/)
  assert.match(html, /title="Close Plan\.md"/)
  assert.match(html, /data-companion-view-key="agents" data-companion-area="top" style="grid-row:2;grid-column:1" class="h-full/)
  assert.match(html, /data-companion-view-key="git" data-companion-area="top" style="grid-row:2;grid-column:1" class="hidden"/)
  assert.match(html, /data-companion-view-key="document:plan" data-companion-area="bottom" style="grid-row:5;grid-column:1" class="h-full/)
  assert.match(html, /Plan\.md content/)
})

test('expanding an area shows that area alone', () => {
  const html = renderToStaticMarkup(React.createElement(ChatCompanionShell, {
    activeCompanion: 'document:plan',
    visible: true,
    mode: 'focused',
    views: [
      { key: 'git', type: 'git', label: 'Git', area: 'top' },
      { key: 'document:plan', type: 'document', label: 'Plan.md', area: 'bottom' },
    ],
    areaKeys: { top: 'git', bottom: 'document:plan' },
    renderView: (view) => React.createElement('p', null, view.label),
  }))
  assert.match(html, /data-companion-areas="1"/)
  assert.doesNotMatch(html, /data-companion-area-header="top"/)
  assert.match(html, /data-companion-area-header="bottom"[^>]*style="grid-row:1/)
  assert.doesNotMatch(html, /data-companion-area-divider/)
  assert.match(html, /aria-pressed="true" aria-label="Restore split view"/)
  assert.match(html, /data-companion-view-key="git"[^>]*class="hidden"/)
})

test('companion chrome copy names panels plainly in every locale', async () => {
  const fs = await import('node:fs')
  const path = await import('node:path')
  const dir = path.resolve('src/renderer/i18n/locales')
  for (const locale of fs.readdirSync(dir)) {
    const file = path.join(dir, locale, 'core.json')
    if (!fs.existsSync(file)) continue
    const dock = JSON.parse(fs.readFileSync(file, 'utf8')).companionDock
    assert.equal(dock.close, undefined, `${locale} keeps the unused close key`)
    for (const key of ['resize', 'views', 'focus', 'viewsBottom', 'resizeAreas', 'moveToTop', 'moveToBottom', 'tabActions']) {
      assert.ok(dock[key], `${locale} ${key}`)
      assert.doesNotMatch(dock[key], /compan|compl[eé]ment|Begleit|pendamping|begeleid/i, `${locale} ${key}: ${dock[key]}`)
    }
  }
})

test('embedded agent navigator contributes content without a second header row', () => {
  assert.equal(typeof AgentNavigatorPanel, 'function')
  const embeddedHtml = renderToStaticMarkup(React.createElement(AgentNavigatorPanel, {
    embeddedInCompanion: true,
  }))
  const standaloneHtml = renderToStaticMarkup(React.createElement(AgentNavigatorPanel, {
    embeddedInCompanion: false,
  }))

  assert.match(embeddedHtml, /data-ui="agent-navigator-panel"/)
  assert.doesNotMatch(embeddedHtml, /data-ui="agent-navigator-header"/)
  assert.match(standaloneHtml, /data-ui="agent-navigator-header"/)
})

test('without room for the chat beside it, the panel offers Back to chat and no expand toggle', async () => {
  const mod = await ssrLoadRendererModule('/components/chat/ChatCompanionAreaHeader.jsx')
  const render = (props) => renderToStaticMarkup(React.createElement(mod.default, {
    currentView: { key: 'preview', type: 'preview', label: 'Preview' },
    views: [{ key: 'preview', type: 'preview', label: 'Preview' }],
    ...props,
  }))
  const roomy = render({})
  assert.match(roomy, /title="Expand panel"/)
  assert.doesNotMatch(roomy, /data-ui="chat-companion-back-to-chat"/)
  // Expanded and taken-over look the same here, so a toggle between them would do nothing.
  const narrow = render({ canToggleMode: false, showBackToChat: true })
  assert.doesNotMatch(narrow, /title="Expand panel"|title="Restore split view"/)
  assert.match(narrow, /data-ui="chat-companion-back-to-chat"/)
  assert.match(narrow, /title="Close Preview"/)
})

test('a lone view is a tab too: the same header, with the view as its tab panel', () => {
  const html = renderToStaticMarkup(React.createElement(ChatCompanionShell, {
    activeCompanion: 'terminal:t1',
    visible: true,
    views: [{ key: 'terminal:t1', type: 'terminal', label: 'Terminal', area: 'top' }],
    renderView: (view) => React.createElement('div', null, view.label),
  }))
  assert.match(html, /data-companion-area-header="top"/)
  assert.match(html, /role="tab"[^>]*aria-selected="true"[^>]*>Terminal<\/button>/)
  assert.match(html, /role="tabpanel"[^>]*data-companion-view-key="terminal:t1"/)
})

test('a plan tab reads "Plan" and keeps its title on hover; other documents keep their names', () => {
  const html = renderToStaticMarkup(React.createElement(ChatCompanionShell, {
    activeCompanion: 'document:managed-plan:t1:p1',
    visible: true,
    views: [
      { key: 'document:managed-plan:t1:p1', type: 'document', sourceKind: 'managed_plan', label: 'Bosun implementation plan: M0 bootstrap' },
      { key: 'document:notes', type: 'document', label: 'notes.md' },
    ],
    onMoveView: () => {},
    renderView: () => null,
  }))
  assert.match(html, /role="tab"[^>]*title="Bosun implementation plan: M0 bootstrap"[^>]*>Plan<\/button>/)
  assert.match(html, /role="tab"[^>]*title="notes\.md"[^>]*>notes\.md<\/button>/)
})

test('a tab is its centered name; on hover or keyboard focus it grows to show a round close button', () => {
  const html = renderToStaticMarkup(React.createElement(ChatCompanionShell, {
    activeCompanion: 'agents',
    visible: true,
    views: [
      { key: 'agents', type: 'agents', label: 'Agents' },
      { key: 'notes', type: 'notes', label: 'Notes' },
    ],
    onMoveView: () => {},
    renderView: () => null,
  }))
  assert.doesNotMatch(html, /cursor-grab/)
  // Equal padding on both sides of the name, with the arrow cursor.
  assert.match(html, /role="tab"[^>]*class="[^"]*cursor-default truncate px-2 py-1\b/)
  // The selected tab behaves like the others: the button takes no room until hover or focus.
  for (const key of ['agents', 'notes']) {
    assert.match(html, new RegExp(`data-companion-tab-close="${key}"[^>]*class="hidden -ml-1 mr-1\\.5 size-3\\.5 shrink-0 items-center justify-center rounded-full[^"]*group-hover:flex peer-focus-visible:flex`))
  }
  assert.doesNotMatch(html, /\babsolute right-0\b|data-companion-tab-selected/)
})

test('the fit leaves room for one tab to grow by its close button', async () => {
  const { HOVER_CLOSE_WIDTH } = await import('../../src/renderer/components/chat/companion-tab-overflow.mjs')
  assert.equal(HOVER_CLOSE_WIDTH, 16)
  const header = fs.readFileSync(path.resolve('src/renderer/components/chat/ChatCompanionAreaHeader.jsx'), 'utf8')
  assert.match(header, /available: row\.clientWidth - HOVER_CLOSE_WIDTH/)
})
