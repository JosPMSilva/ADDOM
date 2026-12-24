import test from 'node:test'
import assert from 'node:assert/strict'
import { formatDelegationToolOutput } from '../../src/main/moa/delegation-summary.mjs'
import { collectNotStartedDelegationTasks } from '../../src/main/moa/delegation-admission-facts.mjs'

test('an admission reduction is explicit even without a user limit or legacy task identities', () => {
  const text = formatDelegationToolOutput({ status: 'completed', requestedTaskCount: 3, admittedTaskCount: 2,
    agents: [], summary: {}, fanoutDecision: 'launch_all' })
  assert.match(text, /Only 2 of 3 requested agents could start/)
  assert.doesNotMatch(text, /The user limited/)
  assert.match(text, /not recorded/)
})

test('the model gets plain wording for the user choice, with counts and identities intact', () => {
  const text = formatDelegationToolOutput({ requestedTaskCount: 3, admittedTaskCount: 2,
    fanoutDecision: 'limit', limitedTaskCount: 1,
    notStartedTasks: [{ taskId: 'folder', label: 'Folder reader', reason: 'fanout_limit' }] })
  assert.match(text, /Tell the user they chose to run only 2 of the 3 requested agents/)
  assert.match(text, /"taskId":"folder"/)
  assert.match(text, /"label":"Folder reader"/)
  assert.doesNotMatch(text, /admission limit|were admitted/)
})

test('zero admissions stay zero and full admission gets no reduction fact', () => {
  assert.match(formatDelegationToolOutput({ requestedTaskCount: 3, admittedTaskCount: 0 }), /Only 0 of 3/)
  for (const envelope of [{}, { requestedTaskCount: 2, admittedTaskCount: 2 },
    { requestedTaskCount: 2, admittedTaskCount: 2, fanoutDecision: 'limit' }]) {
    assert.doesNotMatch(formatDelegationToolOutput(envelope), /requested agents|Not started:/)
  }
})

test('admission facts distinguish the fanout exclusion from other exclusions without inventing missing identities', () => {
  const tasks = [1, 2, 3].map(number => ({ task_id: `t${number}`, agent_role: `Reader ${number}` }))
  assert.deepEqual(collectNotStartedDelegationTasks(tasks, tasks.slice(0, 1), tasks.slice(2)), [
    { taskId: 't2', label: 'Reader 2', reason: 'not_admitted' },
    { taskId: 't3', label: 'Reader 3', reason: 'fanout_limit' },
  ])
  assert.deepEqual(collectNotStartedDelegationTasks([{ agent_role: 'Unknown identity' }], []), [])
  assert.deepEqual(collectNotStartedDelegationTasks(tasks, [{ agent_role: 'Unknown admitted identity' }]), [])
})

test('not-started labels use display names or Agent, never internal task/role identifiers', () => {
  assert.deepEqual(collectNotStartedDelegationTasks([
    { task_id: 'read_package_name', agent_label: 'Package reader', agent_role_id: 'role_internal' },
    { task_id: 'read_heading', agent_role_id: 'role_internal', role_key: 'preset_internal' },
  ]).map(row => row.label), ['Package reader', 'Agent'])
})

test('approval declines cannot be presented as admission failures, even with an earlier fanout limit', () => {
  const base = { requestedTaskCount: 2, admittedTaskCount: 0, fanoutDecision: 'limit', limitedTaskCount: 1 }
  const denied = formatDelegationToolOutput({ ...base, errors: [{ code: 'delegation_declined', message: 'User choice.' }] })
  assert.match(denied, /user chose not to start agents; 0 of 2 started/i)
  assert.doesNotMatch(denied, /could start|limited this request to 0/)
  for (const code of ['delegation_approval_timeout', 'delegation_approval_cancelled', 'delegation_approval_unavailable',
    'delegation_disabled', 'fanout_confirmation_stopped_turn']) {
    assert.doesNotMatch(formatDelegationToolOutput({ ...base, errors: [{ code, message: 'Approval did not complete.' }] }),
      /could start|user chose not|limited this request to 0/)
  }
})

test('only a wholly declined start is named declined in the model-facing block', () => {
  const envelope = { status: 'cancelled', admittedTaskCount: 0, agents: [],
    errors: [{ code: 'delegation_declined' }] }
  assert.match(formatDelegationToolOutput(envelope), /<delegation state="declined">/)
  assert.equal(envelope.status, 'cancelled')
  for (const code of ['fanout_confirmation_stopped_turn', 'delegation_approval_cancelled',
    'delegation_approval_timeout', 'delegation_approval_unavailable']) {
    assert.match(formatDelegationToolOutput({ ...envelope, errors: [{ code }] }), /<delegation state="cancelled">/)
  }
  assert.match(formatDelegationToolOutput({ ...envelope, admittedTaskCount: 1,
    agents: [{ status: 'aborted' }] }), /<delegation state="cancelled">/)
})
