import test from 'node:test'
import assert from 'node:assert/strict'

import {
  buildInterruptedReasoningSnapshot,
  emitReasoningDone,
  recordToolStepOutcome,
  finalizeRoundWithoutTools,
} from '../../src/main/chat/chat-turn-events.mjs'
import { buildToolResultMessage } from '../../src/main/api-clients/ai-provider.mjs'

test('a root answer after delegation failure records completion with errors without altering its answer', () => {
  let committed
  finalizeRoundWithoutTools({assistantText:'Hi',turnToolResults:[{moa:{agents:[{status:'failed'}]}}],
    commitFinalTurn:payload=>{committed=payload}})
  assert.equal(committed.donePayload.full,'Hi')
  assert.equal(committed.terminalPayload.status,'completed_with_errors')
  assert.deepEqual(committed.terminalPayload.delegationFailures,{failed:1,completed:0,allFailed:true})
})

test('a closing text without a reply slot gets its own id, so the chat can show it', () => {
  const finalize = (overrides) => {
    let committed
    finalizeRoundWithoutTools({ threadId: 'thread', turnId: 'turn', assistantText: 'The change failed.',
      commitFinalTurn: (payload) => { committed = payload }, ...overrides })
    return committed.donePayload
  }
  const own = finalize({})
  assert.equal(own.assistantMessageId, 'turn:final')
  assert.equal(own.finalDocument.text, 'The change failed.')
  assert.equal(finalize({ assistantMessageId: 'reply' }).assistantMessageId, 'reply')
  assert.equal(finalize({ assistantText: ' ' }).assistantMessageId, undefined)
})

function recordToolOutcome(overrides = {}) {
  const persisted = []
  const sent = []
  const turnToolResults = []

  recordToolStepOutcome({
    turnToolResults,
    history: [],
    send: (channel, payload) => sent.push({ channel, payload }),
    persistTimelineEvent: (kind, payload) => persisted.push({ kind, payload }),
    buildToolResultMessage,
    trimText: (value) => String(value || ''),
    extractRunCommandMeta: () => ({}),
    approvalId: '',
    tc: { id: 'call_write', name: 'write_file' },
    toolInput: { filePath: 'src/app.js' },
    toolEventInput: { filePath: 'src/app.js' },
    result: 'ok',
    isError: false,
    decision: 'approved',
    denyReason: '',
    missingDependencySuspected: false,
    stepId: 'turn_artifact:step:1',
    sequence: 1,
    startedAt: 10,
    finishedAt: 20,
    durationMs: 10,
    threadId: 'thread_artifact',
    turnId: 'turn_artifact',
    ...overrides,
  })

  return { persisted, sent, turnToolResults }
}

test('buildInterruptedReasoningSnapshot joins unique reasoning segments and trailing buffer', () => {
  const snapshot = buildInterruptedReasoningSnapshot({
    turnReasoningSegments: [
      'First reasoning step.',
      'First reasoning step.',
      'Second reasoning step.',
    ],
    reasoningBuffer: 'Third reasoning step.',
  })

  assert.equal(
    snapshot,
    'First reasoning step.\n\n---\n\nSecond reasoning step.\n\n---\n\nThird reasoning step.',
  )
})

test('buildInterruptedReasoningSnapshot ignores an already-captured trailing buffer', () => {
  const snapshot = buildInterruptedReasoningSnapshot({
    turnReasoningSegments: ['Captured reasoning.'],
    reasoningBuffer: 'Captured reasoning.',
  })

  assert.equal(snapshot, 'Captured reasoning.')
})

test('recordToolStepOutcome projects stable stage, reason, path, and canonical identity', () => {
  const { persisted, sent, turnToolResults } = recordToolOutcome({
    tc: { id: 'call_command', name: 'run_command' },
    toolInput: { command: 'private command text' },
    toolEventInput: { command: 'private command text' },
    result: 'Tool error: Command failed with exit code 2 (PowerShell).',
    isError: true,
    canonicalToolName: 'local_shell',
    toolExecutionPath: 'addom_native',
  })

  assert.equal(turnToolResults[0]?.failureStage, 'execution')
  assert.equal(turnToolResults[0]?.failureReasonCode, 'nonzero_exit')
  assert.equal(turnToolResults[0]?.canonicalToolName, 'local_shell')
  assert.equal(turnToolResults[0]?.toolExecutionPath, 'addom_native')
  const persistedResult = persisted.find((row) => row.kind === 'tool_result')
  const sentResult = sent.find((row) => row.channel === 'chat:tool-result')
  assert.equal(persistedResult?.payload?.meta?.failureReasonCode, 'nonzero_exit')
  assert.equal(sentResult?.payload?.canonicalToolName, 'local_shell')
})

test('a fetched page is stored once in its recorded step', () => {
  const { persisted } = recordToolOutcome({
    tc: { id: 'call_fetch', name: 'fetch_page' },
    executionFacts: [{ version: 1, type: 'source_archive', payload: { kind: 'web_page', url: 'https://docs.example/a', text: 'WHOLE_PAGE_TEXT' } }],
  })
  assert.equal(JSON.stringify(persisted).split('WHOLE_PAGE_TEXT').length - 1, 1)
  assert.match(JSON.stringify(persisted[0].payload), /"archivedSources":\[\{"kind":"web_page","url":"https:\/\/docs\.example\/a"\}\]/)
})

test('a captured picture is named in the recorded step and in the event sent to the window', () => {
  const { persisted, sent } = recordToolOutcome({
    tc: { id: 'call_shot', name: 'browser_action' },
    executionFacts: [{ version: 1, type: 'source_archive', payload: { kind: 'image', attachmentId: 'att_1', mediaType: 'image/jpeg' } }],
  })
  assert.equal(persisted.find((row) => row.kind === 'tool_result')?.payload?.meta?.capturedImageId, 'att_1')
  assert.equal(sent.find((row) => row.channel === 'chat:tool-result')?.payload?.capturedImageId, 'att_1')
})

test('recordToolStepOutcome carries screenshot media only in the model-bound tool result', () => {
  const history = []
  const persisted = []
  const sent = []
  recordToolStepOutcome({
    turnToolResults: [],
    history,
    send: (channel, payload) => sent.push({ channel, payload }),
    persistTimelineEvent: (kind, payload) => persisted.push({ kind, payload }),
    buildToolResultMessage,
    trimText: (value) => String(value || ''),
    extractRunCommandMeta: () => ({}),
    tc: { id: 'call_browser', name: 'browser_action' },
    toolInput: { action: 'screenshot' },
    toolEventInput: { action: 'screenshot' },
    result: 'Screenshot captured.',
    toolResultMedia: {
      type: 'image',
      data: 'aW1hZ2UtYnl0ZXM=',
      mediaType: 'image/jpeg',
    },
    isError: false,
    decision: 'approved',
    stepId: 'turn_browser:step:1',
    sequence: 1,
    startedAt: 10,
    finishedAt: 20,
    durationMs: 10,
    threadId: 'thread_browser',
    turnId: 'turn_browser',
  })

  assert.deepEqual(history[0].content[0].output, {
    type: 'content',
    value: [
      { type: 'text', text: 'Screenshot captured.' },
      { type: 'media', data: 'aW1hZ2UtYnl0ZXM=', mediaType: 'image/jpeg' },
    ],
  })
  assert.doesNotMatch(JSON.stringify(persisted), /aW1hZ2UtYnl0ZXM=/)
  assert.doesNotMatch(JSON.stringify(sent), /aW1hZ2UtYnl0ZXM=/)
})

test('recordToolStepOutcome persists tool context facts alongside tool results', () => {
  const persisted = []
  recordToolStepOutcome({
    turnToolResults: [],
    history: [],
    send: () => {},
    persistTimelineEvent: (kind, payload) => persisted.push({ kind, payload }),
    buildToolResultMessage,
    trimText: (value) => String(value || ''),
    extractRunCommandMeta: () => ({}),
    approvalId: '',
    tc: { id: 'call_1', name: 'read_file' },
    toolInput: { path: 'src/app.js' },
    toolEventInput: { path: 'src/app.js' },
    result: 'console.log("hello")',
    isError: false,
    decision: 'approved',
    denyReason: '',
    missingDependencySuspected: false,
    stepId: 'turn_1:step:1',
    sequence: 1,
    startedAt: 10,
    finishedAt: 20,
    durationMs: 10,
    threadId: 'thread_1',
    turnId: 'turn_1',
  })

  assert.equal(persisted.some((row) => row.kind === 'tool_result'), true)
  assert.equal(persisted.some((row) => row.kind === 'tool_context_fact'), true)
  const factEvent = persisted.find((row) => row.kind === 'tool_context_fact')
  assert.equal(factEvent?.payload?.meta?.fact?.kind, 'file_read')
  assert.equal(factEvent?.payload?.meta?.fact?.filePath, 'src/app.js')
})

test('recordToolStepOutcome persists and projects managed-plan lifecycle events independently of tool_result', () => {
  const { persisted, sent } = recordToolOutcome({
    tc: { id: 'call_plan_document', name: 'plan_document_write' },
    toolInput: { expected_revision: 2, content: '# Plan' },
    toolEventInput: { expected_revision: 2 },
    result: {
      plan: {
        planId: 'plan_1',
        project: 'C:\\repo',
        threadId: 'thread_artifact',
        revision: 3,
        lifecycle: 'ready_for_review',
      },
      document: {
        kind: 'managed_plan',
        planId: 'plan_1',
        filePath: 'C:\\user-data\\managed-plans\\plan_1.md',
        revision: 3,
      },
      event: {
        kind: 'plan_document_ready',
        planId: 'plan_1',
        revision: 3,
      },
    },
  })

  const persistedReady = persisted.find((row) => row.kind === 'plan_document_ready')
  assert.equal(persistedReady?.payload?.meta?.planId, 'plan_1')
  assert.equal(persistedReady?.payload?.meta?.projectRoot, 'C:\\repo')
  assert.equal(persistedReady?.payload?.meta?.threadId, 'thread_artifact')
  assert.equal(persistedReady?.payload?.meta?.document?.revision, 3)

  const projectedReady = sent.find((row) => row.channel === 'chat:plan-document-ready')
  assert.equal(projectedReady?.payload?.planId, 'plan_1')
  assert.equal(projectedReady?.payload?.revision, 3)
})

test('recordToolStepOutcome trims echoed plan Markdown from plan_document_write model output while keeping ledger text', () => {
  const fullMarkdown = `# Detailed Plan\n\n${'Step details line.\n'.repeat(120)}`
  const addomState = 'ADDOM state: Plan mode · plan ready for review · revision 3'
  const { persisted, sent, turnToolResults } = recordToolOutcome({
    tc: { id: 'call_plan_document_compact', name: 'plan_document_write' },
    toolInput: { expected_revision: 2, content: fullMarkdown },
    toolEventInput: { expected_revision: 2 },
    result: {
      savedCopyPath: '.addom/plans/2026-12-08-detailed-plan.md',
      plan: {
        planId: 'plan_compact',
        project: 'C:\\repo',
        threadId: 'thread_artifact',
        revision: 3,
        lifecycle: 'ready_for_review',
        direction: { summary: 'Earlier Q&A summary', questions: [{ id: 'q1', prompt: 'Pick one?' }] },
      },
      document: {
        kind: 'managed_plan',
        planId: 'plan_compact',
        filePath: 'C:\\user-data\\managed-plans\\plan_compact.md',
        revision: 3,
        projectCopyPath: '.addom/plans/2026-12-08-detailed-plan.md',
        projectCopySaved: true,
        content: fullMarkdown,
      },
      event: {
        kind: 'plan_document_ready',
        planId: 'plan_compact',
        revision: 3,
      },
      addomState,
    },
  })

  // The persisted plan_document_ready ledger event still keeps the full written Markdown text.
  const persistedReady = persisted.find((row) => row.kind === 'plan_document_ready')
  assert.equal(persistedReady?.payload?.meta?.document?.text, fullMarkdown)

  // Both the model result and step card omit the echoed Markdown, direction history, and internal event.
  const modelResult = String(turnToolResults[0]?.resultForModel || '')
  assert.equal(modelResult.includes('Step details line.'), false)
  assert.equal(modelResult.includes('Earlier Q&A summary'), false)
  assert.equal(modelResult.endsWith(`\n${addomState}`), true)
  const modelJson = JSON.parse(modelResult.slice(0, -addomState.length - 1))
  assert.equal(Object.keys(modelJson)[0], 'savedCopyPath')
  assert.equal(modelJson.savedCopyPath, '.addom/plans/2026-12-08-detailed-plan.md')
  assert.equal(modelJson.document.contentChars, fullMarkdown.length)
  assert.equal('content' in modelJson.document, false)
  assert.equal('event' in modelJson, false)

  const toolCard = sent.find((row) => row.channel === 'chat:tool-result')
  assert.equal(String(toolCard?.payload?.result || '').includes('Step details line.'), false)
  assert.equal(String(toolCard?.payload?.result || '').includes('ADDOM state:'), false)
})

test('recordToolStepOutcome preserves structured question_user payload for renderer cards', () => {
  const { persisted, sent } = recordToolOutcome({
    tc: { id: 'call_question', name: 'question_user' },
    toolInput: {
      header: 'Website Type',
      question: 'What kind of website do you want to build?',
      options: [
        {
          id: 'marketing',
          label: 'Marketing site',
          description: 'Landing page or product site.',
          recommended: true,
        },
      ],
    },
    toolEventInput: {
      header: 'Website Type',
      question: 'What kind of website do you want to build?',
      options: [
        {
          id: 'marketing',
          label: 'Marketing site',
          description: 'Landing page or product site.',
          recommended: true,
        },
      ],
    },
    result: {
      status: 'awaiting_user_response',
      header: 'Website Type',
      question: 'What kind of website do you want to build?',
      options: [
        {
          id: 'marketing',
          label: 'Marketing site',
          description: 'Landing page or product site.',
          recommended: true,
        },
      ],
    },
  })

  const toolResult = sent.find((row) => row.channel === 'chat:tool-result')
  assert.equal(toolResult?.payload?.result.includes('What kind of website'), true)
  assert.equal(toolResult?.payload?.questionUser?.header, 'Website Type')
  assert.equal(toolResult?.payload?.questionUser?.options?.[0]?.id, 'marketing')

  const persistedToolResult = persisted.find((row) => row.kind === 'tool_result')
  assert.equal(persistedToolResult?.payload?.meta?.questionUser?.question, 'What kind of website do you want to build?')
})

test('emitReasoningDone persists token-only reasoning fallback for hydration', () => {
  const sent = []
  const persisted = []
  const turnReasoningSegments = []

  emitReasoningDone({
    send: (channel, payload) => sent.push({ channel, payload }),
    persistTimelineEvent: (kind, payload) => persisted.push({ kind, payload }),
    reasoningBuffer: '',
    usageReasoningTokens: 82,
    threadId: 'thread_token_reasoning',
    turnId: 'turn_token_reasoning',
    round: 2,
    providerId: 'openrouter',
    model: 'openai/gpt-5.4',
    turnReasoningSegments,
  })

  assert.equal(sent.length, 1)
  assert.equal(sent[0]?.channel, 'chat:reasoning-done')
  assert.equal(sent[0]?.payload?.reasoningTokens, 82)
  assert.deepEqual(turnReasoningSegments, [])

  assert.equal(persisted.length, 1)
  assert.equal(persisted[0]?.kind, 'reasoning_done')
  assert.equal(String(persisted[0]?.payload?.content || ''), '')
  assert.equal(persisted[0]?.payload?.meta?.reasoningTokens, 82)
  assert.equal(persisted[0]?.payload?.meta?.providerId, 'openrouter')
  assert.equal(persisted[0]?.payload?.meta?.model, 'openai/gpt-5.4')
})

test('emitReasoningDone carries only the round\'s own thought, so rows stay bounded by round size', () => {
  const sent = []
  const persisted = []
  const turnReasoningSegments = []
  const roundText = (round) => `Round ${round}: ${'inspect the next file and compare the result. '.repeat(40)}`.trim()

  for (let round = 1; round <= 60; round += 1) {
    emitReasoningDone({
      send: (channel, payload) => sent.push({ channel, payload }),
      persistTimelineEvent: (kind, payload) => persisted.push({ kind, payload }),
      reasoningBuffer: roundText(round),
      threadId: 'thread_reasoning_rounds',
      turnId: 'turn_reasoning_rounds',
      round,
      assistantMessageId: 'assistant_reasoning_rounds',
      turnReasoningSegments,
    })
  }

  assert.equal(turnReasoningSegments.length, 60)
  assert.equal(turnReasoningSegments[1], roundText(2))
  assert.equal(sent[1]?.payload?.current, roundText(2))
  assert.equal(Object.hasOwn(sent[1]?.payload || {}, 'full'), false)
  assert.equal(sent[1]?.payload?.assistantMessageId, 'assistant_reasoning_rounds')
  assert.equal(persisted[1]?.payload?.meta?.current, roundText(2))
  assert.equal(Object.hasOwn(persisted[1]?.payload?.meta || {}, 'full'), false)
  assert.equal(persisted[1]?.payload?.meta?.assistantMessageId, 'assistant_reasoning_rounds')
  // Each row and payload holds one round, not the turn so far: the last round costs what the first did.
  const firstPayloadBytes = JSON.stringify(sent[0].payload).length
  const lastPayloadBytes = JSON.stringify(sent[59].payload).length
  const firstRowBytes = JSON.stringify(persisted[0].payload).length
  const lastRowBytes = JSON.stringify(persisted[59].payload).length
  assert.ok(lastPayloadBytes < firstPayloadBytes * 1.1, `payload grew from ${firstPayloadBytes} to ${lastPayloadBytes}`)
  assert.ok(lastRowBytes < firstRowBytes * 1.1, `row grew from ${firstRowBytes} to ${lastRowBytes}`)
})

test('recordToolStepOutcome keeps suppressed shell hydration diagnostics on the command row without emitting file_change events', () => {
  const sent = []
  const persisted = []

  recordToolStepOutcome({
    turnToolResults: [],
    history: [],
    send: (channel, payload) => sent.push({ channel, payload }),
    persistTimelineEvent: (kind, payload) => persisted.push({ kind, payload }),
    buildToolResultMessage,
    trimText: (value) => String(value || ''),
    extractRunCommandMeta: () => ({ command: 'npm install lodash' }),
    approvalId: '',
    tc: { id: 'call_shell_1', name: 'run_command' },
    toolInput: { command: 'npm install lodash' },
    toolEventInput: { command: 'npm install lodash' },
    result: 'stdout:\ninstalled',
    isError: false,
    decision: 'approved',
    denyReason: '',
    missingDependencySuspected: false,
    stepId: 'turn_shell:step:1',
    sequence: 1,
    startedAt: 10,
    finishedAt: 20,
    durationMs: 10,
    threadId: 'thread_shell',
    turnId: 'turn_shell',
    writeArtifactChanges: [],
    shellWriteDiagnostics: {
      status: 'suppressed',
      reasonCodes: ['broad_command'],
      changedPathCount: 1,
      candidatePathCount: 0,
    },
  })

  assert.equal(persisted.some((row) => row.kind === 'tool_result'), true)
  assert.equal(persisted.some((row) => row.kind === 'file_change'), false)
  assert.equal(persisted.some((row) => row.kind === 'artifact_tracking'), true)
  const toolResult = persisted.find((row) => row.kind === 'tool_result')
  assert.deepEqual(toolResult?.payload?.meta?.shellWriteHydration?.reasonCodes, ['broad_command'])
  assert.equal(toolResult?.payload?.meta?.artifactTracking?.status, 'untracked')
  assert.equal(toolResult?.payload?.meta?.artifactTracking?.reasonCode, 'shell_write_hydration_suppressed')
  const artifactTrackingEvent = sent.find((row) => row.channel === 'chat:artifact-tracking')
  assert.equal(artifactTrackingEvent?.payload?.status, 'untracked')
  assert.equal(artifactTrackingEvent?.payload?.reasonCode, 'shell_write_hydration_suppressed')
})

test('the untracked shell write notice shows once per turn for the same reason; each result keeps its tracking', () => {
  const sent = []
  const persisted = []
  const turnToolResults = []
  const record = (n, reasonCodes = ['broad_command']) => recordToolStepOutcome({
    turnToolResults,
    send: (channel, payload) => sent.push({ channel, payload }),
    persistTimelineEvent: (kind, payload) => persisted.push({ kind, payload }),
    buildToolResultMessage,
    tc: { id: `call_shell_${n}`, name: 'run_command' },
    toolInput: { command: 'npm run build' },
    result: 'ok',
    decision: 'approved',
    stepId: `turn_shell:step:${n}`,
    sequence: n,
    threadId: 'thread_shell',
    turnId: 'turn_shell',
    shellWriteDiagnostics: { status: 'suppressed', reasonCodes, changedPathCount: 1, candidatePathCount: 0 },
  })
  turnToolResults.push({ toolName: 'read_file', artifactTracking: null })
  for (const n of [1, 2, 3]) record(n)
  assert.equal(persisted.filter((row) => row.kind === 'artifact_tracking').length, 1)
  assert.equal(sent.filter((row) => row.channel === 'chat:artifact-tracking').length, 1)
  assert.equal(turnToolResults.slice(1).every((entry) => entry.artifactTracking?.reasonCode === 'shell_write_hydration_suppressed'), true)
  assert.equal(persisted.filter((row) => row.kind === 'tool_result' && row.payload?.meta?.artifactTracking).length, 3)
})

test('recordToolStepOutcome keeps read-only shell commands command-only when no file changes landed', () => {
  const sent = []
  const persisted = []
  const turnToolResults = []

  recordToolStepOutcome({
    turnToolResults,
    history: [],
    send: (channel, payload) => sent.push({ channel, payload }),
    persistTimelineEvent: (kind, payload) => persisted.push({ kind, payload }),
    buildToolResultMessage,
    trimText: (value) => String(value || ''),
    extractRunCommandMeta: () => ({ command: 'git status' }),
    approvalId: '',
    tc: { id: 'call_shell_read_only', name: 'run_command' },
    toolInput: { command: 'git status' },
    toolEventInput: { command: 'git status' },
    result: 'On branch main',
    isError: false,
    decision: 'approved',
    denyReason: '',
    missingDependencySuspected: false,
    stepId: 'turn_shell:step:read_only',
    sequence: 2,
    startedAt: 10,
    finishedAt: 20,
    durationMs: 10,
    threadId: 'thread_shell',
    turnId: 'turn_shell',
    writeArtifactChanges: [],
    shellWriteDiagnostics: {
      status: 'non_file',
      reasonCodes: [],
      changedPathCount: 0,
      candidatePathCount: 0,
    },
  })

  assert.equal(persisted.some((row) => row.kind === 'artifact_tracking'), false)
  assert.equal(sent.some((row) => row.channel === 'chat:artifact-tracking'), false)
  assert.equal(turnToolResults[0]?.artifactTracking ?? null, null)
})

test('recordToolStepOutcome fails closed for shell file changes without provable hydration metadata', () => {
  const sent = []
  const persisted = []

  recordToolStepOutcome({
    turnToolResults: [],
    history: [],
    send: (channel, payload) => sent.push({ channel, payload }),
    persistTimelineEvent: (kind, payload) => persisted.push({ kind, payload }),
    buildToolResultMessage,
    trimText: (value) => String(value || ''),
    extractRunCommandMeta: () => ({ command: 'Set-Content -Path "file.txt" -Value "x"' }),
    approvalId: '',
    tc: { id: 'call_shell_2', name: 'run_command' },
    toolInput: { command: 'Set-Content -Path "file.txt" -Value "x"' },
    toolEventInput: { command: 'Set-Content -Path "file.txt" -Value "x"' },
    result: 'stdout:\nwritten',
    isError: false,
    decision: 'approved',
    denyReason: '',
    missingDependencySuspected: false,
    stepId: 'turn_shell:step:2',
    sequence: 2,
    startedAt: 10,
    finishedAt: 20,
    durationMs: 10,
    threadId: 'thread_shell',
    turnId: 'turn_shell',
    writeArtifactChanges: [{
      filePath: 'file.txt',
      source: 'run_command',
      changeType: 'created',
      addedLines: 0,
      removedLines: 0,
    }],
  })

  assert.equal(persisted.some((row) => row.kind === 'file_change'), false)
  const artifactTrackingEvent = persisted.find((row) => row.kind === 'artifact_tracking')
  assert.equal(artifactTrackingEvent?.payload?.meta?.status, 'untracked')
  assert.equal(artifactTrackingEvent?.payload?.meta?.reasonCode, 'shell_write_hydration_suppressed')
  assert.equal(sent.some((row) => row.channel === 'chat:artifact-tracking'), true)
})

test('recordToolStepOutcome emits provable shell file changes', () => {
  const sent = []
  const persisted = []
  const turnToolResults = []

  recordToolStepOutcome({
    turnToolResults,
    history: [],
    send: (channel, payload) => sent.push({ channel, payload }),
    persistTimelineEvent: (kind, payload) => persisted.push({ kind, payload }),
    buildToolResultMessage,
    trimText: (value) => String(value || ''),
    extractRunCommandMeta: () => ({ command: 'Set-Content -Path "file.txt" -Value "x"' }),
    approvalId: '',
    tc: { id: 'call_shell_3', name: 'run_command' },
    toolInput: { command: 'Set-Content -Path "file.txt" -Value "x"' },
    toolEventInput: { command: 'Set-Content -Path "file.txt" -Value "x"' },
    result: 'stdout:\nwritten',
    isError: false,
    decision: 'approved',
    denyReason: '',
    missingDependencySuspected: false,
    stepId: 'turn_shell:step:3',
    sequence: 3,
    startedAt: 10,
    finishedAt: 20,
    durationMs: 10,
    threadId: 'thread_shell',
    turnId: 'turn_shell',
    writeArtifactChanges: [{
      filePath: 'file.txt',
      source: 'run_command',
      changeType: 'created',
      addedLines: 1,
      removedLines: 0,
      diffText: '@@ -1,0 +1,1 @@\n+hello',
      hydrationProven: true,
      newRevId: 'rev_1',
    }],
  })

  const fileChangeEvent = persisted.find((row) => row.kind === 'file_change')
  assert.equal(Boolean(fileChangeEvent), true)
  assert.equal(fileChangeEvent?.payload?.meta?.filePath, 'file.txt')
  assert.equal(persisted.some((row) => row.kind === 'artifact_tracking'), false)
  assert.equal(sent.some((row) => row.channel === 'chat:artifact-tracking'), false)
  assert.equal(turnToolResults[0]?.artifactTracking?.status, 'tracked')
})

test('recordToolStepOutcome warns when a successful write tool completes without artifact metadata', () => {
  const { persisted, sent, turnToolResults } = recordToolOutcome({
    tc: { id: 'call_write_no_artifact', name: 'write_file' },
    toolInput: { filePath: 'src/untracked.js' },
    toolEventInput: { filePath: 'src/untracked.js' },
  })

  const artifactTracking = persisted.find((row) => row.kind === 'artifact_tracking')
  assert.equal(artifactTracking?.payload?.meta?.status, 'untracked')
  assert.equal(artifactTracking?.payload?.meta?.reasonCode, 'artifact_metadata_missing')
  assert.match(artifactTracking?.payload?.content || '', /Artifact tracking untracked/)

  const toolResult = persisted.find((row) => row.kind === 'tool_result')
  assert.equal(toolResult?.payload?.meta?.artifactTracking?.reasonCode, 'artifact_metadata_missing')
  assert.equal(turnToolResults[0]?.artifactTracking?.reasonCode, 'artifact_metadata_missing')

  const sentWarning = sent.find((row) => row.channel === 'chat:artifact-tracking')
  assert.equal(sentWarning?.payload?.status, 'untracked')
  assert.equal(sentWarning?.payload?.toolName, 'write_file')
})

test('recordToolStepOutcome warns when visible file changes lack artifact revision ids', () => {
  const { persisted, sent } = recordToolOutcome({
    tc: { id: 'call_write_missing_revision', name: 'write_file' },
    writeArtifactMeta: {
      filePath: 'src/no-revision.js',
      source: 'write_file',
      changeType: 'modified',
      addedLines: 2,
      removedLines: 1,
    },
  })

  const fileChangeEvent = persisted.find((row) => row.kind === 'file_change')
  assert.equal(fileChangeEvent?.payload?.meta?.filePath, 'src/no-revision.js')

  const artifactTracking = persisted.find((row) => row.kind === 'artifact_tracking')
  assert.equal(artifactTracking?.payload?.meta?.status, 'untracked')
  assert.equal(artifactTracking?.payload?.meta?.reasonCode, 'missing_revision_metadata')
  assert.equal(artifactTracking?.payload?.meta?.untrackedCount, 1)
  assert.equal(sent.some((row) => (
    row.channel === 'chat:artifact-tracking'
    && row.payload?.reasonCode === 'missing_revision_metadata'
  )), true)
})

test('a step that waited for approval reports its run time as Duration and the wait apart', () => {
  const { sent, persisted } = recordToolOutcome({
    startedAt: 1_000, finishedAt: 13_400, durationMs: 12_400,
    approvalWait: { decision: 'approved', approvalPromptShown: true, approvalWaitMs: 12_000 },
  })
  const results = [
    ...sent.filter(entry => entry.channel === 'chat:tool-result').map(entry => entry.payload),
    ...persisted.filter(entry => entry.kind === 'tool_result').map(entry => entry.payload?.meta || entry.payload),
  ]
  assert.equal(results.length, 2)
  for (const payload of results) {
    assert.equal(payload.durationMs, 400)
    assert.equal(payload.approvalWaitMs, 12_000)
  }
})

test('a step with no approval prompt keeps its measured duration and no wait', () => {
  const { sent } = recordToolOutcome({ durationMs: 10 })
  const results = sent.map(entry => entry.payload).filter(payload => payload?.durationMs !== undefined)
  assert.ok(results.length > 0)
  for (const payload of results) {
    assert.equal(payload.durationMs, 10)
    assert.equal('approvalWaitMs' in payload, false)
  }
})
