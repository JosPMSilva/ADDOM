import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'
import {
  AGENT_PLACEMENT_MAIN,
  AGENT_PLACEMENT_PANEL,
  normalizeAgentPlacement,
  writeConversationDraft,
} from '../../src/renderer/store/agents/agent-conversation-placement-state.mjs'

after(async () => {
  await closeViteSsrLoader()
})

const loadStores = async () => ({
  agents: (await ssrLoadRendererModule('/store/useAgentRunStore.js')).default,
  app: (await ssrLoadRendererModule('/store/useAppStore.js')).default,
  placement: await ssrLoadRendererModule('/components/agents/agent-conversation-placement.mjs'),
})
const AGENT = { threadId: 't1', runId: 'r1', nodeId: 'n1' }

async function withPage({ takeover = false }, run) {
  const before = globalThis.document
  globalThis.document = { querySelector: () => (takeover ? {} : null) }
  try { await run() } finally { globalThis.document = before }
}

test('an agent opens in the side panel unless the full view was used last', () => {
  assert.equal(normalizeAgentPlacement(undefined), AGENT_PLACEMENT_PANEL)
  assert.equal(normalizeAgentPlacement('elsewhere'), AGENT_PLACEMENT_PANEL)
  assert.equal(normalizeAgentPlacement(AGENT_PLACEMENT_MAIN), AGENT_PLACEMENT_MAIN)
})

test('each agent keeps its own unsent message, and an emptied one is dropped', () => {
  let drafts = writeConversationDraft({}, 'a', 'half a')
  drafts = writeConversationDraft(drafts, 'b', 'other')
  drafts = writeConversationDraft(drafts, 'a', (current) => `${current} message`)
  assert.deepEqual(drafts, { a: 'half a message', b: 'other' })
  assert.deepEqual(writeConversationDraft(drafts, 'a', ''), { b: 'other' })
  assert.equal(writeConversationDraft(drafts, 'b', 'other'), drafts)
})

test('opening an agent shows the Agents tab beside the chat and asks for the focus', async () => {
  const { agents, app, placement } = await loadStores()
  app.getState().setActiveChatCompanion('')
  agents.getState().setConversationPlacement(AGENT_PLACEMENT_PANEL)
  await withPage({}, () => placement.openAgentConversation(AGENT))
  assert.equal(app.getState().activeChatCompanion, 'agents')
  assert.equal(agents.getState().presentationByScope['t1:r1'].selectedNodeId, 'n1')
  assert.equal(agents.getState().conversationFocus, 'back')
})

test('moving to the full view uncovers the chat area and carries what was loaded', async () => {
  const { agents, app, placement } = await loadStores()
  app.getState().setActiveChatCompanion('agents')
  if (app.getState().chatCompanionMode !== 'focused') app.getState().toggleChatCompanionMode('agents')
  const loaded = { selectionKey: 'k1', durableConversation: { nodeId: 'n1' }, executionPage: { items: [1] } }
  const readingAnchor = { turnId: 'turn-1', fraction: 0.5 }
  await withPage({}, () => placement.moveAgentConversation({ ...loaded, placement: AGENT_PLACEMENT_MAIN, readingAnchor }))
  assert.equal(app.getState().chatCompanionMode, 'split')
  assert.equal(app.getState().activeChatCompanion, 'agents')
  assert.equal(agents.getState().conversationPlacement, AGENT_PLACEMENT_MAIN)
  assert.deepEqual(placement.readCarriedConversation('k1'), { ...loaded, readingAnchor })
  assert.equal(placement.readCarriedConversation('k2'), null)
  // In a small window the panel covers the chat, so it steps aside for the full view.
  await withPage({ takeover: true }, () => placement.moveAgentConversation({ ...loaded, placement: AGENT_PLACEMENT_MAIN }))
  assert.equal(app.getState().activeChatCompanion, '')
  // An agent opened afresh starts from its own transcript, not from the carried one.
  await withPage({}, () => placement.openAgentConversation(AGENT))
  assert.equal(placement.readCarriedConversation('k1'), null)
})

test('the message box stays on while a message goes out, so typing can go on', async () => {
  const { default: Composer } = await ssrLoadRendererModule('/components/agents/AgentConversationComposer.jsx')
  const html = renderToStaticMarkup(React.createElement(Composer, { submitting: true, draftText: 'next thought' }))
  assert.match(html, /<textarea/)
  assert.doesNotMatch(html.match(/<textarea[^>]*>/)[0], /\sdisabled=""/)
  assert.match(html, /<button[^>]*\sdisabled=""[^>]*data-ui="agent-conversation-composer-send"|data-ui="agent-conversation-composer-send"[^>]*\sdisabled=""/)
})

test('the header offers the other place: full view from the panel, the panel from the full view', async () => {
  const { default: View } = await ssrLoadRendererModule('/components/agents/AgentConversationView.jsx')
  const { initializeRendererI18n } = await ssrLoadRendererModule('/i18n/init.mjs')
  await initializeRendererI18n({ uiLocale: 'en' })
  const render = (placement) => renderToStaticMarkup(React.createElement(View, { conversation: {
    placement, missing: false, node: { id: 'n1', status: 'completed', roleLabel: 'Scout' }, nodeId: 'n1', ancestry: [], items: [],
    pending: false, error: '', close() {}, move() {}, durableConversation: { turns: [], messages: [] },
  } }))
  const panel = render(AGENT_PLACEMENT_PANEL)
  assert.match(panel, /aria-label="Open in full view"[^>]*data-ui="agent-conversation-move"/)
  assert.match(panel, /aria-label="Back to agents"/)
  const main = render(AGENT_PLACEMENT_MAIN)
  assert.match(main, /aria-label="Show in side panel"[^>]*data-ui="agent-conversation-move"/)
  assert.match(main, /data-ui="agent-conversation-back"[^>]*>.*Back<\/button>/)
})
