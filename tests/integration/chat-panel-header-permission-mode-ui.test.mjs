import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

let ChatPanelHeaderBar = null

before(async () => {
  const mod = await ssrLoadRendererModule('/components/chat/ChatPanelHeaderBar.jsx')
  ChatPanelHeaderBar = mod?.default || null
})

after(async () => {
  await closeViteSsrLoader()
})

function renderHeader(overrides = {}) {
  return renderToStaticMarkup(React.createElement(ChatPanelHeaderBar, {
    activeThreadId: 'thread_1',
    activeThreadTitle: 'Primary thread',
    timelineLength: 3,
    permissionMode: 'ask',
    permissionModeChangePending: false,
    onPermissionModeChange: () => {},
    onClearConversation: () => {},
    activeThreadIsEmpty: false,
    onCreateThread: () => {},
    ...overrides,
  }))
}

test('chat header renders permission mode alongside thread drawer controls', () => {
  assert.ok(ChatPanelHeaderBar)

  const html = renderHeader()

  assert.match(html, /Permission/)
  assert.match(html, /aria-label="Permission mode"/)
  // The trigger's name keeps the mode it shows (WCAG 2.5.3 Label in Name).
  assert.match(html, /aria-label="Permission mode: Ask"/)
  assert.match(html, />Ask</)
  assert.match(html, /aria-haspopup="listbox"/)
  assert.match(html, /aria-expanded="false"/)
  assert.match(html, /data-ui="chat-permission-mode-trigger"/)
  // The trigger fits its label instead of a fixed width that left a gap before the arrow.
  const trigger = html.match(/<button[^>]*data-ui="chat-permission-mode-trigger"[^>]*>/)?.[0] || ''
  assert.match(trigger, /whitespace-nowrap/)
  assert.doesNotMatch(trigger, /(?:min-)?w-\[|justify-between/)
  assert.doesNotMatch(html, />Autonomy</)
  assert.doesNotMatch(html, />Full access</)
  assert.match(html, /title="Project edits and safe commands run automatically\. Asks before risky actions, network access, or access outside the project\."/)
  assert.doesNotMatch(html, /data-ui="workspace-rail-open"/)
})

test('chat header exposes exactly one workspace rail recovery control only while closed', () => {
  const closed = renderHeader({
    workspaceRailEnabled: true,
    workspaceRailOpen: false,
    onOpenWorkspaceRail: () => {},
  })
  assert.match(closed, /data-ui="workspace-rail-open"/)
  assert.match(closed, /aria-label="Show projects and threads"/)
  assert.equal((closed.match(/data-ui="workspace-rail-open"/g) || []).length, 1)

  const open = renderHeader({ workspaceRailEnabled: true, workspaceRailOpen: true })
  assert.doesNotMatch(open, /data-ui="workspace-rail-open"/)
})

test('chat header keeps one centered row when the projects rail is closed', () => {
  const html = renderHeader({
    activeThreadTitle: 'A long thread title that should yield space to controls without moving them',
    workspaceRailEnabled: true,
    workspaceRailOpen: false,
    onOpenWorkspaceRail: () => {},
  })

  assert.match(html, /data-ui="chat-header"/)
  assert.match(html, /data-ui="chat-header-content"/)
  assert.match(html, /data-ui="chat-header-identity"/)
  // One panel toggle on the right; what the panel holds is opened from the panel itself.
  assert.match(html, /data-ui="chat-companion-panel-toggle"/)
  assert.doesNotMatch(html, /aria-label="More actions"/)
  assert.doesNotMatch(html, /flex-wrap/)
  assert.doesNotMatch(html, /md:inline/)
  assert.doesNotMatch(html, /text-text-muted\/40[^>]*>\/<\/span>/)
  assert.match(html, /<span class="[^"]*sr-only">Permission<\/span>/)
})

test('closed rail control announces the highest-priority hidden thread state', () => {
  const closed = renderHeader({
    workspaceRailEnabled: true,
    workspaceRailOpen: false,
    workspaceRailActivitySummary: { activity: 'needs_input', count: 2 },
    onOpenWorkspaceRail: () => {},
  })
  assert.match(closed, /aria-label="Show projects and threads\. 2 hidden threads; highest priority: Needs input\."/)
})

test('only the lower composer rail derives agent activity for the active thread', () => {
  const dock = fs.readFileSync(path.resolve('src/renderer/components/chat/ComposerTaskDock.jsx'), 'utf8')
  assert.doesNotMatch(dock, /selectAgentCompanionStatus|CHAT_COMPANION_AGENTS/)
  const source = fs.readFileSync(path.resolve('src/renderer/components/chat/ChatComposerControlRailView.jsx'), 'utf8')
  assert.match(source, /selectAgentCompanionStatus\(state, \{ projectId, threadId, seenUntil \}\)/)
  assert.match(source, /shouldShowAgentCompanionTrigger\(agentStatus, ''\)/)
})

test('ChatPanel forwards App-owned workspace rail state to the header', () => {
  const panelSource = fs.readFileSync(path.resolve('src/renderer/components/ChatPanel.jsx'), 'utf8')
  const viewSource = fs.readFileSync(path.resolve('src/renderer/components/chat/ChatPanelView.jsx'), 'utf8')

  assert.match(panelSource, /export default function ChatPanel\(\{[\s\S]*workspaceRailEnabled[\s\S]*workspaceRailOpen[\s\S]*onOpenWorkspaceRail/)
  assert.match(panelSource, /workspaceRailEnabled, workspaceRailOpen, onOpenWorkspaceRail/)
  assert.match(viewSource, /workspaceRailEnabled, workspaceRailOpen, onOpenWorkspaceRail/)
  assert.match(viewSource, /workspaceRailEnabled=\{workspaceRailEnabled\}/)
  assert.match(viewSource, /workspaceRailOpen=\{workspaceRailOpen\}/)
  assert.match(viewSource, /onOpenWorkspaceRail=\{onOpenWorkspaceRail\}/)
})

test('chat header preserves the active permission mode without plan-mode dormancy text', () => {
  const html = renderHeader({
    permissionMode: 'autonomy',
  })

  assert.match(html, />Autonomy</)
  assert.doesNotMatch(html, /Plan mode disables tool execution for this turn\./)
  assert.doesNotMatch(html, /disabled=""/)
})

test('chat header disables permission control only while permission mode save is pending', () => {
  const savingHtml = renderHeader({
    permissionMode: 'autonomy',
    permissionModeChangePending: true,
  })
  assert.match(savingHtml, /disabled=""/)
  assert.doesNotMatch(savingHtml, /Thinking mode disables tool execution for this turn\./)
  assert.doesNotMatch(savingHtml, /Saving permission mode\.\.\./)
})
