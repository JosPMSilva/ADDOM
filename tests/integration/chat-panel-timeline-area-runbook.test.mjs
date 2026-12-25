import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'
import { mapTimelineFromPersistedEvents } from '../../src/renderer/store/chat/timeline-hydration.mjs'
import { buildTimelineBlocks } from '../../src/renderer/components/chat/chat-panel-helpers.mjs'

// Live answers in the layout tests carry finalAnswerPhase: unlabelled live text waits 300 ms before it
// is drawn (undecided-answer-text.mjs), and a server render never runs that timer.

let ChatPanelTimelineArea = null
let openTurn = () => {}

function baseProps(overrides = {}) {
  return {
    notices: [],
    onDismissNotice: () => {},
    onSuppressNoticeForSession: () => {},
    onNoticeAction: () => {},
    onLoadOlderEntries: () => {},
    visibleTimelineLength: 1,
    streamingMessage: null,
    configuredProvidersCount: 1,
    chatMode: 'execute',
    timelineBlocks: [],
    liveExecutionTurns: {},
    projectFolder: '',
    actionsDisabled: false,
    planState: null,
    onPlanBundleSubmit: () => {},
    onPlanImplement: () => {},
    onPlanContinue: () => {},
    onPlanRevisit: () => {},
    onPlanRequest: () => {},
    isStreaming: false,
    webPreview: null,
    onApproveWebPreview: () => {},
    onCancelWebPreview: () => {},
    jobsModalOpen: false,
    backgroundJobs: [],
    jobsLoading: false,
    jobsError: '',
    jobsLastUpdated: 0,
    jobsStoppingId: '',
    onRefreshBackgroundJobs: () => {},
    onStopBackgroundJob: () => {},
    onStopAllBackgroundJobs: () => {},
    onCloseJobsModal: () => {},
    devPerfEnabled: false,
    reasoningDiagnosticsOpen: false,
    onCloseReasoningDiagnostics: () => {},
    createThreadModalOpen: false,
    newThreadTitle: '',
    onNewThreadTitleChange: () => {},
    onCreateThreadSubmit: () => {},
    onCloseCreateThreadModal: () => {},
    renameThreadModalOpen: false,
    renameThreadTitle: '',
    onRenameThreadTitleChange: () => {},
    onRenameThreadSubmit: () => {},
    onCloseRenameThreadModal: () => {},
    clearThreadModalOpen: false,
    clearThreadAction: 'clear',
    activeThreadTitle: '',
    onConfirmClearConversation: () => {},
    onCloseClearThreadModal: () => {},
    bottomRef: null,
    ...overrides,
  }
}

function makeRunbookBlock(id, turnId, createdAt) {
  return {
    kind: 'runbook',
    id,
    turnId,
    activities: [{
      id: `${id}-activity`,
      turnId,
      type: 'turn',
      turnState: 'started',
      createdAt,
    }],
  }
}

before(async () => {
  const mod = await ssrLoadRendererModule('/components/chat/ChatPanelTimelineArea.jsx')
  ChatPanelTimelineArea = mod?.ChatPanelTimelineArea || null
  // Settled turns start collapsed and mount their rows only when opened, as a user opens them.
  const { rememberDisclosure } = await ssrLoadRendererModule('/components/chat/timeline-disclosure-memory.mjs')
  openTurn = (turnId) => rememberDisclosure(`execution-stream:${turnId}`, true)
})

after(async () => {
  await closeViteSsrLoader()
})

test('a resize summary is rendered after the affected turn, outside the transient notice stack', () => {
  const message = { id: 'image-reply', role: 'assistant', status: 'complete', content: 'The images are clear.', streamMeta: { turnId: 'image-turn' } }
  const html = renderToStaticMarkup(React.createElement(ChatPanelTimelineArea, baseProps({
    timelineBlocks: [{ id: 'image-reply', kind: 'entry', entry: { kind: 'message', message } }],
    notices: [{ id: 'image-notice', text: 'old per-image text', meta: { noticeType: 'image_request_resized', turnId: 'image-turn',
      providerId: 'anthropic', model: 'claude-haiku-5-5', resized: [{ limit: 2000 }] } }],
  })))
  assert.match(html, /data-ui="request-image-resize-notice"/)
  assert.ok(html.indexOf('The images are clear.') < html.indexOf('data-ui="request-image-resize-notice"'))
  assert.match(html, /1 image resized.*Claude Haiku 5\.5/)
  assert.doesNotMatch(html, /old per-image text|Dismiss notification/)
})

test('a compact-only runbook has a visible result without an assistant-message anchor', () => {
  const mapped = mapTimelineFromPersistedEvents([
    { eventId: 1, turnId: 'compact-only', kind: 'turn_started', createdAt: 1, meta: {} },
    { eventId: 2, turnId: 'compact-only', kind: 'context_compacted', createdAt: 2,
      meta: { status: 'applied', summarizedSteps: 12, estimatedBeforeTokens: 4000, estimatedAfterTokens: 1200 } },
    { eventId: 3, turnId: 'compact-only', kind: 'turn_completed', createdAt: 3, meta: { status: 'completed' } },
  ])
  const html = renderToStaticMarkup(React.createElement(ChatPanelTimelineArea, baseProps({
    timelineBlocks: buildTimelineBlocks(mapped.timeline), liveExecutionTurns: mapped.liveExecution.turnsById,
  })))
  assert.match(html, /data-ui="compaction-notice"/)
  assert.match(html, /Context compacted/)
})

test('message actions offer Retry only for the latest reply that failed or was stopped', () => {
  const failed = [{ id: 'user', role: 'user', content: 'Explain this code' }, { id: 'answer', role: 'assistant', status: 'error', content: 'The provider failed' }]
  const render = (rows, liveExecutionTurns = {}) => renderToStaticMarkup(React.createElement(ChatPanelTimelineArea, baseProps({
    timelineBlocks: rows.map((message) => ({ kind: 'entry', id: message.id, entry: { kind: 'message', message } })),
    visibleTimelineLength: rows.length, onRetryMessage: () => {}, onEditMessage: () => {}, liveExecutionTurns,
  })))
  assert.equal((render(failed).match(/aria-label="Retry"/g) || []).length, 1)
  assert.doesNotMatch(render([...failed, { id: 'next-user', role: 'user', content: 'Next question' }]), /aria-label="Retry"/)
  assert.doesNotMatch(render([{ ...failed[0], content: '/compact' }, failed[1]]), /aria-label="Retry"/)
  const done = [failed[0], { ...failed[1], status: 'done', content: 'The explanation', streamMeta: { turnId: 'turn-1' } }]
  assert.doesNotMatch(render(done), /aria-label="Retry"/)
  assert.doesNotMatch(render(done, { 'turn-1': { turnId: 'turn-1', status: 'done' } }), /aria-label="Retry"/)
  // Under an execution header, Retry moves from the reply row to the header.
  const stopped = render(done, { 'turn-1': { turnId: 'turn-1', status: 'cancelled' } })
  assert.match(stopped, /data-ui="turn-recovery-actions"[^]*data-ui="turn-retry"[^]*aria-label="Retry"/)
  assert.equal((stopped.match(/aria-label="Retry"/g) || []).length, 1)
  assert.doesNotMatch(stopped, /data-retry-visible/)
})

test('a turn stopped before any reply keeps Retry and Turn details in its header after reloading from disk', () => {
  const mapped = mapTimelineFromPersistedEvents([
    { eventId: 1, turnId: 'stopped', kind: 'turn_started', createdAt: 1000, meta: {} },
    { eventId: 2, turnId: 'stopped', kind: 'user_message', createdAt: 1010, content: 'Count to 300' },
    { eventId: 3, turnId: 'stopped', kind: 'chat_cost_estimate', createdAt: 1020,
      meta: { turnId: 'stopped', providerId: 'openai', model: 'gpt-test', estimatedInputTokens: 1200, estimatedTotalTokens: 1200 } },
    { eventId: 4, turnId: 'stopped', kind: 'turn_cancelled', createdAt: 5000, meta: { turnId: 'stopped' } },
  ])
  const render = (overrides = {}) => renderToStaticMarkup(React.createElement(ChatPanelTimelineArea, baseProps({
    timelineBlocks: buildTimelineBlocks(mapped.timeline), liveExecutionTurns: mapped.liveExecution.turnsById,
    visibleTimelineLength: mapped.timeline.length, onRetryMessage: () => {}, onEditMessage: () => {},
    onContinueInterruptedTurn: () => {}, ...overrides,
  })))
  const html = render()
  assert.match(html, /Continue in composer<\/button><button[^>]*data-ui="turn-retry"[^>]*aria-label="Retry"/)
  // With no answer row, turn details stay in the header, once, ahead of the recovery actions.
  assert.match(html, /data-turn-header-dock-row="execution"[^]*<\/(?:button|div)><span class="-ml-1 flex shrink-0" data-ui="turn-header-usage">[^]*aria-label="Turn details"[^]*data-ui="turn-recovery-actions"/)
  assert.equal((html.match(/data-ui="turn-usage-details"/g) || []).length, 1)
  assert.doesNotMatch(render({ isStreaming: true }), /aria-label="Retry"/)
  assert.doesNotMatch(render({ actionsDisabled: true }), /aria-label="Retry"/)
})

test('turn details sit once per turn, in the reply row beside copy', () => {
  const events = (withTool) => [
    { eventId: 1, turnId: 'work', kind: 'turn_started', createdAt: 1000, meta: {} },
    { eventId: 2, turnId: 'work', kind: 'user_message', createdAt: 1010, content: 'Read the notes' },
    { eventId: 3, turnId: 'work', kind: 'chat_cost_estimate', createdAt: 1020,
      meta: { turnId: 'work', providerId: 'openai', model: 'gpt-test', estimatedInputTokens: 1200, estimatedTotalTokens: 1200 } },
    ...(withTool ? [{ eventId: 4, turnId: 'work', kind: 'tool_executing', createdAt: 1030,
      meta: { toolName: 'read_file', toolInput: { path: 'notes.md' } } }] : []),
    { eventId: 5, turnId: 'work', kind: 'assistant_message', createdAt: 3000, content: 'The notes are short.' },
    { eventId: 6, turnId: 'work', kind: 'turn_completed', createdAt: 3010, meta: { status: 'completed' } },
  ]
  const render = (withTool, withHeader = true) => {
    const mapped = mapTimelineFromPersistedEvents(events(withTool))
    return renderToStaticMarkup(React.createElement(ChatPanelTimelineArea, baseProps({
      timelineBlocks: buildTimelineBlocks(mapped.timeline), liveExecutionTurns: withHeader ? mapped.liveExecution.turnsById : {},
      visibleTimelineLength: mapped.timeline.length, onRetryMessage: () => {}, onEditMessage: () => {},
      onContinueInterruptedTurn: () => {},
    })))
  }
  const withHeader = render(true)
  assert.match(withHeader, /data-turn-header-dock-row="execution"/)
  assert.equal((withHeader.match(/data-ui="turn-usage-details"/g) || []).length, 1)
  assert.match(withHeader, /data-ui="message-actions"[^]*data-ui="turn-usage-details"/)
  assert.doesNotMatch(withHeader, /data-ui="turn-header-usage"/)
  // The usage panel is a tooltip (APG Tooltip): the trigger points at it once, as its description.
  assert.match(withHeader, /aria-describedby="([^"]+)"[^]*<div id="\1" role="tooltip"/)
  const plain = render(false, false)
  assert.doesNotMatch(plain, /data-turn-header-dock-row="execution"/)
  assert.equal((plain.match(/data-ui="turn-usage-details"/g) || []).length, 1)
  assert.match(plain, /data-ui="message-actions"[^]*data-ui="turn-usage-details"/)
})

test('an idle job-end notice does not take recovery actions away from the newest user turn', () => {
  const mapped = mapTimelineFromPersistedEvents([
    { eventId: 1, turnId: 'stopped', kind: 'turn_started', createdAt: 1000, meta: {} },
    { eventId: 2, turnId: 'stopped', kind: 'user_message', createdAt: 1010, content: 'Count to 300' },
    { eventId: 3, turnId: 'stopped', kind: 'turn_cancelled', createdAt: 2000, meta: {} },
    { eventId: 4, turnId: 'job-end:bg-test', kind: 'background_job_ended', createdAt: 3000, content: 'Background job ended',
      meta: { notice: { id: 'bg-test', command: 'npm test', status: 'exited', exitCode: 0 } } },
  ])
  const html = renderToStaticMarkup(React.createElement(ChatPanelTimelineArea, baseProps({
    timelineBlocks: buildTimelineBlocks(mapped.timeline), liveExecutionTurns: mapped.liveExecution.turnsById,
    visibleTimelineLength: mapped.timeline.length, onRetryMessage: () => {}, onContinueInterruptedTurn: () => {},
  })))
  assert.match(html, /Continue in composer<\/button><button[^>]*data-ui="turn-retry"/)
})

test('a recovered turn without a saved request never offers to retry an older prompt', () => {
  const mapped = mapTimelineFromPersistedEvents([
    { eventId: 1, turnId: 'old', kind: 'user_message', createdAt: 1000, content: 'Old prompt' },
    { eventId: 2, turnId: 'old', kind: 'assistant_message', createdAt: 1100, content: 'Old answer' },
    { eventId: 3, turnId: 'new', kind: 'turn_started', createdAt: 2000, meta: {} },
    { eventId: 4, turnId: 'new', kind: 'turn_cancelled', createdAt: 3000, meta: {} },
  ])
  const render = () => renderToStaticMarkup(React.createElement(ChatPanelTimelineArea, baseProps({
    timelineBlocks: buildTimelineBlocks(mapped.timeline), liveExecutionTurns: mapped.liveExecution.turnsById,
    visibleTimelineLength: mapped.timeline.length, onRetryMessage: () => {}, onContinueInterruptedTurn: () => {},
  })))
  assert.doesNotMatch(render(), /data-ui="turn-retry"/)
  const oldReply = mapped.timeline.find(entry => entry.message?.role === 'assistant')
  oldReply.message.status = 'error'
  assert.doesNotMatch(render(), /aria-label="Retry"/)
})

test('ChatPanelTimelineArea hides live turn runbook while streaming', () => {
  assert.equal(typeof ChatPanelTimelineArea, 'function')
  const html = renderToStaticMarkup(
    React.createElement(ChatPanelTimelineArea, baseProps({
      isStreaming: true,
      timelineBlocks: [makeRunbookBlock('run-1', 'turn-1', 1_000_000)],
      visibleTimelineLength: 1,
    })),
  )

  assert.doesNotMatch(html, /Turn runbook \|/)
})

test('another streaming request never reopens a cancelled runbook timer', () => {
  const html = renderToStaticMarkup(React.createElement(ChatPanelTimelineArea, baseProps({
    isStreaming: true,
    timelineBlocks: [makeRunbookBlock('cancelled', 'cancelled-turn', 1000)],
    liveExecutionTurns: {
      'cancelled-turn': {
        turnId: 'cancelled-turn', status: 'cancelled', createdAt: 1000, completedAt: 7000, updatedAt: 395000,
        eventOrder: [], eventsById: {},
      },
    },
  })))
  assert.match(html, />Stopped by you<[^]*>6s</)
  assert.doesNotMatch(html, />Working/)
})

test('ChatPanelTimelineArea renders the live execution block for the active runbook turn', () => {
  assert.equal(typeof ChatPanelTimelineArea, 'function')
  const html = renderToStaticMarkup(
    React.createElement(ChatPanelTimelineArea, baseProps({
      isStreaming: true,
      timelineBlocks: [makeRunbookBlock('run-1', 'turn-1', 1_000_000)],
      liveExecutionTurns: {
        'turn-1': {
          turnId: 'turn-1',
          status: 'active',
          createdAt: 1_000_000,
          updatedAt: 1_001_000,
          eventOrder: ['evt-1'],
          eventsById: {
            'evt-1': {
              id: 'evt-1',
              kind: 'tool_start',
              summary: 'write_file',
              detail: '',
              activity: {
                id: 'evt-1',
                type: 'executing',
                toolName: 'write_file',
                label: 'write_file',
                createdAt: 1_000_000,
              },
            },
          },
        },
      },
      visibleTimelineLength: 1,
    })),
  )

  assert.match(html, /data-live-execution-stream-root="true"/)
  assert.doesNotMatch(html, /turn-runbook-turn-1/)
})

test('ChatPanelTimelineArea keeps live execution in the runbook lane when the assistant anchor is outside the visible window', () => {
  assert.equal(typeof ChatPanelTimelineArea, 'function')
  const html = renderToStaticMarkup(
    React.createElement(ChatPanelTimelineArea, baseProps({
      isStreaming: true,
      timelineBlocks: [makeRunbookBlock('run-hidden', 'turn-hidden', 1_000_000)],
      timelineBlockMeta: {
        assistantMessageTurnIds: [],
        runbookTurnIds: ['turn-hidden'],
        lastRunbookIndex: 0,
      },
      liveExecutionTurns: {
        'turn-hidden': {
          turnId: 'turn-hidden',
          status: 'active',
          createdAt: 1_000_000,
          updatedAt: 1_001_000,
          eventOrder: ['evt-hidden'],
          eventsById: {
            'evt-hidden': {
              id: 'evt-hidden',
              kind: 'tool_start',
              summary: 'list_directory',
              detail: '',
              activity: {
                id: 'evt-hidden',
                type: 'executing',
                toolName: 'list_directory',
                label: 'list_directory',
                createdAt: 1_000_000,
              },
            },
          },
        },
      },
      visibleTimelineLength: 1,
    })),
  )

  assert.match(html, /data-live-execution-stream-root="true"/)
  assert.doesNotMatch(html, /turn-runbook-turn-hidden/)
})

test('ChatPanelTimelineArea keeps a visible pending execution stream before the first curated event arrives', () => {
  assert.equal(typeof ChatPanelTimelineArea, 'function')
  const html = renderToStaticMarkup(
    React.createElement(ChatPanelTimelineArea, baseProps({
      isStreaming: true,
      timelineBlocks: [makeRunbookBlock('run-pending', 'turn-pending', 1_000_000)],
      liveExecutionTurns: {
        'turn-pending': {
          turnId: 'turn-pending',
          status: 'active',
          createdAt: 1_000_000,
          updatedAt: 1_001_000,
          eventOrder: ['evt-turn-start'],
          eventsById: {
            'evt-turn-start': {
              id: 'evt-turn-start',
              kind: 'transport',
              summary: 'Turn started',
              activity: {
                id: 'evt-turn-start',
                type: 'turn',
                eventKind: 'turn_started',
                label: 'Turn started',
                createdAt: 1_000_000,
              },
            },
          },
        },
      },
      visibleTimelineLength: 1,
    })),
  )

  assert.match(html, /data-live-execution-stream-root="true"/)
  assert.match(html, /Starting turn/)
  assert.match(html, /Starting turn/)
})

test('ChatPanelTimelineArea keeps the execution stream visible while streaming reasoning-only turns before answer text exists', () => {
  assert.equal(typeof ChatPanelTimelineArea, 'function')
  const html = renderToStaticMarkup(
    React.createElement(ChatPanelTimelineArea, baseProps({
      isStreaming: true,
      streamingMessage: {
        id: 'assistant-streaming',
        role: 'assistant',
        content: '',
        status: 'streaming',
        streamMeta: {
          turnId: 'turn-streaming',
          startedAt: 1_000_000,
        },
      },
      visibleTimelineLength: 1,
    })),
  )

  assert.match(html, /data-live-execution-stream-root="true"/)
  assert.match(html, /Starting turn/)
  assert.match(html, /Starting turn/)
})

test('ChatPanelTimelineArea binds a streaming assistant without turn metadata to the sole active compaction turn', () => {
  assert.equal(typeof ChatPanelTimelineArea, 'function')
  const html = renderToStaticMarkup(
    React.createElement(ChatPanelTimelineArea, baseProps({
      isStreaming: true,
      visibleTimelineLength: 1,
      timelineBlocks: [makeRunbookBlock('run-compaction', 'turn-compaction', 1_000_000)],
      streamingMessage: {
        id: 'assistant-compaction',
        role: 'assistant',
        content: '',
        status: 'streaming',
        streamMeta: {
          threadId: 'thread-compaction',
          startedAt: 1_000_000,
        },
      },
      liveExecutionTurns: {
        'turn-compaction': {
          turnId: 'turn-compaction',
          threadId: 'thread-compaction',
          status: 'active',
          createdAt: 1_000_000,
          updatedAt: 1_001_000,
          eventOrder: ['evt-compaction'],
          eventsById: {
            'evt-compaction': {
              id: 'evt-compaction',
              kind: 'compaction',
              status: 'active',
              activity: {
                id: 'evt-compaction',
                type: 'info',
                eventKind: 'context_compacted',
                status: 'running',
                label: 'Compacting context',
                createdAt: 1_000_000,
              },
            },
          },
        },
      },
    })),
  )

  assert.match(html, /Compacting context/)
  assert.doesNotMatch(html, /Starting turn/)
})

test('ChatPanelTimelineArea does not bind a streaming assistant without turn metadata to a compaction turn from another thread', () => {
  assert.equal(typeof ChatPanelTimelineArea, 'function')
  const html = renderToStaticMarkup(
    React.createElement(ChatPanelTimelineArea, baseProps({
      isStreaming: true,
      visibleTimelineLength: 1,
      timelineBlocks: [makeRunbookBlock('run-compaction-other-thread', 'turn-compaction-other-thread', 1_000_000)],
      streamingMessage: {
        id: 'assistant-compaction-other-thread',
        role: 'assistant',
        content: '',
        status: 'streaming',
        streamMeta: {
          threadId: 'thread-streaming',
          startedAt: 1_000_000,
        },
      },
      liveExecutionTurns: {
        'turn-compaction-other-thread': {
          turnId: 'turn-compaction-other-thread',
          threadId: 'thread-other',
          status: 'active',
          createdAt: 1_000_000,
          updatedAt: 1_001_000,
          eventOrder: ['evt-compaction-other-thread'],
          eventsById: {
            'evt-compaction-other-thread': {
              id: 'evt-compaction-other-thread',
              kind: 'compaction',
              status: 'active',
              activity: {
                id: 'evt-compaction-other-thread',
                type: 'info',
                eventKind: 'context_compacted',
                status: 'running',
                label: 'Compacting context',
                createdAt: 1_000_000,
              },
            },
          },
        },
      },
    })),
  )

  assert.match(html, /Starting turn/)
  // The other thread's turn shows its compaction in the header only; the streaming block shows none.
  const [compactionBlock, streamingBlock] = html.split('data-ui="live-execution-header-shell"').slice(1)
  // Counted as rendered text; the label's hover title repeats it for when it is truncated.
  assert.equal((compactionBlock.match(/>Compacting context</g) || []).length, 1)
  assert.match(streamingBlock, /Starting turn/)
  assert.doesNotMatch(streamingBlock, /Compacting context/)
})

test('ChatPanelTimelineArea respects the live execution rollout flag', () => {
  assert.equal(typeof ChatPanelTimelineArea, 'function')
  const html = renderToStaticMarkup(
    React.createElement(ChatPanelTimelineArea, baseProps({
      isStreaming: true,
      liveExecutionEnabled: false,
      timelineBlocks: [makeRunbookBlock('run-1', 'turn-1', 1_000_000)],
      liveExecutionTurns: {
        'turn-1': {
          turnId: 'turn-1',
          status: 'active',
          createdAt: 1_000_000,
          updatedAt: 1_001_000,
          eventOrder: ['evt-1'],
          eventsById: {
            'evt-1': {
              id: 'evt-1',
              kind: 'tool_progress',
              summary: 'Preparing 1 action...',
              detail: '',
            },
          },
        },
      },
      visibleTimelineLength: 1,
    })),
  )

  assert.doesNotMatch(html, /data-live-execution-stream-root="true"/)
})

test('ChatPanelTimelineArea renders runbook after turn completes', () => {
  assert.equal(typeof ChatPanelTimelineArea, 'function')
  const html = renderToStaticMarkup(
    React.createElement(ChatPanelTimelineArea, baseProps({
      isStreaming: false,
      timelineBlocks: [makeRunbookBlock('run-1', 'turn-1', 1_000_000)],
      visibleTimelineLength: 1,
    })),
  )

  assert.match(html, /turn-runbook-turn-1/)
})

test('ChatPanelTimelineArea keeps older runbooks visible during a new streaming turn', () => {
  assert.equal(typeof ChatPanelTimelineArea, 'function')
  const html = renderToStaticMarkup(
    React.createElement(ChatPanelTimelineArea, baseProps({
      isStreaming: true,
      timelineBlocks: [
        makeRunbookBlock('run-old', 'turn-old', 1_000_000),
        makeRunbookBlock('run-live', 'turn-live', 2_000_000),
      ],
      visibleTimelineLength: 2,
    })),
  )

  const matches = html.match(/turn-runbook-turn-/g) || []
  assert.equal(matches.length, 1)
})

test('ChatPanelTimelineArea keeps one live execution block above the streaming answer', () => {
  assert.equal(typeof ChatPanelTimelineArea, 'function')
  const html = renderToStaticMarkup(
    React.createElement(ChatPanelTimelineArea, baseProps({
      isStreaming: true,
      timelineBlocks: [makeRunbookBlock('run-live', 'turn-live', 2_000_000)],
      streamingMessage: {
        id: 'assistant-live',
        role: 'assistant',
        content: 'Working...',
        status: 'streaming',
        streamMeta: { turnId: 'turn-live', finalAnswerPhase: true },
      },
      liveExecutionTurns: {
        'turn-live': {
          turnId: 'turn-live',
          status: 'active',
          createdAt: 2_000_000,
          updatedAt: 2_001_000,
          eventOrder: ['evt-1'],
          eventsById: {
            'evt-1': {
              id: 'evt-1',
              kind: 'tool_start',
              summary: 'write_file',
              detail: '',
              activity: {
                id: 'evt-1',
                type: 'executing',
                toolName: 'write_file',
                label: 'write_file',
                createdAt: 2_000_000,
              },
            },
          },
        },
      },
      visibleTimelineLength: 1,
    })),
  )

  const matches = html.match(/data-live-execution-stream-root="true"/g) || []
  assert.equal(matches.length, 1)
  assert.doesNotMatch(html, /Thought Process/)
  assert.ok(html.indexOf('data-live-execution-stream-root="true"') < html.indexOf('Working...'))
})

test('ChatPanelTimelineArea keeps an anchored streaming answer before newer activity-only plan turns', () => {
  assert.equal(typeof ChatPanelTimelineArea, 'function')
  const streamingMessage = {
    id: 'assistant-direction',
    role: 'assistant',
    content: 'Direction ready for review.',
    status: 'streaming',
    streamMeta: { turnId: 'turn-direction', finalAnswerPhase: true },
  }
  const html = renderToStaticMarkup(
    React.createElement(ChatPanelTimelineArea, baseProps({
      isStreaming: true,
      timelineBlocks: [
        {
          kind: 'entry',
          id: 'entry-direction',
          entry: {
            kind: 'message',
            id: 'msg:assistant-direction',
            message: streamingMessage,
          },
        },
        makeRunbookBlock('run-direction', 'turn-direction', 1_000_000),
        makeRunbookBlock('run-plan-draft', 'turn-plan-draft', 2_000_000),
      ],
      timelineBlockMeta: {
        assistantMessageTurnIds: ['turn-direction'],
        runbookTurnIds: ['turn-direction', 'turn-plan-draft'],
        lastRunbookIndex: 2,
      },
      streamingMessage,
      liveExecutionTurns: {
        'turn-plan-draft': {
          turnId: 'turn-plan-draft',
          status: 'active',
          createdAt: 2_000_000,
          updatedAt: 2_001_000,
          eventOrder: ['evt-plan-draft'],
          eventsById: {
            'evt-plan-draft': {
              id: 'evt-plan-draft',
              kind: 'tool_start',
              summary: 'Updated plan draft',
              detail: '',
              activity: {
                id: 'evt-plan-draft',
                type: 'executing',
                toolName: 'plan_direction_update',
                label: 'Updated plan draft',
                createdAt: 2_000_000,
              },
            },
          },
        },
      },
      visibleTimelineLength: 3,
    })),
  )

  assert.equal((html.match(/Direction ready for review\./g) || []).length, 1)
  assert.ok(html.indexOf('Direction ready for review.') < html.indexOf('turn-plan-draft'))
})

test('ChatPanelTimelineArea does not render a finalized assistant message again from stale streaming state', () => {
  assert.equal(typeof ChatPanelTimelineArea, 'function')
  const finalizedMessage = {
    id: 'assistant-finalized',
    role: 'assistant',
    content: 'Final answer only.',
    status: 'done',
    streamMeta: { turnId: 'turn-finalized' },
  }
  const html = renderToStaticMarkup(
    React.createElement(ChatPanelTimelineArea, baseProps({
      timelineBlocks: [{
        kind: 'entry',
        id: 'entry-finalized',
        entry: {
          kind: 'message',
          id: 'msg:assistant-finalized',
          message: finalizedMessage,
        },
      }],
      streamingMessage: finalizedMessage,
      visibleTimelineLength: 1,
    })),
  )

  const matches = html.match(/Final answer only\./g) || []
  assert.equal(matches.length, 1)
})

test('ChatPanelTimelineArea does not render an orphan streaming file footer after turn completion', () => {
  assert.equal(typeof ChatPanelTimelineArea, 'function')
  const turnId = 'turn-stale-streaming-footer'
  const finalizedMessage = {
    id: 'assistant-stale-footer',
    role: 'assistant',
    content: 'Scientific calculator upgrade complete.',
    status: 'done',
    streamMeta: { turnId },
  }
  const runbookBlock = {
    ...makeRunbookBlock('run-stale-footer', turnId, 1_000_000),
    fileChanges: [{
      filePath: 'calculator.py',
      changeType: 'edit',
      addedLines: 2,
      removedLines: 2,
    }],
  }
  const html = renderToStaticMarkup(
    React.createElement(ChatPanelTimelineArea, baseProps({
      timelineBlocks: [
        {
          kind: 'entry',
          id: 'entry-stale-footer',
          entry: {
            kind: 'message',
            id: 'msg-stale-footer',
            message: finalizedMessage,
          },
        },
        runbookBlock,
      ],
      streamingMessage: finalizedMessage,
      liveExecutionTurns: {
        [turnId]: {
          turnId,
          status: 'done',
          createdAt: 1_000_000,
          updatedAt: 1_021_000,
          eventOrder: ['reasoning-stale-footer'],
          eventsById: {
            'reasoning-stale-footer': {
              id: 'reasoning-stale-footer',
              kind: 'reasoning',
              status: 'done',
              detail: 'Upgraded the calculator.',
            },
          },
        },
      },
      visibleTimelineLength: 2,
    })),
  )

  assert.equal((html.match(/data-turn-shell="true"/g) || []).length, 1)
  // The changed files show once, as the count in the execution header; the list lives in the Changes panel.
  assert.equal((html.match(/data-ui="turn-shell-files-hint"/g) || []).length, 1)
  const timelineBlockIndex = html.indexOf('data-chat-timeline-block=')
  const shellIndex = html.indexOf('data-turn-shell="true"')
  assert.ok(timelineBlockIndex >= 0)
  assert.ok(shellIndex > timelineBlockIndex)
  assert.doesNotMatch(html, /data-turn-header-dock-row="files"|turn-file-changes-/)
})

test('ChatPanelTimelineArea keeps the streaming footer visible while an active turn is still streaming file changes', () => {
  assert.equal(typeof ChatPanelTimelineArea, 'function')
  const turnId = 'turn-live-footer'
  const html = renderToStaticMarkup(
    React.createElement(ChatPanelTimelineArea, baseProps({
      isStreaming: true,
      timelineBlocks: [{
        ...makeRunbookBlock('run-live-footer', turnId, 1_000_000),
        fileChanges: [{
          filePath: 'calculator.py',
          changeType: 'edit',
          addedLines: 1,
          removedLines: 0,
        }],
      }],
      streamingMessage: {
        id: 'assistant-live-footer',
        role: 'assistant',
        content: '',
        status: 'streaming',
        streamMeta: { turnId },
      },
      liveExecutionTurns: {
        [turnId]: {
          turnId,
          status: 'active',
          createdAt: 1_000_000,
          updatedAt: 1_001_000,
          eventOrder: ['evt-live-footer'],
          eventsById: {
            'evt-live-footer': {
              id: 'evt-live-footer',
              kind: 'tool_start',
              summary: 'edit_file',
              detail: '',
              activity: {
                id: 'evt-live-footer',
                type: 'executing',
                toolName: 'edit_file',
                label: 'edit_file',
                createdAt: 1_000_000,
              },
            },
          },
        },
      },
      visibleTimelineLength: 1,
    })),
  )

  assert.match(html, /data-turn-shell="true"/)
  assert.match(html, /data-ui="turn-shell-files-hint"[^>]*>.*1 file/)
  assert.doesNotMatch(html, /data-turn-header-dock-row="files"|turn-file-changes-/)
})

test('ChatPanelTimelineArea streaming shell keeps execution above answer and files below', () => {
  assert.equal(typeof ChatPanelTimelineArea, 'function')
  const turnId = 'turn-stream-shell-order'
  const html = renderToStaticMarkup(
    React.createElement(ChatPanelTimelineArea, baseProps({
      isStreaming: true,
      timelineBlocks: [{
        ...makeRunbookBlock('run-stream-shell-order', turnId, 1_000_000),
        fileChanges: [{
          filePath: 'streamed.js',
          changeType: 'edit',
          addedLines: 3,
          removedLines: 1,
        }],
      }],
      streamingMessage: {
        id: 'assistant-stream-shell-order',
        role: 'assistant',
        content: 'Working on the streamed edit...',
        status: 'streaming',
        streamMeta: { turnId, finalAnswerPhase: true },
      },
      liveExecutionTurns: {
        [turnId]: {
          turnId,
          status: 'active',
          createdAt: 1_000_000,
          updatedAt: 1_001_000,
          eventOrder: ['evt-stream-shell'],
          eventsById: {
            'evt-stream-shell': {
              id: 'evt-stream-shell',
              kind: 'tool_start',
              summary: 'edit_file',
              detail: '',
              activity: {
                id: 'evt-stream-shell',
                type: 'executing',
                toolName: 'edit_file',
                label: 'edit_file',
                createdAt: 1_000_000,
              },
            },
          },
        },
      },
      visibleTimelineLength: 1,
    })),
  )

  const executionSlot = html.indexOf('data-turn-shell-slot="execution"')
  const answerSlot = html.indexOf('data-turn-shell-slot="answer"')
  const answerText = html.indexOf('Working on the streamed edit...')
  const filesHint = html.indexOf('data-ui="turn-shell-files-hint"')
  assert.ok(executionSlot >= 0)
  assert.ok(answerSlot > executionSlot)
  assert.ok(answerText > executionSlot)
  // The changed-files count rides in the execution header, above the answer.
  assert.ok(filesHint > executionSlot && filesHint < answerSlot)
  assert.doesNotMatch(html, /data-turn-shell-slot="files"|data-turn-header-dock-row="files"/)
})

test('ChatPanelTimelineArea renders historical reasoning inside the execution stream instead of a separate panel', () => {
  assert.equal(typeof ChatPanelTimelineArea, 'function')
  const html = renderToStaticMarkup(
    React.createElement(ChatPanelTimelineArea, baseProps({
      timelineBlocks: [{
        kind: 'entry',
        entry: {
          id: 'msg-1',
          kind: 'message',
          message: {
            id: 'assistant-1',
            role: 'assistant',
            content: 'Done.',
            status: 'done',
            reasoning: 'first step\n\n---\n\nsecond step',
            reasoningDone: true,
            streamMeta: { turnId: 'turn-history' },
          },
        },
      }],
      liveExecutionTurns: {
        'turn-history': {
          turnId: 'turn-history',
          status: 'done',
          createdAt: 1_000_000,
          updatedAt: 1_001_000,
          eventOrder: ['reasoning:1', 'reasoning:2'],
          eventsById: {
            'reasoning:1': {
              id: 'reasoning:1',
              kind: 'reasoning',
              status: 'done',
              detail: 'first step',
            },
            'reasoning:2': {
              id: 'reasoning:2',
              kind: 'reasoning',
              status: 'done',
              detail: 'second step',
            },
          },
        },
      },
      visibleTimelineLength: 1,
    })),
  )

  assert.match(html, /data-live-execution-stream-root="true"/)
  assert.doesNotMatch(html, /Thought Process/)
})

test('ChatPanelTimelineArea hides the empty streaming assistant bubble but keeps the execution stream visible before output arrives', () => {
  assert.equal(typeof ChatPanelTimelineArea, 'function')
  const html = renderToStaticMarkup(
    React.createElement(ChatPanelTimelineArea, baseProps({
      isStreaming: true,
      visibleTimelineLength: 0,
      streamingMessage: {
        id: 'assistant-empty',
        role: 'assistant',
        content: '',
        status: 'streaming',
        streamMeta: { turnId: 'turn-empty' },
      },
    })),
  )

  assert.doesNotMatch(html, /prose-chat/)
  assert.match(html, /data-live-execution-stream-root="true"/)
  assert.match(html, /Starting turn/)
})

test('ChatPanelTimelineArea renders the execution stream above the completed assistant message for the same turn', () => {
  assert.equal(typeof ChatPanelTimelineArea, 'function')
  const html = renderToStaticMarkup(
    React.createElement(ChatPanelTimelineArea, baseProps({
      timelineBlocks: [
        {
          kind: 'entry',
          entry: {
            id: 'msg-1',
            kind: 'message',
            message: {
              id: 'assistant-1',
              role: 'assistant',
              content: 'Done - created schema.sql',
              status: 'done',
              streamMeta: { turnId: 'turn-order' },
            },
          },
        },
        makeRunbookBlock('run-order', 'turn-order', 1_000_000),
      ],
      liveExecutionTurns: {
        'turn-order': {
          turnId: 'turn-order',
          status: 'done',
          createdAt: 1_000_000,
          updatedAt: 1_001_000,
          eventOrder: ['evt-1'],
          eventsById: {
            'evt-1': {
              id: 'evt-1',
              kind: 'tool_start',
              activity: {
                id: 'evt-1',
                type: 'executing',
                toolName: 'write_file',
                label: 'write_file',
                createdAt: 1_000_000,
              },
            },
          },
        },
      },
      visibleTimelineLength: 2,
    })),
  )

  const streamIndex = html.indexOf('data-live-execution-stream-root="true"')
  const messageIndex = html.indexOf('data-final-answer-document="true"')
  assert.ok(streamIndex >= 0)
  assert.ok(messageIndex >= 0)
  assert.ok(streamIndex < messageIndex)
  assert.match(html, /Done - created/)
  assert.match(html, /schema\.sql/)
  const matches = html.match(/data-live-execution-stream-root="true"/g) || []
  assert.equal(matches.length, 1)
})

test('ChatPanelTimelineArea places execution above the answer and files below it', () => {
  assert.equal(typeof ChatPanelTimelineArea, 'function')
  const turnId = 'turn-header-dock'
  const html = renderToStaticMarkup(
    React.createElement(ChatPanelTimelineArea, baseProps({
      timelineBlocks: [
        {
          kind: 'entry',
          id: 'assistant-header-dock',
          entry: {
            kind: 'message',
            id: 'assistant-header-dock',
            message: {
              id: 'assistant-header-dock',
              role: 'assistant',
              content: 'Acceptance recheck passed.',
              status: 'done',
              streamMeta: { turnId },
            },
          },
        },
        {
          ...makeRunbookBlock('run-header-dock', turnId, 1_000_000),
          fileChanges: [{
            filePath: 'addom-execution-acceptance.tmp',
            changeType: 'delete',
            addedLines: 0,
            removedLines: 1,
          }],
        },
      ],
      liveExecutionTurns: {
        [turnId]: {
          turnId,
          status: 'done',
          createdAt: 1_000_000,
          updatedAt: 1_021_000,
          eventOrder: ['reasoning-header-dock'],
          eventsById: {
            'reasoning-header-dock': {
              id: 'reasoning-header-dock',
              kind: 'reasoning',
              status: 'done',
              detail: 'Verified the acceptance flow.',
            },
          },
        },
      },
      visibleTimelineLength: 2,
    })),
  )

  const executionIndex = html.indexOf('data-turn-header-dock-row="execution"')
  const filesIndex = html.indexOf('data-ui="turn-shell-files-hint"')
  const messageIndex = html.indexOf('Acceptance recheck passed.')
  const answerSlotIndex = html.indexOf('data-turn-shell-slot="answer"')
  const executionSlotIndex = html.indexOf('data-turn-shell-slot="execution"')
  assert.ok(messageIndex >= 0)
  assert.ok(executionIndex >= 0)
  assert.ok(filesIndex > executionIndex)
  assert.ok(executionSlotIndex < answerSlotIndex)
  assert.ok(filesIndex < answerSlotIndex)
  assert.ok(executionIndex < messageIndex)
  assert.doesNotMatch(html, /data-turn-shell-slot="files"/)
  assert.equal((html.match(/data-turn-shell="true"/g) || []).length, 1)
  assert.doesNotMatch(html, /data-turn-header-dock="start"|data-turn-header-dock="end"/)
  assert.doesNotMatch(html, /data-turn-header-dock-joined="true"/)
  assert.match(html, /data-turn-boundary="spaced"/)
})

test('ChatPanelTimelineArea moves a legacy preceding runbook into the same turn shell', () => {
  assert.equal(typeof ChatPanelTimelineArea, 'function')
  const turnId = 'turn-header-dock-legacy'
  const runbookBlock = {
    ...makeRunbookBlock('run-header-dock-legacy', turnId, 1_000_000),
    fileChanges: [{
      filePath: 'legacy.tmp',
      changeType: 'delete',
      addedLines: 0,
      removedLines: 1,
    }],
  }
  const messageBlock = {
    kind: 'entry',
    id: 'assistant-header-dock-legacy',
    entry: {
      kind: 'message',
      id: 'assistant-header-dock-legacy',
      message: {
        id: 'assistant-header-dock-legacy',
        role: 'assistant',
        content: 'Legacy final answer.',
        status: 'done',
        streamMeta: { turnId },
      },
    },
  }
  const html = renderToStaticMarkup(
    React.createElement(ChatPanelTimelineArea, baseProps({
      timelineBlocks: [runbookBlock, messageBlock],
      liveExecutionTurns: {
        [turnId]: {
          turnId,
          status: 'done',
          createdAt: 1_000_000,
          updatedAt: 1_021_000,
          eventOrder: ['reasoning-header-dock-legacy'],
          eventsById: {
            'reasoning-header-dock-legacy': {
              id: 'reasoning-header-dock-legacy',
              kind: 'reasoning',
              status: 'done',
              detail: 'Verified legacy ordering.',
            },
          },
        },
      },
      visibleTimelineLength: 2,
    })),
  )

  const messageIndex = html.indexOf('Legacy final answer.')
  const shellIndex = html.indexOf('data-turn-shell="true"')
  const executionIndex = html.indexOf('data-turn-header-dock-row="execution"')
  const filesIndex = html.indexOf('data-ui="turn-shell-files-hint"')
  assert.ok(messageIndex >= 0)
  assert.ok(shellIndex >= 0)
  assert.ok(executionIndex > shellIndex)
  assert.ok(executionIndex < messageIndex)
  assert.ok(filesIndex > executionIndex && filesIndex < messageIndex)
})

test('ChatPanelTimelineArea keeps assistant commentary in the execution stream and out of the conclusion bubble', () => {
  openTurn('turn-commentary-surface')
  assert.equal(typeof ChatPanelTimelineArea, 'function')
  const commentary = 'I will inspect the workspace first.'
  const html = renderToStaticMarkup(
    React.createElement(ChatPanelTimelineArea, baseProps({
      timelineBlocks: [{
        kind: 'entry',
        entry: {
          id: 'msg-commentary-surface',
          kind: 'message',
          message: {
            id: 'assistant-commentary-surface',
            role: 'assistant',
            content: 'Conclusion: the files are now in sync.',
            reasoning: commentary,
            reasoningDone: true,
            status: 'done',
            streamMeta: { turnId: 'turn-commentary-surface' },
          },
        },
      }],
      liveExecutionTurns: {
        'turn-commentary-surface': {
          turnId: 'turn-commentary-surface',
          status: 'done',
          createdAt: 1_000_000,
          updatedAt: 1_001_000,
          itemOrder: ['reasoning:execution_commentary:turn-commentary-surface:1'],
          sessionsById: {},
          reasoningById: {
            'execution_commentary:turn-commentary-surface:1': {
              id: 'execution_commentary:turn-commentary-surface:1', role: 'commentary', status: 'done', detail: commentary,
            },
          },
        },
      },
      visibleTimelineLength: 1,
    })),
  )

  const commentaryMatches = html.match(/I will inspect the workspace first\./g) || []
  assert.equal(commentaryMatches.length, 1)
  const streamIndex = html.indexOf('data-live-execution-stream-root="true"')
  const commentaryIndex = html.indexOf(commentary)
  const conclusionIndex = html.indexOf('Conclusion: the files are now in sync.')
  assert.ok(streamIndex >= 0)
  assert.ok(commentaryIndex > streamIndex)
  assert.ok(commentaryIndex < conclusionIndex)
})

test('ChatPanelTimelineArea hides stale token-only reasoning placeholders from the execution stream', () => {
  assert.equal(typeof ChatPanelTimelineArea, 'function')
  const html = renderToStaticMarkup(
    React.createElement(ChatPanelTimelineArea, baseProps({
      timelineBlocks: [{
        kind: 'entry',
        entry: {
          id: 'msg-token-only-reasoning',
          kind: 'message',
          message: {
            id: 'assistant-token-only-reasoning',
            role: 'assistant',
            content: 'Final answer after hidden reasoning.',
            reasoning: '',
            reasoningDone: true,
            status: 'done',
            streamMeta: { turnId: 'turn-token-only-reasoning' },
          },
        },
      }],
      liveExecutionTurns: {
        'turn-token-only-reasoning': {
          turnId: 'turn-token-only-reasoning',
          status: 'done',
          createdAt: 1_000_000,
          updatedAt: 1_001_000,
          eventOrder: ['reasoning-token-only'],
          eventsById: {
            'reasoning-token-only': {
              id: 'reasoning-token-only',
              kind: 'reasoning',
              status: 'done',
              detail: 'reasoning tokens: 82',
              activity: {
                id: 'reasoning_done:turn-token-only-reasoning',
                type: 'reasoning',
                eventKind: 'reasoning_done',
                label: 'Reasoning summary captured',
                detail: 'reasoning tokens: 82',
                createdAt: 1_000_100,
              },
            },
          },
        },
      },
      visibleTimelineLength: 1,
    })),
  )

  assert.match(html, /data-live-execution-stream-root="true"/)
  assert.match(html, />Completed</)
  assert.match(html, />1s</)
  assert.doesNotMatch(html, /reasoning tokens: 82/)
  assert.match(html, /Final answer after hidden reasoning\./)
})

test('a turn stopped by the provider after some steps can go on from them', () => {
  const render = (providerErrorCode) => {
    const mapped = mapTimelineFromPersistedEvents([
      { eventId: 1, turnId: 'work', kind: 'turn_started', createdAt: 1000, meta: {} },
      { eventId: 2, turnId: 'work', kind: 'user_message', createdAt: 1010, content: 'Read the notes' },
      { eventId: 3, turnId: 'work', kind: 'tool_result', createdAt: 1030, content: 'Notes', meta: { stepId: 'read', toolName: 'read_file', toolInput: { path: 'notes.md' } } },
      { eventId: 4, turnId: 'work', kind: 'chat_error', createdAt: 2000, content: 'Stopped', meta: { providerErrorCode } },
    ])
    return renderToStaticMarkup(React.createElement(ChatPanelTimelineArea, baseProps({
      timelineBlocks: buildTimelineBlocks(mapped.timeline), liveExecutionTurns: mapped.liveExecution.turnsById,
      visibleTimelineLength: mapped.timeline.length, onRetryMessage: () => {}, onContinueInterruptedTurn: () => {},
    })))
  }
  for (const code of ['account_plan_limit', 'connection_closed', 'provider_down']) assert.match(render(code), /Continue in composer</, code)
  assert.doesNotMatch(render('key_rejected'), /Continue in composer</)
})
