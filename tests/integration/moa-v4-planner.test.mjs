import test from 'node:test'
import assert from 'node:assert/strict'
import { planDelegation } from '../../src/main/moa/delegation-planner.mjs'

function makeTask(id, roleId, instruction, context = '', format = 'json') {
  return {
    task_id: id,
    agent_role_id: roleId,
    instruction,
    injected_context: context,
    expected_output_format: format,
  }
}

const roles = [
  { id: 'role_1', name: 'Security Reviewer', providerId: 'openai', model: 'gpt-5', canWriteFiles: true },
  { id: 'role_2', name: 'Perf Reviewer', providerId: 'openai', model: 'gpt-5-mini', canWriteFiles: true },
  { id: 'role_3', name: 'Tests Reviewer', providerId: 'openai', model: 'gpt-5-nano', canWriteFiles: true },
]

test('planDelegation keeps all distinct tasks intact regardless of wording', () => {
  const single = planDelegation({
    tasks: [makeTask('t1', 'role_1', 'Review naming conventions')],
    roles,
  })
  assert.equal(single.plannedTasks.length, 1)
  assert.deepEqual(single.rationale, [])

  const multi = planDelegation({
    tasks: [
      makeTask('t1', 'role_1', 'Security review for auth and credential migration'),
      makeTask('t2', 'role_2', 'Implement core routing refactor'),
      makeTask('t3', 'role_3', 'Validate rollout safety and write regression tests'),
    ],
    roles,
  })
  assert.equal(multi.plannedTasks.length, 3)
  assert.deepEqual(multi.rationale, [])

  const councilWording = planDelegation({
    tasks: [
      makeTask('t1', 'role_1', 'Run a council debate on the best architecture.'),
      makeTask('t2', 'role_2', 'Vote on the best implementation path.'),
    ],
    roles,
  })
  assert.equal(councilWording.plannedTasks.length, 2)
})

test('planDelegation only dedupes exact duplicate task semantics', () => {
  const planned = planDelegation({
    tasks: [
      makeTask('t1', 'role_1', 'Security review for auth boundaries', 'Landing page', 'json'),
      makeTask('t2', 'role_1', 'Security review for auth boundaries', 'Settings panel', 'json'),
      makeTask('t3', 'role_1', 'Security review for auth boundaries', 'Landing page', 'markdown'),
      makeTask('t1', 'role_1', 'Security review for auth boundaries', 'Landing page', 'json'),
    ],
    roles,
  })

  assert.deepEqual(planned.rationale, ['deduped_redundant_tasks=true'])
  assert.deepEqual(
    planned.plannedTasks.map((task) => task.task_id),
    ['t1', 't2', 't3'],
  )
})

test('planDelegation keeps parallel staged_write package implementations intact regardless of wording', async () => {
  const { resolveDelegationRequest } = await import('../../src/main/moa/delegation-request-resolver.mjs')
  const resolved = resolveDelegationRequest({
    tasks: [
      {
        task_id: 'ollama-stream',
        agent_label: 'Ollama transport',
        agent_instructions: 'Implement packages/ollama.',
        provider_id: 'openai',
        model_id: 'gpt-5',
        instruction: 'Implement the Ollama transport module and self-contained tests within packages/ollama only.',
        paths: ['packages/ollama', 'packages/core/src/events.ts'],
      },
      {
        task_id: 'tools-security',
        agent_label: 'Tools and safety',
        agent_instructions: 'Implement packages/tools.',
        provider_id: 'openai',
        model_id: 'gpt-5',
        instruction: 'Implement tool security, permission engine, and tests in packages/tools only.',
        paths: ['packages/tools', 'packages/core/src/events.ts'],
      },
      {
        task_id: 'web-ui',
        agent_label: 'Web UI',
        agent_instructions: 'Implement packages/web.',
        provider_id: 'openai',
        model_id: 'gpt-5',
        instruction: 'Implement React web UI and tests in packages/web only.',
        paths: ['packages/web', 'packages/core/src/events.ts'],
      },
    ],
  })
  assert.equal(resolved.ok, true)
  const planned = planDelegation({
    tasks: resolved.tasks,
    roles,
  })
  assert.equal(planned.plannedTasks.length, 3)
})
