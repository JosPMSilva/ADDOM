import { AGENT_POLICY_HARD_CEILINGS } from './agent-policy-profile.mjs'

export const MANAGED_HELPER_SURFACE_NOTES = Object.freeze([
  'Managed helpers can use spawn_agent, list_agents, wait_agent and interrupt_agent for owned children, plus send_message and followup_agent within the run, when their capability snapshot permits.',
  `Subagent levels follow the Extra subagents setting and concurrency follows the agent profile; absolute ceilings are depth ${AGENT_POLICY_HARD_CEILINGS.maxDepth}, ${AGENT_POLICY_HARD_CEILINGS.maxLiveAgents} live agents and ${AGENT_POLICY_HARD_CEILINGS.maxDescendants} descendants. Permissions only narrow; budgets and approvals still apply.`,
  'Root delegate_tasks starts agents asynchronously in parallel and returns their agent_ids; root chat can wait with wait_agents, steer or follow up with send_message, and stop one with interrupt_agent. Native provider collaboration may expose fewer tools.',
  'Use the smallest useful set of helpers for independent subtasks. All helpers share ADDOM fetch capacity; fetch_page waits for that capacity. Do not spawn a child to wait out or evade a rate limit.',
  'Helpers have no terminal or browser tools. In Full access only, helpers and subagents run foreground commands (builds, tests) in their own workspace, where their staged edits are, refused rather than asked when a command needs approval.',
])

export const MANAGED_HELPER_SURFACE_BRIEF = `Helpers: spawn_agent/send_message/followup_agent/list_agents/wait_agent/interrupt_agent per capability/profile. Hard caps: depth ${AGENT_POLICY_HARD_CEILINGS.maxDepth}, ${AGENT_POLICY_HARD_CEILINGS.maxLiveAgents} live, ${AGENT_POLICY_HARD_CEILINGS.maxDescendants} descendants; permissions narrow. Details: addom://capabilities/delegation.md.`
