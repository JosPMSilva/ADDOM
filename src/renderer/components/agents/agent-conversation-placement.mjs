import useAgentRunStore from '../../store/useAgentRunStore.js'
import useAppStore from '../../store/useAppStore.js'
import { AGENT_PLACEMENT_MAIN, AGENT_PLACEMENT_PANEL } from '../../store/agents/agent-conversation-placement-state.mjs'
import { CHAT_COMPANION_AGENTS, CHAT_COMPANION_MODE_FOCUSED } from '../chat/chat-companion-state.mjs'

// What the view being left had loaded, and where it was being read, so the other place opens on the
// same content at once instead of on an empty transcript.
let carried = null

export function readCarriedConversation(selectionKey) {
  return selectionKey && carried?.selectionKey === selectionKey ? carried : null
}

export function clearCarriedReadingAnchor() {
  if (carried) carried = { ...carried, readingAnchor: null }
}

function showPlacement(placement) {
  const app = useAppStore.getState()
  if (placement === AGENT_PLACEMENT_PANEL) {
    app.setActiveChatCompanion(CHAT_COMPANION_AGENTS)
    return
  }
  // The full view sits in the chat's place, so a panel that covers the chat gives it back.
  if (app.chatCompanionMode === CHAT_COMPANION_MODE_FOCUSED) app.toggleChatCompanionMode()
  if (document.querySelector('[data-companion-takeover="true"]')) app.toggleChatCompanionPanel()
}

/** Opens an agent where the reader last had one: beside the chat, or in its place. */
export function openAgentConversation({ threadId, runId, nodeId }) {
  const agents = useAgentRunStore.getState()
  carried = null
  agents.selectNavigatorNode({ threadId, runId, nodeId })
  agents.requestConversationFocus('back')
  showPlacement(agents.conversationPlacement)
}

/** Moves the open agent to the other place, with what it had loaded. */
export function moveAgentConversation({ placement, selectionKey, durableConversation, executionPage, readingAnchor = null }) {
  const next = placement === AGENT_PLACEMENT_MAIN ? AGENT_PLACEMENT_MAIN : AGENT_PLACEMENT_PANEL
  const agents = useAgentRunStore.getState()
  carried = { selectionKey, durableConversation, executionPage, readingAnchor }
  agents.setConversationPlacement(next)
  agents.requestConversationFocus('move')
  showPlacement(next)
}
