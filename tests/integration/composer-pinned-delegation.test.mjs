import test from 'node:test'
import assert from 'node:assert/strict'

import { runRequiredAgentDelegationBeforeRoot } from '../../src/main/chat/required-agent-delegation.mjs'
import { runDelegationToolCall } from '../../src/main/chat/moa-tool-flow.mjs'
import { normalizeRequiredAgentDelegation } from '../../src/main/ipc-handlers/chat-stream-handler-helpers.mjs'
import { resolveRoleByIdentity } from '../../src/main/moa/moa-policy.mjs'

const designer = { id: 'role_designer', name: 'Test Designer', providerId: 'openai', model: 'gpt-6-luna', canWriteFiles: true }
const explorer = {
  id: 'role_explorer', name: 'Codebase Explorer', providerId: 'ollama', model: 'gemma4:26b',
  canWriteFiles: false, templateId: 'codebase-explorer', templateVersion: 3, templateLabel: 'Codebase Explorer',
}
const reviewer = {
  id: 'role_reviewer', name: 'Reviewer', providerId: 'deepseek', model: 'deepseek-flash',
  canWriteFiles: false, templateId: 'correctness-reviewer', templateVersion: 3, templateLabel: 'Correctness Reviewer',
}
const moaRoles = [reviewer, designer, explorer]
const instruction = 'Read README.md read-only and return its first heading. Do not change any file.'

// The production path: the turn options are normalized as the chat handler does, and the model
// sees delegate_tasks, which executes as delegate_to_agents.
async function runComposerPick(task, { policy = {} } = {}) {
  const dispatched = []
  const events = []
  const history = [{ role: 'user', content: instruction }]
  const outcome = await runRequiredAgentDelegationBeforeRoot({
    requiredAgentDelegation: normalizeRequiredAgentDelegation({ route: 'orchestrated_single', tasks: [task] }),
    history,
    loop: { cancelled: false, abortController: new AbortController(), agentRouteContext: {} },
    moaRoles,
    moaPolicy: { enabled: true, requireConfiguredApiKey: false, costConfirmationEnabled: false, ...policy },
    activeThreadId: 'thread_pick',
    activeTurnId: 'turn_pick',
    activeAssistantMessageId: 'assistant_pick',
    turnToolResults: [],
    send: (channel, payload) => events.push({ channel, payload }),
    persistTimelineEvent: () => {},
    orchestratorProviderId: 'openai',
    orchestratorModel: 'gpt-6-luna',
    activeToolDefinitions: { delegate_tasks: {} },
    toolExecutionMap: { delegate_tasks: 'delegate_to_agents' },
    helpers: {
      buildAssistantToolUseMessage: (_text, toolCalls) => ({ role: 'assistant', content: toolCalls }),
      runDelegationToolCall: (args) => runDelegationToolCall({
        ...args,
        executeDelegationFn: async (tasks) => {
          dispatched.push(...tasks)
          return { status: 'completed', agents: [], text: '# prelaunch', usage: {} }
        },
      }),
    },
  })
  return { outcome, dispatched, events, history }
}

function executingRoles(events) {
  return events.find((event) => event.channel === 'chat:tool-executing')?.payload?.toolInput?.roles
}

test('a composer-picked agent runs as picked under the delegate_tasks tool surface', async () => {
  const { outcome, dispatched, events } = await runComposerPick({
    task_id: 'task_1', agentRoleId: designer.id, agentRole: designer.name, instruction,
  })

  assert.equal(outcome.handled, true)
  assert.equal(dispatched.length, 1)
  assert.equal(resolveRoleByIdentity(dispatched[0], moaRoles)?.id, designer.id)
  assert.deepEqual(executingRoles(events), [designer.name])
})

test('a composer pick keeps its task context instead of a re-routed brief', async () => {
  const { dispatched } = await runComposerPick({
    task_id: 'task_1', agentRoleId: designer.id, agentRole: designer.name, instruction,
    injected_context: 'User-selected agent task. Inspect README.md.',
  })

  assert.equal(dispatched.length, 1)
  assert.equal(dispatched[0].instruction, instruction)
  assert.match(String(dispatched[0].injected_context || ''), /Inspect README\.md/)
})

test('a composer pick that is no longer configured stops instead of running another agent', async () => {
  const { dispatched, history } = await runComposerPick({
    task_id: 'task_1', agentRoleId: 'role_removed', agentRole: 'Removed Agent', instruction,
  })

  assert.deepEqual(dispatched, [])
  assert.match(JSON.stringify(history), /role_not_found|not configured/)
})

test('a removed composer role is not replaced by a role with the same name', async () => {
  const { dispatched, history } = await runComposerPick({
    task_id: 'task_1', agentRoleId: 'role_removed', agentRole: designer.name, instruction,
  })
  assert.deepEqual(dispatched, [])
  assert.match(JSON.stringify(history), /role_not_found|not configured/)
})

test('a role id owns identity even when a preset key or display name points elsewhere', () => {
  const identity = { agent_role_id: designer.id, agent_role_key: 'codebase-explorer', agent_role: explorer.name }
  assert.equal(resolveRoleByIdentity(identity, moaRoles)?.id, designer.id)
  assert.equal(resolveRoleByIdentity({ ...identity, agent_role_id: 'role_removed' }, moaRoles), null)
  assert.equal(resolveRoleByIdentity({ agent_role: designer.name }, moaRoles)?.id, designer.id)
})

test('a composer pick on a route that cannot run stays that agent instead of another one', async () => {
  const retired = { id: 'role_retired', name: 'Retired Route', providerId: 'retired-provider', model: 'gone-1', canWriteFiles: false }
  moaRoles.push(retired)
  try {
    const { dispatched } = await runComposerPick({ task_id: 'task_1', agentRoleId: retired.id, agentRole: retired.name, instruction })

    // The agent run reports the route failure; ADDOM never substitutes a role the user did not pick.
    assert.ok(dispatched.length <= 1)
    for (const task of dispatched) assert.equal(resolveRoleByIdentity(task, moaRoles)?.id, retired.id)
  } finally {
    moaRoles.pop()
  }
})
