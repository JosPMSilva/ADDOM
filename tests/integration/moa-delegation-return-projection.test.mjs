import assert from 'node:assert/strict'
import test from 'node:test'

import { formatDelegationText, formatDelegationToolOutput } from '../../src/main/moa/delegation-summary.mjs'
import {
  DELEGATION_RETURN_BUDGETS,
  hasRevisionBackedStagedWrites,
  projectAgentReturnForOrchestrator,
} from '../../src/main/moa/delegation-return-projection.mjs'

const BIG_OUTPUT = `${'x'.repeat(5_000)}`
const CONTRACT_OUTPUT = JSON.stringify({
  summary: 'Reviewed auth module',
  findings: [{
    severity: 'security',
    file: 'src/auth.ts',
    issue: 'Missing auth check',
    evidence: 'handler lacks guard',
    suggestion: 'Add auth middleware',
  }],
})

for (const count of [4, 5]) {
  test(`${count} valid findings all reach the tool result without raw output`, () => {
    const sentinel = 'FIFTH_FINDING_SENTINEL'
    const agent = { taskId: 'review', role: 'Reviewer', status: 'completed', outputContractType: 'findings',
      output: JSON.stringify({ summary: 'Review complete.', unusedTranscript: 'RAW_TRANSCRIPT_NOISE',
        findings: Array.from({ length: count }, (_, index) => ({
          severity: 'correctness', file: `src/file-${index}.mjs`, issue: `Issue ${index}`,
          evidence: index === 4 ? sentinel : `Evidence ${index}`, suggestion: 'Add a guard',
        })) }) }
    const projected = projectAgentReturnForOrchestrator(agent)
    assert.equal(projected.omittedItems.findings, count - 4)
    assert.doesNotMatch(projected.text, /FIFTH_FINDING_SENTINEL|RAW_TRANSCRIPT_NOISE/)
    const envelope = { status: 'completed', agents: [agent], summary: { completed: 1 } }
    const toolText = formatDelegationToolOutput(envelope)
    if (count === 5) assert.match(toolText, /FIFTH_FINDING_SENTINEL/)
    assert.doesNotMatch(toolText, /omitted from this result|RAW_TRANSCRIPT_NOISE/)
  })
}

for (const kind of ['recommendations', 'scorecard']) {
  test(`omitted ${kind} are counted in the projection`, () => {
    const agent = { status: 'completed', outputContractType: kind,
      output: JSON.stringify({ summary: 'Review complete.', [kind]: Array.from({ length: 5 }, (_, index) => (
        kind === 'recommendations' ? { title: `Recommendation ${index}`, priority: 'medium', rationale: 'Add guard' }
          : { label: `Check ${index}`, score: 80, rationale: 'Guard coverage' }
      )) }) }
    const projected = projectAgentReturnForOrchestrator(agent)
    assert.equal(projected.omittedItems[kind], 1)
    assert.match(projected.text, new RegExp(`${kind} omitted from this result: 1`))
  })
}

test('recorded spawn refusals reach the return without inferring from the task', () => {
  const agent = { taskId: 'coordinator', role: 'Coordinator', status: 'completed',
    output: 'The name in package.json is prelaunch.',
    subagentActivity: { started: 0, refused: 1, refusedBecauseOff: 1 } }
  const envelope = { status: 'completed', agents: [agent], summary: { completed: 1 }, parsedOk: false }
  assert.match(formatDelegationToolOutput(envelope), /Subagents: none started.*subagents were off for this request/)
  assert.match(projectAgentReturnForOrchestrator(agent).text, /Subagents: none started/)
  assert.match(formatDelegationToolOutput(envelope), /prelaunch/)
  const noSpawn = { ...agent, subagentActivity: undefined }
  assert.doesNotMatch(formatDelegationToolOutput({ ...envelope, agents: [noSpawn] }), /Subagents:/)
  const recovered = { ...agent, subagentActivity: { started: 1, refused: 1, refusedBecauseOff: 0 } }
  assert.match(projectAgentReturnForOrchestrator(recovered).text, /Subagents: 1 started/)
  assert.doesNotMatch(projectAgentReturnForOrchestrator(recovered).text, /none started|subagents were off/)
})

test('read-only completed agent projects contract, not full raw output', () => {
  const agent = {
    taskId: 'task_1',
    role: 'Reviewer',
    status: 'completed',
    output: CONTRACT_OUTPUT,
    outputContractType: 'findings',
    stagedChanges: [],
  }
  const projected = projectAgentReturnForOrchestrator(agent)
  assert.equal(projected.rich, false)
  assert.equal(projected.mode, 'contract')
  assert.match(projected.text, /Reviewed auth module/)
  assert.match(projected.text, /Missing auth check/)
  assert.equal(projected.text.includes(BIG_OUTPUT), false)
  assert.ok(projected.text.length < CONTRACT_OUTPUT.length + 200)
})

test('revision-backed writer gets staged inventory in projection', () => {
  const agent = {
    taskId: 'task_2',
    role: 'Builder',
    status: 'completed',
    output: CONTRACT_OUTPUT,
    outputContractType: 'findings',
    stagedChanges: [{
      filePath: 'src/auth.ts',
      revisionId: 'rev_01',
      addedLines: 4,
      removedLines: 1,
    }],
  }
  assert.equal(hasRevisionBackedStagedWrites(agent), true)
  const projected = projectAgentReturnForOrchestrator(agent)
  assert.equal(projected.rich, true)
  assert.match(projected.text, /Staged changes: 1/)
  assert.match(projected.text, /rev_01/)
})

test('reducer-declared staged without revisionId stays slim', () => {
  const agent = {
    taskId: 'task_3',
    role: 'Planner',
    status: 'completed',
    output: JSON.stringify({
      summary: 'Proposed write',
      stagedChanges: [{ filePath: 'a.ts', changeType: 'update', rationale: 'fix' }],
    }),
    outputContractType: 'staged_changes',
    stagedChanges: [],
  }
  const projected = projectAgentReturnForOrchestrator(agent)
  assert.equal(projected.rich, false)
  assert.doesNotMatch(projected.text, /revision /)
})

test('formatDelegationText uses projection and keeps agents[].output full on envelope', () => {
  const agents = [
    {
      taskId: 'task_a',
      role: 'Analyst',
      status: 'completed',
      output: CONTRACT_OUTPUT + BIG_OUTPUT,
      outputContractType: 'findings',
      stagedChanges: [],
    },
    {
      taskId: 'task_b',
      role: 'Writer',
      status: 'completed',
      output: CONTRACT_OUTPUT,
      outputContractType: 'findings',
      stagedChanges: [{
        filePath: 'src/new.ts',
        revisionId: 'rev_99',
        addedLines: 10,
        removedLines: 0,
      }],
    },
  ]
  const text = formatDelegationText({
    status: 'completed',
    summary: { completed: 2, failed: 0, stagedWrites: 1 },
    usage: { totalTokens: 10, inputTokens: 5, outputTokens: 5, reasoningTokens: 0 },
    agents,
  })
  assert.match(text, /Reviewed auth module/)
  assert.match(text, /rev_99/)
  assert.equal(text.includes(BIG_OUTPUT), false)
  assert.ok(agents[0].output.includes(BIG_OUTPUT))
  assert.ok(text.length < agents[0].output.length)
})

test('non-revision staged rows do not leak into tool text', () => {
  const text = formatDelegationText({
    status: 'completed',
    summary: { completed: 1, failed: 0, stagedWrites: 1 },
    usage: {},
    agents: [{
      taskId: 'task_noise',
      role: 'ReducerNoise',
      status: 'completed',
      output: CONTRACT_OUTPUT,
      outputContractType: 'findings',
      stagedChanges: [{
        filePath: 'src/noise.ts',
        revisionId: '',
        changeType: 'update',
        addedLines: 3,
        removedLines: 1,
      }],
    }],
  })
  assert.doesNotMatch(text, /src\/noise\.ts/)
  assert.doesNotMatch(text, /Staged changes:/)
})

test('soft and hard envelope budgets bound dual-surface tool text', () => {
  const fatContract = JSON.stringify({
    summary: 's'.repeat(2_000),
    findings: Array.from({ length: 20 }, (_, i) => ({
      severity: 'info',
      file: `f${i}.ts`,
      issue: 'i'.repeat(500),
    })),
  })
  const agents = Array.from({ length: 3 }, (_, i) => ({
    taskId: `task_${i}`,
    role: `Analyst${i}`,
    status: 'completed',
    output: fatContract,
    outputContractType: 'findings',
    stagedChanges: [],
  }))
  const text = formatDelegationText({
    status: 'completed',
    summary: { completed: 3, failed: 0 },
    usage: {},
    agents,
  })
  assert.ok(text.length <= DELEGATION_RETURN_BUDGETS.envelopeHardChars + 120)
  assert.ok(text.length <= DELEGATION_RETURN_BUDGETS.envelopeSoftCharsPerAgent * agents.length + 2_000)
  assert.ok(agents.every((agent) => agent.output.length > 5_000))
})

test('revision inventory includes change type and uses the projection, not a raw dump', () => {
  const noiseField = `RAW_DUMP_MARKER_${'z'.repeat(4_000)}`
  const writerOutput = JSON.stringify({
    summary: 'Reviewed auth module',
    findings: [{
      severity: 'security',
      file: 'src/auth.ts',
      issue: 'Missing auth check',
      evidence: 'handler lacks guard',
      suggestion: 'Add auth middleware',
    }],
    unusedTranscript: noiseField,
  })
  const agents = [{
    taskId: 'task_w',
    role: 'Writer',
    status: 'completed',
    output: writerOutput,
    outputContractType: 'findings',
    stagedChanges: [{
      filePath: 'src/auth.ts',
      revisionId: 'rev_typed',
      changeType: 'create',
      addedLines: 8,
      removedLines: 0,
    }],
  }]
  const toolText = formatDelegationText({
    status: 'completed',
    summary: { completed: 1, failed: 0, stagedWrites: 1 },
    usage: {},
    agents,
  })
  assert.match(toolText, /\[create\]/)
  assert.match(toolText, /rev_typed/)
  assert.doesNotMatch(toolText, /RAW_DUMP_MARKER_/)
})

test('an unstructured report reaches the main agent whole, and the debug excerpt stays short', () => {
  const huge = `UNPARSED_${'q'.repeat(30_000)}`
  const agents = [{
    taskId: 'task_fail_parse',
    role: 'Broken',
    status: 'completed',
    output: huge,
    outputContractType: 'findings',
    stagedChanges: [],
  }]
  const projected = projectAgentReturnForOrchestrator(agents[0])
  assert.equal(projected.mode, 'clipped_output')
  assert.ok(projected.text.length <= DELEGATION_RETURN_BUDGETS.parseFailClipChars)

  const toolText = formatDelegationToolOutput({ status: 'completed', summary: { completed: 1 }, agents })
  assert.ok(toolText.includes('UNPARSED_'))
  assert.ok(toolText.includes(huge))
  assert.doesNotMatch(toolText, /Result cut/)
  // Only a flood of very long reports is cut, and it says so.
  const flood = formatDelegationToolOutput({ status: 'completed', summary: { completed: 1 }, agents: Array.from({ length: 20 }, () => agents[0]) })
  assert.match(flood, /Result cut at \d+ of 30009 characters/)
})

test("a finding's evidence reaches the orchestrator, so its answer uses the values the agent found", () => {
  const projected = projectAgentReturnForOrchestrator({
    taskId: 'task_1', role: 'Coordinator', status: 'completed', outputContractType: 'findings', stagedChanges: [],
    output: JSON.stringify({ summary: 'Both requested findings collected.', findings: [
      { severity: 'info', file: 'package.json', issue: 'Package name', evidence: 'prelaunch', suggestion: '' },
      { severity: 'info', file: 'README.md', issue: 'First heading', evidence: '# prelaunch', suggestion: '' },
    ] }),
  })
  assert.match(projected.text, /Finding \[info\] package\.json: Package name\n {2}Evidence: prelaunch/)
  assert.match(projected.text, /README\.md: First heading\n {2}Evidence: # prelaunch/)
  assert.doesNotMatch(projected.text, /Suggestion:/, 'an empty suggestion adds no line')
  const long = projectAgentReturnForOrchestrator({ status: 'completed', outputContractType: 'findings',
    output: JSON.stringify({ summary: 's', findings: [{ issue: 'i', evidence: 'e'.repeat(5_000) }] }) })
  assert.ok(long.text.length < 1_000, 'evidence is bounded')
})

test('an answer that is valid JSON but not the report shape reaches the main agent as written', () => {
  for (const output of ['391', 'true', '"Lisbon"', '["a","b"]', '{"answer":391}']) {
    const { text } = projectAgentReturnForOrchestrator({ status: 'completed', output, outputContractType: 'findings' })
    assert.equal(text, output)
  }
  const report = projectAgentReturnForOrchestrator({ status: 'completed', output: '{"summary":"All good","findings":[]}', outputContractType: 'findings' })
  assert.match(report.text, /All good/)
  assert.doesNotMatch(report.text, /findings/)
})
