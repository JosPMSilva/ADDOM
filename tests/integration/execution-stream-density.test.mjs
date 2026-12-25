import test from 'node:test'
import assert from 'node:assert/strict'

import { extractOpenRouterReasoningFromRawChunk } from '../../src/main/api-clients/ai-provider-openrouter-reasoning.mjs'
import { resolveExecutionCapabilityProfile } from '../../src/common/chat/execution-capabilities.mjs'
import { reduceCanonicalExecutionEvent } from '../../src/renderer/store/chat/live-execution-canonical-reducer.mjs'
import { mapActivityToCanonicalExecutionEvents } from '../../src/renderer/store/chat/live-execution-store-activity.mjs'
import { buildExecutionStreamItems } from '../../src/renderer/components/chat/live-execution-stream-items.mjs'
import {
  formatExecutionToolLabel,
  resolveExecutionToolLabelParts,
} from '../../src/renderer/components/chat/live-execution-stream-labels.mjs'
import { buildExecutionEvidenceSections, hasUsefulExecutionEvidence, searchResultForDisplay, SLOW_STEP_DURATION_MS } from '../../src/renderer/components/chat/execution-evidence-view-model.mjs'
import {
  formatToolClusterSummary,
  projectExecutionStreamClusters,
} from '../../src/renderer/components/chat/live-execution-stream-clusters.mjs'

test('formatExecutionToolLabel puts a short name on step rows', () => {
  assert.equal(formatExecutionToolLabel({
    toolKind: 'file_read',
    state: 'succeeded',
    inputDetail: 'src/renderer/components/chat/CanonicalExecutionStream.jsx',
  }), 'Read CanonicalExecutionStream.jsx')
  assert.equal(formatExecutionToolLabel({
    toolKind: 'command',
    state: 'active',
    inputDetail: 'npm test',
  }), 'Running npm test')
  assert.equal(formatExecutionToolLabel({
    toolKind: 'file_read',
    state: 'succeeded',
    inputDetail: '',
  }), 'Read file')
  assert.equal(formatExecutionToolLabel({
    toolKind: 'file_read',
    state: 'succeeded',
    inputDetail: 'Collecting provider tool input...',
  }), 'Read file')
  assert.equal(formatExecutionToolLabel({
    toolKind: 'command',
    state: 'failed',
    inputDetail: 'npm test',
  }), 'Failed npm test')
})

test('resolveExecutionToolLabelParts splits verb and identity for gray hierarchy', () => {
  assert.deepEqual(resolveExecutionToolLabelParts({
    toolKind: 'command',
    state: 'succeeded',
    inputDetail: '"C:\\\\Windows\\\\System32\\\\WindowsPowerShell\\\\v1.0\\\\powershell.exe" -Command \'node --test tests/integration/example.test.mjs\'',
  }), {
    label: 'Ran node --test tests/integration/example.test.mjs',
    verb: 'Ran',
    identity: 'node --test tests/integration/example.test.mjs',
  })
  assert.deepEqual(resolveExecutionToolLabelParts({
    toolKind: 'file_edit',
    state: 'succeeded',
    inputDetail: 'src/pdfa_checker.py',
  }), {
    label: 'Edited pdfa_checker.py',
    verb: 'Edited',
    identity: 'pdfa_checker.py',
  })
  assert.deepEqual(resolveExecutionToolLabelParts({
    toolKind: 'command',
    state: 'succeeded',
    inputDetail: 'python -m unittest -v',
  }), {
    label: 'Ran python -m unittest -v',
    verb: 'Ran',
    identity: 'python -m unittest -v',
  })
  assert.deepEqual(resolveExecutionToolLabelParts({
    toolKind: 'file_read',
    state: 'succeeded',
    inputDetail: '',
  }), {
    label: 'Read file',
    verb: 'Read file',
    identity: '',
  })
})

test('buildExecutionEvidenceSections curates command evidence', () => {
  const sections = buildExecutionEvidenceSections({
    toolKind: 'command',
    evidence: {
      input: 'npm test',
      result: 'exit 1',
      outputs: [{ eventId: 'o1', stream: 'stderr', detail: 'failed' }],
      exitCode: 1,
      durationMs: 1500,
      startedAt: 1000,
      completedAt: 2500,
    },
  })
  assert.deepEqual(sections.map((section) => section.label), ['Command', 'Stderr', 'Result', 'Exit code', 'Duration'])
  assert.equal(sections[0].value, 'npm test')
  assert.equal(sections.find((section) => section.key === 'exit-code')?.value, '1')
  assert.equal(hasUsefulExecutionEvidence(sections), true)
  assert.equal(hasUsefulExecutionEvidence(buildExecutionEvidenceSections({
    toolKind: 'file_read',
    evidence: { startedAt: 1, completedAt: 50 },
  })), false)
})

test('streamed command output reads as one block per stream, without terminal escapes', () => {
  const esc = String.fromCharCode(27)
  const chunks = [
    `${esc}]0;title${String.fromCharCode(7)}${esc}[32mstarting${esc}[0m\n`,
    `\r${esc}[Kbuild 10%`, `\r${esc}[Kbuild 100%\n`,
    `${esc}[1G${esc}[2K| checking`, `${esc}[1G${esc}[2K${esc}7checked${esc}8\n`,
  ]
  const outputs = [
    ...chunks.map((detail, index) => ({ eventId: `o${index}`, stream: 'stdout', detail })),
    { eventId: 'e1', stream: 'stderr', detail: `${esc}[31mdone with 1 warning${esc}[0m\n` },
  ]
  const sections = buildExecutionEvidenceSections({ toolKind: 'command', evidence: { input: 'node demo.mjs', outputs } })
  assert.deepEqual(sections.map((section) => section.label), ['Command', 'Output', 'Stderr'])
  assert.equal(sections[1].value, 'starting\nbuild 100%\nchecked')
  assert.equal(sections[2].value, 'done with 1 warning')
})

test('expanded output keeps its newest lines and drops a cut-off first line and text-direction overrides', () => {
  const esc = String.fromCharCode(27)
  const outputs = Array.from({ length: 40 }, (_, index) => ({ eventId: `o${index}`, stream: 'stdout', detail: `line ${index}a\nline ${index}b\nline ${index}c\n` }))
  outputs[0].detail = `1m half a colour code\n${outputs[0].detail}`
  outputs.push({ eventId: 'last', stream: 'stdout', detail: `FAIL: 1 test failed \u202eevil\n${esc}[0m` })
  const sections = buildExecutionEvidenceSections({ toolKind: 'command', evidence: { input: 'npm test', outputs, outputTruncated: true } })
  const output = sections.find((section) => section.labelKey === 'core:executionStream.evidence.output').value
  assert.match(output, /^…\n/)
  assert.match(output, /FAIL: 1 test failed evil$/)
  assert.doesNotMatch(output, /half a colour code|\u202e/)
  assert.ok(output.split('\n').length <= 81)
})

test('command result metadata survives activity mapping into expanded evidence', () => {
  const fullCommand = 'npm test -- --reporter spec\n# preserve this exact command evidence'
  const [event] = mapActivityToCanonicalExecutionEvents({
    id: 'provider_tool:turn-1:command-1',
    type: 'result',
    eventKind: 'provider_tool_output',
    threadId: 'thread-1',
    turnId: 'turn-1',
    stepId: 'command-1',
    toolName: 'run_command',
    toolInput: { command: fullCommand },
    detail: 'Tests passed.',
    output: { status: 'completed' },
    exitCode: 0,
    durationMs: 842,
    createdAt: 1000,
  })
  const state = reduceCanonicalExecutionEvent({ turnsById: {}, turnOrder: [] }, event)
  const [item] = buildExecutionStreamItems(state.turnsById['turn-1'], { tools: true })

  assert.equal(item.fullIdentity, fullCommand)
  assert.equal(item.expandedEvidence.input, fullCommand)
  assert.equal(item.expandedEvidence.exitCode, 0)
  assert.equal(item.expandedEvidence.durationMs, 842)
  assert.equal(item.evidenceSections.find((section) => section.key === 'exit-code')?.value, '0')
  assert.equal(item.evidenceSections.find((section) => section.key === 'duration')?.value, '842ms')
})

test('buildExecutionStreamItems keeps command summaries neutral and non-expandable', () => {
  const [event] = mapActivityToCanonicalExecutionEvents({
    id: 'openai_account_native:turn-summary:command_execution',
    type: 'result',
    eventKind: 'openai_account_native_command_execution',
    threadId: 'thread-summary',
    turnId: 'turn-summary',
    stepId: 'native-command-summary',
    toolName: 'command_summary',
    detail: '9 commands · 7 completed · 2 failed',
    isError: false,
    createdAt: 1000,
  })
  const state = reduceCanonicalExecutionEvent({ turnsById: {}, turnOrder: [] }, event)
  const [summary] = buildExecutionStreamItems(state.turnsById['turn-summary'], { tools: true })
  assert.equal(summary.label, '9 commands · 7 completed · 2 failed')
  assert.equal(summary.statusMark, '')
  assert.equal(summary.accessibleStatus, '')
  assert.equal(summary.expandable, false)
})

test('projectExecutionStreamClusters collapses settled contiguous tools and breaks on reasoning', () => {
  const items = [
    { id: 't1', kind: 'tool', toolKind: 'file_read', state: 'succeeded', label: 'Read a.js' },
    { id: 't2', kind: 'tool', toolKind: 'file_read', state: 'succeeded', label: 'Read b.js' },
    { id: 't3', kind: 'tool', toolKind: 'file_edit', state: 'succeeded', label: 'Edited c.js' },
    { id: 'r1', kind: 'commentary', label: 'Next step.' },
    { id: 't4', kind: 'tool', toolKind: 'file_write', state: 'succeeded', label: 'Wrote d.js' },
    { id: 't5', kind: 'tool', toolKind: 'file_write', state: 'succeeded', label: 'Wrote e.js' },
    { id: 't6', kind: 'tool', toolKind: 'command', state: 'succeeded', label: 'Ran npm test' },
  ]
  const projected = projectExecutionStreamClusters(items, { threshold: 3, collapseSettled: true })
  assert.equal(projected[0].kind, 'cluster')
  assert.match(projected[0].label, /[Rr]ead 2 files/)
  assert.match(projected[0].label, /Edited 1 file/)
  assert.equal(projected[1].kind, 'commentary')
  assert.equal(projected[2].kind, 'cluster')
  assert.match(projected[2].label, /Wrote 2 files/)
  assert.match(formatToolClusterSummary(items.slice(0, 3)), /[Rr]ead 2 files/)
  assert.match(formatToolClusterSummary([
    { toolKind: 'file_read', state: 'failed' },
    { toolKind: 'file_read', state: 'succeeded' },
    { toolKind: 'file_read', state: 'succeeded' },
  ]), /1 failed/)
})

test('projectExecutionStreamClusters keeps a durable cluster identity as settled tools append', () => {
  const settledTools = [
    { id: 't1', kind: 'tool', toolKind: 'file_read', state: 'succeeded', label: 'Read a.js' },
    { id: 't2', kind: 'tool', toolKind: 'file_read', state: 'succeeded', label: 'Read b.js' },
    { id: 't3', kind: 'tool', toolKind: 'file_edit', state: 'succeeded', label: 'Edited c.js' },
    { id: 't4', kind: 'tool', toolKind: 'command', state: 'succeeded', label: 'Ran npm test' },
  ]

  const initialProjection = projectExecutionStreamClusters(settledTools.slice(0, 3), {
    threshold: 3,
    collapseSettled: true,
  })
  const appendedProjection = projectExecutionStreamClusters(settledTools, {
    threshold: 3,
    collapseSettled: true,
  })

  assert.equal(initialProjection[0].kind, 'cluster')
  assert.equal(appendedProjection[0].kind, 'cluster')
  assert.equal(appendedProjection[0].id, initialProjection[0].id)
  assert.equal(appendedProjection[0].items.length, 4)
})

test('formatToolClusterSummary ignores empty interrupted ghost failures', () => {
  const summary = formatToolClusterSummary([
    { toolKind: 'file_read', state: 'succeeded', identity: 'pdfa_checker.py', inputDetail: 'pdfa_checker.py' },
    { toolKind: 'file_read', state: 'interrupted', identity: '', inputDetail: '' },
    { toolKind: 'file_edit', state: 'succeeded', identity: 'test_pdfa_checker.py', inputDetail: 'test_pdfa_checker.py' },
    { toolKind: 'command', state: 'interrupted', identity: '', inputDetail: '' },
  ])
  assert.match(summary, /[Rr]ead pdfa_checker\.py/)
  assert.match(summary, /Edited test_pdfa_checker\.py/)
  assert.doesNotMatch(summary, /failed/)
})

test('formatToolClusterSummary enriches small clusters with short identities', () => {
  const summary = formatToolClusterSummary([
    { toolKind: 'file_edit', state: 'succeeded', identity: 'pdfa_checker.py', inputDetail: 'src/pdfa_checker.py' },
    { toolKind: 'file_read', state: 'succeeded', identity: 'a.js', inputDetail: 'src/a.js' },
    { toolKind: 'file_read', state: 'succeeded', identity: 'b.js', inputDetail: 'src/b.js' },
  ])
  assert.match(summary, /Edited pdfa_checker\.py/)
  assert.match(summary, /[Rr]ead 2 files/)
  assert.doesNotMatch(summary, /Edited 1 file/)
})

test('formatToolClusterSummary keeps count-only labels for larger clusters', () => {
  const summary = formatToolClusterSummary([
    { toolKind: 'file_read', state: 'succeeded', identity: 'a.js', inputDetail: 'a.js' },
    { toolKind: 'file_read', state: 'succeeded', identity: 'b.js', inputDetail: 'b.js' },
    { toolKind: 'file_read', state: 'succeeded', identity: 'c.js', inputDetail: 'c.js' },
    { toolKind: 'file_edit', state: 'succeeded', identity: 'd.js', inputDetail: 'd.js' },
  ])
  assert.match(summary, /[Rr]ead 3 files/)
  assert.match(summary, /Edited 1 file/)
  assert.doesNotMatch(summary, /Edited d\.js/)
  assert.doesNotMatch(summary, /[Rr]ead a\.js/)
})

test('formatToolClusterSummary enriches small clusters while keeping real failures', () => {
  const summary = formatToolClusterSummary([
    { toolKind: 'file_edit', state: 'succeeded', identity: 'foo.py', inputDetail: 'src/foo.py' },
    { toolKind: 'file_read', state: 'failed', identity: 'missing.py', inputDetail: 'src/missing.py' },
  ])
  assert.match(summary, /Edited foo\.py/)
  // The failed step is a read, not an edit, so the count does not read as a failed edit.
  assert.match(summary, /, 1 step failed$/)
  assert.doesNotMatch(summary, /Edited 1 file/)
})

test('formatToolClusterSummary counts files, not operations, for file steps', () => {
  const edit = (path) => ({ toolKind: 'file_edit', state: 'succeeded', identity: path.split('/').pop(), fullIdentity: path })
  const read = (path) => ({ toolKind: 'file_read', state: 'succeeded', identity: path.split('/').pop(), fullIdentity: path })
  const summary = formatToolClusterSummary([
    read('src/content.ts'),
    read('src/pages/privacy.astro'),
    edit('src/content.ts'),
    edit('src/content.ts'),
    edit('src/pages/privacy.astro'),
    edit('src/pages/product.astro'),
  ])
  assert.match(summary, /Edited 3 files/)
  assert.match(summary, /[Rr]ead 2 files/)
  // Same name in two folders is two files; steps without a path still count one each.
  assert.match(formatToolClusterSummary([
    edit('src/a/index.ts'),
    edit('src/b/index.ts'),
    { toolKind: 'file_edit', state: 'succeeded' },
    { toolKind: 'file_edit', state: 'succeeded' },
  ]), /Edited 4 files/)
  // A small cluster that edits one file twice names that file.
  assert.match(formatToolClusterSummary([edit('src/content.ts'), edit('src/content.ts')]), /Edited content\.ts/)
  assert.match(formatToolClusterSummary([
    { toolKind: 'command', state: 'succeeded', inputDetail: 'npm test' },
    { toolKind: 'command', state: 'succeeded', inputDetail: 'npm test' },
    { toolKind: 'command', state: 'succeeded', inputDetail: 'npm test' },
    { toolKind: 'command', state: 'succeeded', inputDetail: 'npm test' },
  ]), /Ran 4 commands/)
})

test('stream clusters count same-name attachments and plans by their raw paths', () => {
  const mirror = (id) => `C:\\Users\\example\\addom\\attachment-agent-mirrors\\projects\\p1\\threads\\t1\\files\\att_1700000000000_${id}_image.png`
  const plan = (id) => `C:\\Users\\example\\addom\\managed-plans\\${id.repeat(24)}-${'b'.repeat(24)}\\plan.md`
  const reads = [mirror('aaaa-1111'), mirror('bbbb-2222'), mirror('aaaa-1111'), mirror('bbbb-2222'), plan('a'), plan('c')]
  const turn = {
    itemOrder: reads.map((_, index) => `tool:s${index}`),
    sessionsById: Object.fromEntries(reads.map((path, index) => [
      `s${index}`, { id: `s${index}`, toolKind: 'file_read', state: 'succeeded', inputDetail: path },
    ])),
  }
  const [cluster] = buildExecutionStreamItems(turn, { tools: true })
  assert.equal(cluster.kind, 'cluster')
  assert.equal(cluster.label, 'Read 4 files')
  // The shortened names stay what the rows show.
  assert.deepEqual([...new Set(cluster.items.map((item) => item.fullIdentity))], ['image.png', 'Plan.md'])
})

test('openrouter-style reasoning_details text interleaves with tools in canonical projection', () => {
  const first = extractOpenRouterReasoningFromRawChunk({
    choices: [{
      delta: {
        reasoning_details: [{ type: 'reasoning.text', text: 'Inspect the workspace first.' }],
      },
    }],
  })
  const second = extractOpenRouterReasoningFromRawChunk({
    choices: [{
      delta: {
        reasoning_details: [{ type: 'reasoning.text', text: 'Then edit the target.' }],
      },
    }],
  })
  assert.equal(first, 'Inspect the workspace first.')
  assert.equal(second, 'Then edit the target.')

  const events = [
    {
      kind: 'reasoning_chunk',
      turnId: 'turn-or',
      eventId: 'r1',
      messageId: 'message-1',
      reasoningRole: 'commentary',
      detail: first,
      emittedAt: 10,
    },
    {
      kind: 'tool_started',
      turnId: 'turn-or',
      eventId: 's1',
      sessionId: 'session-1',
      toolKind: 'file_read',
      state: 'active',
      detail: 'src/app.mjs',
      emittedAt: 20,
    },
    {
      kind: 'tool_result',
      turnId: 'turn-or',
      eventId: 'd1',
      sessionId: 'session-1',
      toolKind: 'file_read',
      state: 'succeeded',
      detail: 'ok',
      emittedAt: 30,
    },
    {
      kind: 'reasoning_chunk',
      turnId: 'turn-or',
      eventId: 'r2',
      messageId: 'message-2',
      reasoningRole: 'commentary',
      detail: second,
      emittedAt: 40,
    },
    {
      kind: 'turn_state',
      turnId: 'turn-or',
      eventId: 'done',
      state: 'succeeded',
      terminal: true,
      emittedAt: 50,
    },
  ]
  const state = events.reduce(
    (current, event) => reduceCanonicalExecutionEvent(current, event),
    { turnsById: {}, turnOrder: [] },
  )
  state.turnsById['turn-or'].providerId = 'openrouter'
  const items = buildExecutionStreamItems(
    state.turnsById['turn-or'],
    resolveExecutionCapabilityProfile({ providerId: 'openrouter' }),
  )
  assert.deepEqual(items.map(({ kind, label }) => ({ kind, label })), [
    { kind: 'commentary', label: 'Inspect the workspace first.' },
    { kind: 'tool', label: 'Read app.mjs' },
    { kind: 'commentary', label: 'Then edit the target.' },
  ])
})

test('live turns still cluster settled contiguous tools while keeping active tools visible', () => {
  const items = buildExecutionStreamItems({
    status: 'active',
    itemOrder: ['tool:1', 'tool:2', 'tool:3', 'tool:4'],
    sessionsById: {
      1: { id: '1', toolKind: 'file_read', state: 'succeeded', inputDetail: 'a.js' },
      2: { id: '2', toolKind: 'file_read', state: 'succeeded', inputDetail: 'b.js' },
      3: { id: '3', toolKind: 'file_read', state: 'succeeded', inputDetail: 'c.js' },
      4: { id: '4', toolKind: 'file_edit', state: 'active', inputDetail: 'd.js' },
    },
  }, resolveExecutionCapabilityProfile({ providerId: 'openrouter' }))
  assert.equal(items[0].kind, 'cluster')
  assert.match(items[0].label, /[Rr]ead 3 files/)
  assert.equal(items[1].kind, 'tool')
  assert.equal(items[1].label, 'Editing d.js')
})

test('unnamed generic tool sessions are omitted from the stream', () => {
  const items = buildExecutionStreamItems({
    status: 'done',
    itemOrder: ['tool:1', 'tool:2'],
    sessionsById: {
      1: { id: '1', toolKind: 'tool', state: 'failed', inputDetail: '' },
      2: { id: '2', toolKind: 'file_read', state: 'succeeded', inputDetail: 'index.html' },
    },
  }, resolveExecutionCapabilityProfile({ providerId: 'openrouter' }))
  assert.deepEqual(items.map((item) => item.label), ['Read index.html'])
})

test('expanded output that is one long line stays visible after older output was dropped', () => {
  const outputs = [{ eventId: 'json', stream: 'stdout', detail: `${'y'.repeat(3_000)}}\n` }]
  const sections = buildExecutionEvidenceSections({ toolKind: 'command', evidence: { input: 'gh api repos', outputs, outputTruncated: true } })
  const output = sections.find((section) => section.labelKey === 'core:executionStream.evidence.output')
  assert.ok(output, 'the output section is kept')
  assert.match(output.value, /y+\}$/)
})

test('interleaved streams retain their own incomplete terminal escape state', () => {
  const outputs = [
    { eventId: 'a', stream: 'stdout', detail: '\u001b[' },
    { eventId: 'b', stream: 'stderr', detail: 'warning\n' },
    { eventId: 'c', stream: 'stdout', detail: '31mhello\u001b[0m\n\u001b]title' },
    { eventId: 'd', stream: 'stderr', detail: 'error\n' },
    { eventId: 'e', stream: 'stdout', detail: ' continuation\u0007done\n' },
  ]
  const sections = buildExecutionEvidenceSections({ toolKind: 'command', evidence: { outputs } })
  assert.deepEqual(sections.map(section => section.value), ['warning', 'hello', 'error', 'done'])
  assert.equal(new Set(sections.map(section => section.key)).size, sections.length)
})

test('a command result that repeats the shown output and exit code is not shown again', () => {
  const outputs = [{ eventId: 'a', stream: 'stdout', detail: 'line 0\nFAIL: 1 test failed\n' }]
  const failed = 'Tool error: Command failed with exit code 1 (pwsh).\n\nstdout:\nline 0\nFAIL: 1 test failed'
  const keys = (evidence) => buildExecutionEvidenceSections({ toolKind: 'command', evidence: { input: 'node t.mjs', ...evidence } }).map(section => section.key)
  assert.deepEqual(keys({ outputs, result: failed, exitCode: 1 }), ['command', 'output:a', 'exit-code'])
  assert.ok(keys({ outputs, result: `${failed}\n\nShell hints:\n- retry`, exitCode: 1 }).includes('result'))
  assert.deepEqual(keys({ outputs, result: 'stdout:\nline 0', exitCode: 0 }), ['command', 'output:a', 'exit-code'])
  // Without the output or the exit code on screen, or for any other error, the result stays.
  assert.ok(keys({ result: failed, exitCode: 1 }).includes('result'))
  assert.ok(keys({ outputs, result: failed }).includes('result'))
  assert.ok(keys({ outputs, result: 'Tool error: Command timed out after 20000 ms.', exitCode: 1 }).includes('result'))
})

test('command result deduplication preserves diagnostics not covered by visible output', () => {
  const result = 'Tool error: Command failed with exit code 1 (pwsh).\n\nstdout:\nok\n\nstderr:\nFATAL: missing dependency'
  const keys = (outputs, exitCode = 1) => buildExecutionEvidenceSections({ toolKind: 'command', evidence: {
    input: 'node test.mjs', outputs, result, exitCode,
  } }).map(section => section.key)
  assert.ok(keys([{ stream: 'stdout', detail: '' }]).includes('result'))
  assert.ok(keys([{ stream: 'stdout', detail: 'ok' }]).includes('result'))
  assert.ok(keys([{ stream: 'stdout', detail: 'ok' }, { stream: 'stderr', detail: 'earlier warning' }]).includes('result'))
  const complete = [{ stream: 'stdout', detail: 'ok' }, { stream: 'stderr', detail: 'FATAL: missing dependency' }]
  assert.equal(keys(complete).includes('result'), false)
  assert.ok(keys(complete, 2).includes('result'))
  const long = buildExecutionEvidenceSections({ toolKind: 'command', evidence: {
    outputs: [{ stream: 'stdout', detail: 'early output' }], exitCode: 1,
    result: `Tool error: Command failed with exit code 1 (pwsh).\n\nstdout:\n${'x'.repeat(12_000)}\n\nstderr:\nFATAL: missing dependency`,
  } })
  assert.match(long.find(section => section.key === 'result').value, /FATAL: missing dependency$/)
})

test('a step that waited for approval shows its run time as Duration and the wait on its own line', () => {
  const [event] = mapActivityToCanonicalExecutionEvents({
    id: 'tool:turn-wait:read-1',
    type: 'result',
    threadId: 'thread-wait',
    turnId: 'turn-wait',
    stepId: 'read-1',
    toolName: 'run_command',
    toolInput: { command: 'npm test' },
    detail: 'Tests passed.',
    exitCode: 0,
    durationMs: 842,
    approvalWaitMs: 12_000,
    createdAt: 1000,
  })
  const state = reduceCanonicalExecutionEvent({ turnsById: {}, turnOrder: [] }, event)
  const [item] = buildExecutionStreamItems(state.turnsById['turn-wait'], { tools: true })
  assert.equal(item.evidenceSections.find((section) => section.key === 'duration')?.value, '842ms')
  const wait = item.evidenceSections.find((section) => section.key === 'approval_wait')
  assert.equal(wait?.labelKey, 'core:executionStream.evidence.approvalWait')
  assert.equal(wait?.durationMs, 12_000)
})

test('a duration taken from timestamps leaves out the approval wait, and a short wait is not shown', () => {
  const sections = buildExecutionEvidenceSections({
    toolKind: 'command',
    evidence: { input: 'npm test', exitCode: 0, startedAt: 1000, completedAt: 14_000, approvalWaitMs: 12_500 },
  })
  assert.equal(sections.find((section) => section.key === 'duration')?.durationMs, 500)
  assert.equal(sections.find((section) => section.key === 'approval_wait')?.value, '13s')
  const quick = buildExecutionEvidenceSections({
    toolKind: 'command',
    evidence: { input: 'npm test', exitCode: 0, durationMs: 300, approvalWaitMs: 400 },
  })
  assert.equal(quick.some((section) => section.key === 'approval_wait'), false)
  assert.equal(hasUsefulExecutionEvidence(buildExecutionEvidenceSections({
    toolKind: 'file_read', evidence: { startedAt: 1, completedAt: 50_000, approvalWaitMs: 40_000 },
  })), false)
})

test('only commands and slow steps show a Duration; fast reads, searches and edits leave it out', () => {
  const duration = (toolKind, durationMs) => buildExecutionEvidenceSections({
    toolKind, evidence: { input: 'src/a.ts', result: 'ok', durationMs },
  }).find((section) => section.key === 'duration')
  for (const kind of ['file_read', 'file_outline', 'search', 'file_list', 'file_edit', 'file_write']) {
    assert.equal(duration(kind, 143), undefined, `${kind} at 143ms has no Duration`)
  }
  assert.equal(duration('file_read', SLOW_STEP_DURATION_MS)?.durationMs, SLOW_STEP_DURATION_MS, 'a slow read keeps its time')
  assert.equal(duration('command', 53)?.value, '53ms', 'a command always keeps its time')
  const waited = buildExecutionEvidenceSections({
    toolKind: 'file_write', evidence: { input: 'a.ts', result: 'ok', durationMs: 20, approvalWaitMs: 9_000 },
  })
  assert.equal(waited.some((section) => section.key === 'duration'), false)
  assert.equal(waited.find((section) => section.key === 'approval_wait')?.value, '9s', 'the approval wait still shows')
})

test('an expanded search starts at its matches, without the paging line written for the model', () => {
  const raw = 'Showing 4 match group(s) for "budgetStatus" from offset 0 (limit=200).\npackages/core/src/context/budget.ts:28:\n> 28: export interface BudgetStatus {'
  const sections = buildExecutionEvidenceSections({ toolKind: 'search', evidence: { input: 'budgetStatus', result: raw } })
  const result = sections.find((section) => section.key === 'result')?.value || ''
  assert.match(result, /^packages\/core\/src\/context\/budget\.ts:28:/)
  assert.equal(searchResultForDisplay('Showing 5 matching file(s) for "api/tags" from offset 0 (limit=50).\na.ts\nb.ts'), 'a.ts\nb.ts')
  assert.equal(searchResultForDisplay('Showing 0 match(es) for "x" from offset 0 (limit=200).\n'), 'Showing 0 match(es) for "x" from offset 0 (limit=200).\n', 'a result with nothing after the line keeps it')
  const read = buildExecutionEvidenceSections({ toolKind: 'file_read', evidence: { input: 'a.md', result: raw } })
  assert.match(read.find((section) => section.key === 'result')?.value || '', /^Showing 4 match group/, 'other tools are unchanged')
})

test('a group row names the step still under way instead of counting it as done', () => {
  const step = (toolKind, state, inputDetail) => ({ kind: 'tool', toolKind, state, inputDetail, identity: inputDetail })
  const items = [step('file_read', 'succeeded', 'a.ts'), step('command', 'active', 'npm test')]
  assert.equal(formatToolClusterSummary(items), 'Read a.ts, running npm test')
  assert.doesNotMatch(formatToolClusterSummary(items, { identities: false }), /ran a command|npm test/i)
  assert.equal(formatToolClusterSummary([step('file_read', 'active', 'a.ts'), step('file_read', 'active', 'b.ts')]), 'Reading b.ts')
})

test('an address OpenAI search opened reads as a page, and pages that did not open are not failed steps', () => {
  const run = (action) => [
    { type: 'executing', createdAt: 1 },
    { type: 'result', output: { action }, createdAt: 2 },
  ].flatMap((row, index) => mapActivityToCanonicalExecutionEvents({
    id: `row-${index}`, turnId: 'turn-1', stepId: 'step-1', toolName: 'web_search', ...row,
  })).reduce((state, event) => reduceCanonicalExecutionEvent(state, event), { turnsById: {}, turnOrder: [] })
  const kindOf = (action) => Object.values(run(action).turnsById['turn-1'].sessionsById)[0].toolKind
  assert.equal(kindOf({ type: 'openPage', url: 'https://example.org/a' }), 'web')
  assert.equal(kindOf({ type: 'findInPage', url: 'https://example.org/a', pattern: 'b' }), 'web')
  assert.equal(kindOf({ type: 'search', query: 'sidereal time' }), 'web_search')

  const step = (toolKind, state) => ({ kind: 'tool', toolKind, state })
  assert.match(formatToolClusterSummary([step('file_read', 'succeeded'), step('web', 'failed')]), /1 page not opened$/)
  assert.match(formatToolClusterSummary([step('file_read', 'succeeded'), step('web', 'failed'), step('command', 'failed')]), /2 steps failed/)
})
