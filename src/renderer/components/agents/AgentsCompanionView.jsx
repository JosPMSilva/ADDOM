import React from 'react'

import { AGENT_PLACEMENT_PANEL } from '../../store/agents/agent-conversation-placement-state.mjs'
import AgentConversationView from './AgentConversationView.jsx'
import AgentNavigatorPanel from './AgentNavigatorPanel.jsx'
import useSelectedAgentConversation from './use-selected-agent-conversation.mjs'

/** The side panel's Agents tab: the list, or the agent opened from it or from the chat. */
export default function AgentsCompanionView() {
  const conversation = useSelectedAgentConversation({ placement: AGENT_PLACEMENT_PANEL })
  return conversation.active
    ? <div className="relative h-full min-h-0"><AgentConversationView conversation={conversation} /></div>
    : <AgentNavigatorPanel embeddedInCompanion />
}
