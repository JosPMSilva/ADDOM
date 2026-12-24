import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

const read = (file) => fs.readFileSync(path.resolve(file), 'utf8')

test('App owns one Chat companion shell', () => {
  const app = read('src/renderer/App.jsx')
  const shell = read('src/renderer/components/chat/ChatCompanionShell.jsx')
  assert.match(app, /<ChatCompanionShell/)
  assert.match(app, /view\.type === CHAT_COMPANION_GIT/)
  assert.match(app, /view\.type === CHAT_COMPANION_AGENTS/)
  assert.match(app, /view\.type === CHAT_COMPANION_DOCUMENT/)
  assert.match(shell, /data-chat-companion=/)
  assert.match(shell, /motion-reduce:transition-none/)
  assert.doesNotMatch(shell, /CHAT_COMPANION_GIT|CHAT_COMPANION_AGENTS|CHAT_COMPANION_DOCUMENT/)
})

test('Chat companion resizing uses a grab zone beside the panel and commits after direct preview', () => {
  const app = read('src/renderer/App.jsx')
  const shell = read('src/renderer/components/chat/ChatCompanionShell.jsx')
  assert.match(shell, /createChatCompanionDragSession/)
  assert.match(shell, /startChatCompanionDragPresentation/)
  assert.match(shell, /style\.setProperty\('--chat-companion-inline-size'/)
  assert.match(shell, /onCommit:\s*\(\)[\s\S]{0,300}onResize\?\.\(stage\.width/)
  assert.doesNotMatch(shell, /-translate-x-1\/2/)
  // A 6 px grab zone over the chat, outside the panel: a native browser page is drawn above
  // all app content, so a zone inside the panel would cut a strip off the page.
  assert.match(shell, /data-companion-resizer[\s\S]{0,1200}absolute inset-y-0 -left-px[^"\n]*w-\[2px\][^"\n]*touch-none/)
  assert.match(shell, /'chat-companion-shell relative[^']*overflow-visible/)
  assert.doesNotMatch(shell, /onResize\?\.\(state\.startWidth/)
  assert.match(app, /<ChatCompanionShell[\s\S]*workspaceRailOpen=\{workspaceRailOpen\}/)
})

test('Chat companion resizing does not restyle or re-render every Git row', () => {
  const styles = read('src/renderer/styles/globals-foundation.css')
  // An inherited custom property restyles every descendant on each drag step; the Git list has thousands.
  assert.match(styles, /@property --chat-companion-inline-size \{[^}]*syntax: '<length>';[^}]*inherits: false;[^}]*\}/)
  const readers = [...styles.matchAll(/var\(--chat-companion-inline-size\)/g)]
  assert.equal(readers.length, 3)
  assert.match(styles, /\.chat-companion-shell \{\s*width: var\(--chat-companion-inline-size\);\s*min-width: var\(--chat-companion-inline-size\);\s*max-width: var\(--chat-companion-inline-size\);/)
  // Committing the new width re-renders App; the Git list must not re-render every row with it.
  const panel = read('src/renderer/components/SourceControlPanel.jsx')
  assert.match(panel, /export default React\.memo\(SourceControlPanel\)/)
})

test('the shared companion header keeps the same chrome height as chat', () => {
  const chatHeader = read('src/renderer/components/chat/ChatPanelHeaderBar.jsx')
  const shell = read('src/renderer/components/chat/ChatCompanionAreaHeader.jsx')
  const agentsHeader = read('src/renderer/components/agents/AgentNavigatorPanel.jsx')

  // Shared workspace chrome rhythm (chat / rail / settings): panel-header band (44px token).
  assert.match(chatHeader, /min-h-panel-header/)
  assert.match(
    shell,
    /<header[\s\S]{0,1000}'flex min-h-panel-header/,
    'The shared dock header must match chat height so the bottom borders align',
  )
  assert.match(
    agentsHeader,
    /!embeddedInCompanion \? \(/,
    'Embedded Agents must yield all header chrome to the shared companion shell',
  )
  assert.match(shell, /headerAction/)
  assert.match(shell, /data-companion-header-action=/)
})

test('companion tabs support closing and reordering without adding a second toolbar', () => {
  const app = read('src/renderer/App.jsx')
  const shell = read('src/renderer/components/chat/ChatCompanionAreaHeader.jsx')
  const agents = read('src/renderer/components/agents/AgentNavigatorPanel.jsx')

  assert.match(app, /moveChatCompanionView/)
  assert.match(app, /headerAction=/)
  assert.match(shell, /onMoveView/)
  assert.match(shell, /onPointerDown=\{\(event\) => pressTab\(event, view\)\}/)
  assert.match(shell, /core:editor\.tabBar\.closeTabAriaLabel/)
  // Focus draws an outline; only the selected tab has the filled look.
  const tabFocus = read('src/renderer/styles/globals-runtime.css').match(/\[data-companion-tab\] > \[role="tab"\]:focus-visible \{([^}]*)\}/)?.[1] || ''
  assert.match(tabFocus, /background-color: transparent/)
  assert.doesNotMatch(shell, /focus-within:bg-/)
  assert.doesNotMatch(shell, /focus-within:ring/)
  assert.doesNotMatch(agents, /embeddedInCompanion \? 'min-h-9/)
})

test('App keeps Agents open through same-thread completion but closes inactive destinations', () => {
  const app = read('src/renderer/App.jsx')
  assert.match(app, /agentCompanionOwnerThreadRef/)
  assert.match(app, /shouldCloseAgentCompanionOnThreadChange/)
  assert.doesNotMatch(app, /CHAT_COMPANION_AGENTS && !agentCompanionStatus\.visible/)
})

test('document-to-document navigation restores the originating view before focus', () => {
  const link = read('src/renderer/components/chat/ProjectFileReferenceLink.jsx')
  const state = read('src/renderer/components/chat/chat-companion-state.mjs')
  const shell = read('src/renderer/components/chat/ChatCompanionShell.jsx')

  assert.match(link, /closest\('\[data-companion-view-key\]'\)/)
  assert.match(link, /originViewKey/)
  assert.match(state, /originViewKey/)
  assert.match(shell, /requestAnimationFrame/)
})

test('App names the Agents and preview companion views in the UI language', () => {
  const app = read('src/renderer/App.jsx')
  // The dock stores no label for Agents or the preview, so the shell must receive the translated title, not the English fallback.
  assert.match(app, /<ChatCompanionShell[\s\S]{0,120}views=\{chatCompanionShellViews\}/)
  assert.match(app, /view\.type === CHAT_COMPANION_AGENTS\) return \{ \.\.\.view, label: t\('core:agentNavigator\.title'/)
  // A page tab is named for its page; a blank browser tab falls back to the translated title.
  assert.match(app, /label: page \? browserPreviewTabLabel\(t, page\) : t\('core:browserPreview\.title'/)
  const ptBR = JSON.parse(read('src/renderer/i18n/locales/pt-BR/core.json'))
  assert.equal(ptBR.agentNavigator.title, 'Agentes')
  assert.equal(ptBR.browserPreview.title, 'Navegador')
})

test('Delete on the last tab keeps focus in the area', () => {
  const header = read('src/renderer/components/chat/ChatCompanionAreaHeader.jsx')
  // Views not shown carry class "hidden" and inert, so the fallback skips those, and disabled buttons.
  assert.match(header, /document\.querySelector\(`\[data-companion-area="\$\{area\}"\]:not\(\[inert\]\):not\(\.hidden\) button:not\(:disabled\)`\)/)
})
