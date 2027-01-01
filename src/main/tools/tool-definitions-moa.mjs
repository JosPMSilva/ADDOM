/** Model-facing delegation tool schemas. */
import { MANAGED_HELPER_SURFACE_BRIEF } from '../../common/agents/agent-delegation-surface.mjs'
import { SUBAGENT_STEPS } from '../../common/agents/agent-delegation-grant.mjs'

export const AGENT_DEFINITION_PROPERTIES = {
  role_key: { type: 'string', description: 'Optional preset key; user pins win.' },
  agent_instructions: { type: 'string', description: 'Helper instructions; extend a preset or define an ad-hoc agent.' },
  agent_label: { type: 'string', description: 'Helper display name.' },
  provider_id: { type: 'string', description: 'Ready provider.' },
  model_id: { type: 'string', description: 'Ready model; omit for your own.' },
  reasoning_effort: { type: 'string', description: 'Nearest supported level is reported.' },
}

// What every delegated agent needs from its brief: it starts with none of the
// delegating agent's conversation.
export const BRIEF_GUIDANCE = 'Brief it fully: the goal its work serves, what you already know or ruled out, the exact paths or sources to start from, the limits it must keep (including what other agents cover) and the result you need back.'

export const BRIEF_PROPERTIES = {
  goal: { type: 'string', description: 'The outcome this work serves, so the agent can judge what matters.' },
  context: { type: 'string', minLength: 1, description: "What the agent needs and cannot see: what you already know or ruled out, the user's requirements, known queries or URLs, and what other agents cover. Give context, paths or both." },
  paths: {
    type: 'array',
    minItems: 1,
    items: { type: 'string', minLength: 1 },
    description: 'Exact workspace paths to start from.',
  },
  constraints: { type: 'array', items: { type: 'string' }, description: 'Limits the agent must keep, such as files to leave alone, sources to avoid or a date range.' },
  expected_output_format: { type: 'string', description: 'The result you need back, such as findings with file:line evidence, a ranked list with source URLs, or a yes or no with the deciding fact.' },
}

export const MOA_DELEGATION_TOOLS = [
  {
    name: 'delegate_tasks',
    description: `Delegate with custom instructions, on your own model unless the user or project names another. User pins and counts win; repeated routes are allowed. Tasks launch in parallel and return agent_ids at once; ADDOM reports each completion (with staged revision IDs) or wait with wait_agents / message with send_message. Agents read files, fetch public pages (fetch_page), and stage file edits (apply with apply_artifact_revision) when policy allows; they have no terminal or browser tools; in Full access only, they and their subagents run foreground commands in their own workspace. Set subagent_count when subagents are requested; subagent_step is a shared allowance. ${MANAGED_HELPER_SURFACE_BRIEF} Agents see only their brief, not this chat. ${BRIEF_GUIDANCE} Each task needs instruction and context or paths, or helper_id to continue an earlier agent. response_language and subagent_step belong at the root. Load agent_catalog when requested route IDs or readiness are unknown.`,
    parameters: {
      type: 'object',
      properties: {
        tasks: {
          type: 'array',
          minItems: 1,
          items: {
            type: 'object',
            properties: {
              ...AGENT_DEFINITION_PROPERTIES,
              helper_id: { type: 'string', minLength: 1, description: 'Continue an earlier agent by agent_id; it keeps its turns and model unless provider_id/model_id moves it.' },
              task_id: { type: 'string', description: 'Optional stable task identifier.' },
              count: { type: 'integer', minimum: 1, description: 'Independent copies; default 1.' },
              subagent_count: { type: 'integer', minimum: 0, maximum: 63, description: 'Direct subagents per copy when requested; 0 if none.' },
              read_only: { type: 'boolean', description: 'True for read/review tasks: runs in the live project folder, not an isolated copy.' },
              instruction: { type: 'string', minLength: 1, description: "The agent's assignment: what to find, check or produce, and where its part ends." },
              ...BRIEF_PROPERTIES,
            },
            required: ['instruction'],
            anyOf: [
              { required: ['context'] },
              { required: ['paths'] },
              { required: ['helper_id'] },
            ],
          },
        },
        response_language: {
          type: 'string',
          description: 'Language for agent final answers, e.g. Portuguese (Portugal).',
        },
        subagent_step: {
          type: 'string',
          enum: [...SUBAGENT_STEPS],
          description: 'Shared extra-agent allowance beyond these tasks; omit for Settings > Agents, or off to disable.',
        },
      },
      required: ['tasks'],
    },
  },
  {
    name: 'wait_agents',
    description: 'Wait for running agents (up to 10 min). Wakes on completion (mode "any" default, or "all"), an agent message, a mid-turn user message, or Stop. Results arrive next step.',
    parameters: {
      type: 'object',
      properties: {
        agent_ids: {
          type: 'array',
          minItems: 1,
          items: { type: 'string', minLength: 1 },
          description: 'Optional agent_ids subset; omit for all running agents.',
        },
        mode: {
          type: 'string',
          enum: ['any', 'all'],
          description: '"any" (default) wakes on first update; "all" waits for every target.',
        },
        wait_seconds: { type: 'integer', minimum: 1, maximum: 600, description: 'Max wait in seconds (default/max 600).' },
      },
    },
  },
  {
    name: 'send_message',
    description: 'Send a message to an agent by agent_id. Steers a running agent at its next step, or starts an async follow-up turn if it already finished.',
    parameters: {
      type: 'object',
      properties: {
        agent_id: { type: 'string', minLength: 1, description: 'Target agent_id.' },
        message: { type: 'string', minLength: 1, description: 'Guidance, answer, or follow-up instruction.' },
      },
      required: ['agent_id', 'message'],
    },
  },
  {
    name: 'interrupt_agent',
    description: 'Stop one running agent (and its subagents) by agent_id without affecting siblings.',
    parameters: {
      type: 'object',
      properties: {
        agent_id: { type: 'string', minLength: 1, description: 'Running agent_id to stop.' },
        reason: { type: 'string', description: 'Optional short stop reason.' },
      },
      required: ['agent_id'],
    },
  },
  {
    name: 'agent_catalog',
    description: 'Find ready model IDs and optional presets before delegation when routes are unknown. Filters precede the display cap; narrow truncated results. The cap never limits routing.',
    parameters: {
      type: 'object',
      properties: {
        provider_id: {
          type: 'string',
          description: 'Case-insensitive exact provider id/name/alias.',
        },
        query: {
          type: 'string',
          description: 'Case-insensitive literal model id/name/alias substring.',
        },
        include_unavailable: {
          type: 'boolean',
          description: 'Include unavailable presets/routes; default false.',
        },
      },
    },
  },
  {
    name: 'read_artifact_revision',
    description: 'Read a staged artifact revision before applying it: its operation and path, whether it still applies cleanly, and the content it would write. Changes nothing.',
    parameters: {
      type: 'object',
      properties: {
        revision_id: {
          type: 'string',
          description: 'Artifact revision identifier to read.',
        },
      },
      required: ['revision_id'],
    },
  },
  {
    name: 'apply_artifact_revision',
    description: 'Apply a staged artifact revision to disk after review. Use this to accept an agent-staged change by revision ID.',
    parameters: {
      type: 'object',
      properties: {
        revision_id: {
          type: 'string',
          description: 'Artifact revision identifier to apply to disk.',
        },
        reason: {
          type: 'string',
          description: 'Optional short reason for why this staged revision is being applied.',
        },
      },
      required: ['revision_id'],
    },
  },
]
