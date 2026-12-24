import { jsonSchema } from 'ai'

import { sealObjectSchema } from '../../tools/tool-definition-schema-utils.mjs'
import { AGENT_DEFINITION_PROPERTIES, BRIEF_GUIDANCE, BRIEF_PROPERTIES } from '../../tools/tool-definitions-moa.mjs'
import { isSpawnOffered } from '../../../common/agents/agent-delegation-grant.mjs'

const TARGET_SCHEMA = {
  type: 'object',
  properties: {
    agent_id: {
      type: 'string',
      description: 'Stable agent node identifier from spawn_agent, list_agents or your instructions. A display name is accepted only when exactly one agent you can address has it.',
    },
  },
  required: ['agent_id'],
}

function tool(description, schema) {
  return {
    description,
    inputSchema: jsonSchema(sealObjectSchema(schema, { requireAllProperties: false })),
  }
}

function canAddressChildren(context) {
  return context?.capabilitySnapshot?.addressableChildren === true
}

export function buildAgentCollaborationTools(context = {}) {
  const capabilities = context.capabilitySnapshot || {}
  if (!canAddressChildren(context)) return {}
  let authority = context
  try { authority = context.getDelegationAuthority?.() || context }
  catch { authority = {} }
  const tools = {
    list_agents: tool(
      'List agents in this run that the current agent is allowed to inspect.',
      {
        type: 'object',
        properties: {
          scope: {
            type: 'string',
            enum: ['children', 'descendants'],
            description: 'Whether to list direct children or the full descendant subtree.',
          },
        },
      },
    ),
    wait_agent: tool(
      'Wait for an owned child agent and receive its terminal result.',
      TARGET_SCHEMA,
    ),
  }
  if (
    capabilities.recursiveAgents === true
    && Number(context.depth) < Number(context.policyLimits?.maxDepth ?? -1)
    && isSpawnOffered({ delegationPolicy: authority.delegationPolicy, depth: authority.logicalDepth ?? context.depth })
  ) {
    tools.spawn_agent = tool(
      `Spawn one child for an independent bounded subtask that benefits from delegation. The child sees only this brief and your own assignment, not your conversation. ${BRIEF_GUIDANCE} Children have no shell, terminal, or browser tools and cannot run commands, builds, or tests. Children share fetch capacity; spawning cannot bypass a rate limit. Permissions only narrow from the current agent.`,
      {
        type: 'object',
        properties: {
          task: { type: 'string', description: "The child's assignment: what to find, check or produce, and where its part ends." },
          ...BRIEF_PROPERTIES,
          ...AGENT_DEFINITION_PROPERTIES,
          role: { type: 'string', description: 'Short role label for the child.' },
          background: { type: 'boolean', description: 'Run without blocking the parent.' },
        },
        required: ['task'],
      },
    )
  }
  if (capabilities.childMessaging === true) {
    const messageSchema = {
      ...TARGET_SCHEMA,
      properties: {
        ...TARGET_SCHEMA.properties,
        message: { type: 'string', description: 'Message to deliver to the target agent.' },
      },
      required: ['agent_id', 'message'],
    }
    tools.send_message = tool('Send an internal message within this run. The receipt distinguishes durable persistence, delivery to an active session, and consumption at its next model boundary. Inactive agents are not started by this tool: a message to an agent that has not started is read when it starts; one to a finished agent (reason target_finished) is never read, so use followup_agent instead.', messageSchema)
    tools.followup_agent = tool(
      'Send follow-up instructions to an existing child agent.',
      messageSchema,
    )
  }
  if (capabilities.childCancellation === true) {
    tools.interrupt_agent = tool(
      'Interrupt an owned child agent and its foreground descendants.',
      {
        ...TARGET_SCHEMA,
        properties: {
          ...TARGET_SCHEMA.properties,
          reason: { type: 'string', description: 'Short interruption reason.' },
        },
      },
    )
  }
  return tools
}
