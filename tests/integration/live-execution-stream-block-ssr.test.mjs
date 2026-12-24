import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

let LiveExecutionStreamBlock = null
let openTurn = () => {}

before(async () => {
  const { initializeRendererI18n } = await ssrLoadRendererModule('/i18n/init.mjs')
  await initializeRendererI18n({ uiLocale: 'en' })
  const mod = await ssrLoadRendererModule('/components/chat/LiveExecutionStreamBlock.jsx')
  LiveExecutionStreamBlock = mod?.default || null
  // Settled turns start collapsed and mount their rows only when opened, as a user opens them.
  const { rememberDisclosure } = await ssrLoadRendererModule('/components/chat/timeline-disclosure-memory.mjs')
  openTurn = (turnId) => rememberDisclosure(`execution-stream:${turnId}`, true)
})

after(async () => {
  await closeViteSsrLoader()
})

test('canonical command sessions render as one collapsed calm row', () => {
  const html = renderToStaticMarkup(
    React.createElement(LiveExecutionStreamBlock, {
      isLiveTurn: true,
      turn: {
        turnId: 'turn-canonical-command',
        status: 'active',
        createdAt: 100,
        updatedAt: 200,
        itemOrder: ['tool:command-1'],
        sessionsById: {
          'command-1': {
            id: 'command-1',
            toolKind: 'command',
            state: 'failed',
            inputDetail: 'npm test',
            detail: 'exit 1',
            outputs: [{ eventId: 'out-1', stream: 'stderr', detail: 'test failed' }],
          },
        },
        reasoningById: {},
      },
    }),
  )

  assert.match(html, /Working…/)
  assert.match(html, /chat-typo-exec-row-verb[^"]*text-text-tertiary[^"]*">Failed</)
  assert.match(html, /chat-typo-exec-row-identity[^"]*text-text-subtle[^"]*">npm test</)
  assert.match(html, /aria-expanded="false"/)
  assert.match(html, /data-ui="execution-evidence-row"[\s\S]*<button[^>]*class="[^"]*\bpx-2\b/)
  assert.match(html, /Failed/)
  assert.match(html, /data-status-mark="×"[^>]*><svg[^>]*data-icon="x"/)
  assert.doesNotMatch(html, /test failed/)
  assert.doesNotMatch(html, /Execution Stream/)
  assert.doesNotMatch(html, /event/)
})

test('a collapsed completed turn counts its actions without recovered failures or empty reasoning rows', () => {
  const sessions = [
    { id: 'edit-failed', toolKind: 'file_edit', state: 'failed', inputDetail: 'src/math.js', detail: 'Patch did not match' },
    { id: 'edit-retry', toolKind: 'file_edit', state: 'succeeded', inputDetail: 'src/math.js', detail: 'Updated' },
    { id: 'test', toolKind: 'command', state: 'succeeded', inputDetail: 'npm test', outputs: [{ stream: 'stdout', detail: 'All tests passed' }] },
  ]
  const html = renderToStaticMarkup(React.createElement(LiveExecutionStreamBlock, {
    isLiveTurn: false,
    turn: {
      turnId: 'completed-actions', status: 'done', createdAt: 100, completedAt: 200,
      itemOrder: [...sessions.map((session) => `tool:${session.id}`), 'reasoning:empty'],
      sessionsById: Object.fromEntries(sessions.map((session) => [session.id, session])),
      reasoningById: { empty: { id: 'empty', role: 'reasoning', detail: ' \n ' } },
    },
  }))
  assert.match(html, /data-ui="execution-collapsed-summary"[^>]*>Edited 1 file · Ran a command</)
  assert.match(html, /class="sr-only">Show execution details</)
  assert.doesNotMatch(html, /data-ui="execution-reasoning"/)
})

test('collapsed failure mark is an accessible noninteractive status', () => {
  openTurn('accessible-collapsed-failure')
  const html = renderToStaticMarkup(React.createElement(LiveExecutionStreamBlock, {
    isLiveTurn: false,
    turn: {
      turnId: 'accessible-collapsed-failure', status: 'done',
      itemOrder: ['tool:failed-read', 'tool:successful-write'],
      sessionsById: {
        'failed-read': { id: 'failed-read', toolKind: 'file_read', state: 'failed', inputDetail: 'missing.txt', failureReasonCode: 'permission_denied' },
        'successful-write': { id: 'successful-write', toolKind: 'file_write', state: 'succeeded', inputDetail: 'created.txt' },
      },
      reasoningById: {},
    },
  }))
  const status = html.match(/<span[^>]*data-status-mark="×"[^>]*aria-label="Failed"[^>]*>/)?.[0]
  assert.ok(status)
  assert.match(status, /role="img"/)
  assert.doesNotMatch(status, /button|hover:|rounded/)
})

test('a live turn with no steps yet is its header alone with a waiting bar, and comes out of the prompt', () => {
  const render = (props) => renderToStaticMarkup(React.createElement(LiveExecutionStreamBlock, props))
  const waiting = render({ isLiveTurn: true, turn: { turnId: 'waiting', status: 'active', itemOrder: [], sessionsById: {}, reasoningById: {} } })
  assert.match(waiting, /data-ui="live-execution-wait-bar"[^>]*aria-hidden="true"/)
  assert.match(waiting, /<section[^>]*class="[^"]*\baddom-turn-enter\b/)
  // No open body under the header: the empty strip is gone.
  assert.doesNotMatch(waiting, /addom-stream-body-enter/)
  assert.match(waiting, /id="live-execution-turn-panel-waiting" class="hidden" hidden=""/)

  const firstStep = render({ isLiveTurn: true, turn: { turnId: 'first-step', status: 'active', itemOrder: ['tool:read'],
    sessionsById: { read: { id: 'read', toolKind: 'file_read', state: 'succeeded', inputDetail: 'a.txt' } }, reasoningById: {} } })
  assert.doesNotMatch(firstStep, /live-execution-wait-bar/)
  assert.match(firstStep, /addom-stream-body-enter/)
  assert.match(firstStep, /data-ui="canonical-execution-stream" data-live="true"/)
  // A turn opened mid-run, with steps already there, does not slide in.
  assert.doesNotMatch(firstStep, /addom-turn-enter/)

  const settled = render({ isLiveTurn: false, turn: { turnId: 'settled', status: 'done', itemOrder: ['tool:read'],
    sessionsById: { read: { id: 'read', toolKind: 'file_read', state: 'succeeded', inputDetail: 'a.txt' } }, reasoningById: {} } })
  assert.doesNotMatch(settled, /live-execution-wait-bar|addom-turn-enter|addom-stream-body-enter|data-live=/)
})

test('command evidence has a visible disclosure chevron before hover', () => {
  const html = renderToStaticMarkup(React.createElement(LiveExecutionStreamBlock, {
    isLiveTurn: true,
    turn: { turnId: 'visible-command-output', status: 'active',
      itemOrder: ['tool:test'], sessionsById: { test: {
        id: 'test', toolKind: 'command', state: 'succeeded', inputDetail: 'npm test',
        outputs: [{ stream: 'stdout', detail: 'All tests passed' }],
      } }, reasoningById: {} },
  }))
  const chevron = html.match(/<span[^>]*data-ui="execution-evidence-chevron"[^>]*>/)?.[0]
  assert.ok(chevron)
  assert.doesNotMatch(chevron, /opacity-0/)
})

test('a completed turn with an unrecovered command failure leads with the specific issue once', () => {
  const failed = { id: 'test-failed', toolKind: 'command', state: 'failed', inputDetail: 'npm test', detail: 'exit 1' }
  const render = sessions => renderToStaticMarkup(React.createElement(LiveExecutionStreamBlock, {
    isLiveTurn: false,
    turn: { turnId: 'failed-command-outcome', status: 'done',
      itemOrder: sessions.map(session => `tool:${session.id}`),
      sessionsById: Object.fromEntries(sessions.map(session => [session.id, session])), reasoningById: {} },
  }))
  const failedHtml = render([failed])
  assert.match(failedHtml, />Completed</)
  assert.match(failedHtml, /data-ui="execution-failure-summary"[^>]*>1 command failed</)
  assert.doesNotMatch(failedHtml, /failed attempt/)
  const retriedHtml = render([failed, { ...failed, id: 'test-retry', state: 'succeeded' }])
  assert.match(retriedHtml, />Completed</)
  assert.doesNotMatch(retriedHtml, /data-ui="execution-failure-summary"/)
  assert.doesNotMatch(retriedHtml, /failed attempt/)
  assert.match(render([{ ...failed, id: 'earlier-success', state: 'succeeded' }, failed]), /data-ui="execution-failure-summary"/)
  assert.doesNotMatch(render([{ ...failed, statusMark: '–', denyReason: 'user_denied' }]), /data-ui="execution-failure-summary"/)
  const delegation = (id, state, failureReasonCode = '') => ({ id, toolKind: 'agent', toolName: 'delegate_tasks', state, failureReasonCode, inputDetail: `task ${id}` })
  const corrected = render([delegation('refused', 'failed', 'schema_rejected'), delegation('retried', 'succeeded')])
  assert.doesNotMatch(corrected, /data-ui="execution-failure-summary"/, 'a refused delegation the model retried is not an error')
  assert.match(render([delegation('refused', 'failed', 'schema_rejected')]), /data-ui="execution-failure-summary"/)
  // The status reads the same tool steps as the header; agent groups replace the delegation step in streamItems.
  assert.match(fs.readFileSync(new URL('../../src/renderer/components/chat/LiveExecutionStreamBlock.jsx', import.meta.url), 'utf8'),
    /summarizeExecutionHeader\(\{ items: canonicalItems,/)
})

test('collapsed patch group and completed header share the structural recovery decision', () => {
  openTurn('patch-recovery-group')
  const patch = '*** Delete File: src/gone.js'
  const targetInput = {
    targetPaths: ['src/gone.js'],
    targetOperations: [{ operation: 'delete', path: 'src/gone.js' }],
    targetPathsTruncated: false,
  }
  const failed = { id: 'patch-failed', toolKind: 'file_edit', toolName: 'apply_patch', state: 'failed',
    failureClass: 'PATCH_FAILED', toolInput: { patch }, inputDetail: 'src/gone.js' }
  const retry = { id: 'patch-retry', toolKind: 'file_edit', toolName: 'workspace_apply_patch', state: 'succeeded',
    toolInput: { ...targetInput }, inputDetail: 'src/gone.js' }
  const render = (sessions) => renderToStaticMarkup(React.createElement(LiveExecutionStreamBlock, {
    isLiveTurn: false,
    turn: { turnId: 'patch-recovery-group', status: 'done',
      itemOrder: sessions.map(({ id }) => `tool:${id}`),
      sessionsById: Object.fromEntries(sessions.map((session) => [session.id, session])), reasoningById: {} },
  }))
  const recovered = render([failed, retry])
  assert.match(recovered, />Completed</)
  assert.doesNotMatch(recovered, /data-ui="execution-failure-summary"/)
  const group = recovered.match(/<div data-ui="execution-group"[\s\S]*?<\/div>/)?.[0]
  assert.ok(group)
  assert.doesNotMatch(group, /aria-label="Failed"/)

  const unresolved = render([failed, { ...retry, toolInput: { ...targetInput, targetPathsTruncated: true } }])
  assert.match(unresolved, /data-ui="execution-failure-summary"/)
  const failedGroup = unresolved.match(/<div data-ui="execution-group"[\s\S]*?<\/div>/)?.[0]
  assert.match(failedGroup || '', /aria-label="Failed"/)
})

test('canonical commentary renders normalized markdown instead of tokenized bold fragments', () => {
  const html = renderToStaticMarkup(
    React.createElement(LiveExecutionStreamBlock, {
      isLiveTurn: true,
      turn: {
        turnId: 'turn-canonical-commentary',
        status: 'active',
        createdAt: 100,
        updatedAt: 200,
        itemOrder: ['reasoning:execution_commentary:turn-canonical-commentary:1'],
        sessionsById: {},
        reasoningById: {
          'execution_commentary:turn-canonical-commentary:1': {
            id: 'execution_commentary:turn-canonical-commentary:1',
            role: 'commentary',
            detail: 'Rendering check passed.\n\n**Rendering\n check\n passed\n**',
          },
        },
      },
    }),
  )

  assert.match(html, /data-ui="execution-commentary"/)
  assert.match(html, /prose-chat/)
  assert.match(html, /Rendering check passed/)
  assert.doesNotMatch(html, />\*\*</)
  assert.doesNotMatch(html, />\.<\/strong>/)
})

test('canonical commentary coalesces legacy persisted token rows into one markdown row', () => {
  const html = renderToStaticMarkup(
    React.createElement(LiveExecutionStreamBlock, {
      isLiveTurn: true,
      turn: {
        turnId: 'turn-legacy-token-rows',
        status: 'active',
        createdAt: 100,
        updatedAt: 200,
        itemOrder: [
          'reasoning:execution_commentary:turn-legacy-token-rows',
          'reasoning:persisted:40691:commentary',
          'reasoning:persisted:40692:commentary',
          'reasoning:persisted:40693:commentary',
          'reasoning:persisted:40694:commentary',
          'reasoning:persisted:40695:commentary',
        ],
        sessionsById: {},
        reasoningById: {
          'execution_commentary:turn-legacy-token-rows': {
            id: 'execution_commentary:turn-legacy-token-rows',
            role: 'commentary',
            detail: 'Rendering check passed.',
          },
          'persisted:40691:commentary': { id: 'persisted:40691:commentary', role: 'commentary', detail: '**' },
          'persisted:40692:commentary': { id: 'persisted:40692:commentary', role: 'commentary', detail: 'Rendering' },
          'persisted:40693:commentary': { id: 'persisted:40693:commentary', role: 'commentary', detail: ' check' },
          'persisted:40694:commentary': { id: 'persisted:40694:commentary', role: 'commentary', detail: ' passed' },
          'persisted:40695:commentary': { id: 'persisted:40695:commentary', role: 'commentary', detail: '.**' },
        },
      },
    }),
  )

  assert.equal((html.match(/data-ui="execution-commentary"/g) || []).length, 1)
  assert.match(html, /<strong[^>]*>Rendering check passed\.<\/strong>/)
  assert.doesNotMatch(html, />\*\*</)
})

test('settled canonical reasoning collapses to Reasoned rows', () => {
  openTurn('turn-settled-thought')
  const html = renderToStaticMarkup(
    React.createElement(LiveExecutionStreamBlock, {
      isLiveTurn: false,
      turn: {
        turnId: 'turn-settled-thought',
        status: 'done',
        createdAt: 100,
        updatedAt: 200,
        itemOrder: ['reasoning:execution_reasoning:turn-settled-thought:1'],
        sessionsById: {},
        reasoningById: {
          'execution_reasoning:turn-settled-thought:1': {
            id: 'execution_reasoning:turn-settled-thought:1',
            role: 'reasoning',
            detail: 'All 12 tests pass. Preparing a concise summary.',
          },
        },
      },
    }),
  )

  assert.match(html, /data-thought-collapsed="true"/)
  assert.match(html, />Reasoned</)
  assert.doesNotMatch(html, /briefly/)
  assert.doesNotMatch(html, /Preparing a concise summary/)
})

test('LiveExecutionStreamBlock SSR collapses long completed reasoning into Reasoned rows', () => {
  openTurn('turn-ssr-long-reasoning')
  assert.ok(LiveExecutionStreamBlock)
  const html = renderToStaticMarkup(
    React.createElement(LiveExecutionStreamBlock, {
      isLiveTurn: false,
      turn: {
        turnId: 'turn-ssr-long-reasoning',
        status: 'done',
        createdAt: 100,
        updatedAt: 200,
        itemOrder: ['reasoning:execution_reasoning:turn-ssr-long-reasoning'],
        sessionsById: {},
        reasoningById: {
          'execution_reasoning:turn-ssr-long-reasoning': {
            id: 'execution_reasoning:turn-ssr-long-reasoning',
            role: 'reasoning',
            detail: [
              'We are in a Windows environment and the user asked to create a calculator with UI.',
              'The execution state is advisory-only, so tools are unavailable and we cannot write files.',
              'We can still explain the approach, compare frameworks, and provide code as plain text.',
              'The final response should stay concise and avoid implying code execution.',
              'This trailing sentence should stay hidden behind the completed-state collapse control.',
            ].join('\n\n'),
          },
        },
      },
    }),
  )

  assert.match(html, /data-thought-collapsed="true"/)
  assert.match(html, />Reasoned</)
  assert.doesNotMatch(html, /briefly/)
  assert.doesNotMatch(html, /trailing sentence should stay hidden/)
  assert.doesNotMatch(html, /Windows environment/)
})

test('a pending "Launch N agents?" question reads as waiting for the user, like an approval', () => {
  const source = fs.readFileSync(new URL('../../src/renderer/components/chat/LiveExecutionStreamBlock.jsx', import.meta.url), 'utf8')
  assert.match(source, /threadHasFanoutDecision\(state, turn\?\.threadId\)/)
  assert.match(source, /decisionPending \|\| fanoutPending/)
  const activity = fs.readFileSync(new URL('../../src/renderer/components/workspace/useWorkspaceThreadActivity.js', import.meta.url), 'utf8')
  assert.match(activity, /threadIdsWaitingOnDecision\(\{/)
})

test('a collapsed settled turn mounts no rows until it is opened', () => {
  const turn = {
    turnId: 'turn-collapsed-unmounted', status: 'done',
    itemOrder: ['tool:read'],
    sessionsById: { read: { id: 'read', toolKind: 'file_read', state: 'succeeded', inputDetail: 'collapsed-body-marker.txt' } },
    reasoningById: {},
  }
  const render = () => renderToStaticMarkup(React.createElement(LiveExecutionStreamBlock, { isLiveTurn: false, turn }))
  const collapsed = render()
  assert.match(collapsed, /id="live-execution-turn-panel-turn-collapsed-unmounted"[^>]*hidden=""[^>]*><\/div>/)
  assert.doesNotMatch(collapsed, /collapsed-body-marker\.txt/)
  openTurn('turn-collapsed-unmounted')
  assert.match(render(), /collapsed-body-marker\.txt/)
})

test('LiveExecutionStreamBlock SSR renders distinct file_outline rows, ranged/symbol read qualifiers, and disambiguated index paths', () => {
  const turn = {
    turnId: 'turn-u2-u3-ssr',
    status: 'active',
    itemOrder: ['tool:outline', 'tool:range', 'tool:sym', 'tool:idx1', 'tool:idx2'],
    sessionsById: {
      outline: {
        id: 'outline',
        toolKind: 'file_outline',
        toolName: 'file_outline',
        state: 'succeeded',
        inputDetail: 'src/rules.ts',
        toolInput: { path: 'src/rules.ts' },
      },
      range: {
        id: 'range',
        toolKind: 'file_read',
        toolName: 'read_file',
        state: 'succeeded',
        inputDetail: 'test/cli.test.ts',
        toolInput: { path: 'test/cli.test.ts', start_line: 1, end_line: 225 },
      },
      sym: {
        id: 'sym',
        toolKind: 'file_read',
        toolName: 'read_file',
        state: 'succeeded',
        inputDetail: 'packages/core/src/event-store.ts',
        toolInput: { path: 'packages/core/src/event-store.ts', symbol: 'SqliteEventStore' },
      },
      idx1: {
        id: 'idx1',
        toolKind: 'file_read',
        toolName: 'read_file',
        state: 'succeeded',
        inputDetail: 'packages/core/src/index.ts',
        toolInput: { path: 'packages/core/src/index.ts' },
      },
      idx2: {
        id: 'idx2',
        toolKind: 'file_read',
        toolName: 'read_file',
        state: 'succeeded',
        inputDetail: 'packages/cli/src/index.ts',
        toolInput: { path: 'packages/cli/src/index.ts' },
      },
    },
    reasoningById: {},
  }
  openTurn('turn-u2-u3-ssr')
  const html = renderToStaticMarkup(React.createElement(LiveExecutionStreamBlock, { isLiveTurn: false, turn }))
  assert.match(html, /Read 4 files, outlined 1 file/)
  const singleOutline = {
    turnId: 'turn-u2-u3-single',
    status: 'active',
    itemOrder: ['tool:outline', 'tool:range'],
    sessionsById: {
      outline: turn.sessionsById.outline,
      range: turn.sessionsById.range,
    },
    reasoningById: {},
  }
  openTurn('turn-u2-u3-single')
  const singleHtml = renderToStaticMarkup(React.createElement(LiveExecutionStreamBlock, { isLiveTurn: true, turn: singleOutline }))
  assert.match(singleHtml, />Outlined<\/span>[\s\S]*?>rules\.ts</)
  assert.match(singleHtml, />Read<\/span>[\s\S]*?>cli\.test\.ts<[\s\S]*?data-ui="execution-tool-range"[^>]*><span class="chat-typo-exec-row-meta-sep" aria-hidden="true">·<\/span>L1–225<\/span>/)
})

test('a live turn that is only a compaction shows its header alone; one among other steps keeps its row', () => {
  const compaction = { id: 'compaction:running:150', phase: 'running', startedAt: 150 }
  const render = (itemOrder, sessionsById = {}) => renderToStaticMarkup(
    React.createElement(LiveExecutionStreamBlock, {
      isLiveTurn: true,
      turn: {
        turnId: 'turn-compaction',
        status: 'active',
        createdAt: 100,
        updatedAt: 200,
        itemOrder,
        sessionsById,
        compactionsById: { [compaction.id]: compaction },
        activeCompactionId: compaction.id,
        reasoningById: {},
      },
    }),
  )
  const header = (html) => html.match(/chat-typo-exec-header-status[^>]*>([^<]*)</)?.[1]

  const alone = render([compaction.id])
  assert.equal(header(alone), 'Compacting context')
  assert.doesNotMatch(alone, /execution-compaction-running/)

  const midTurn = render(['tool:read-1', compaction.id], {
    'read-1': { id: 'read-1', toolKind: 'read', state: 'succeeded', inputDetail: 'README.md' },
  })
  assert.match(midTurn, /data-ui="execution-compaction-running"/)
})
