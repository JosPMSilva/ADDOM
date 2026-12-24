import test from 'node:test'
import assert from 'node:assert/strict'

import {
  CHAT_COMPANION_AGENTS,
  CHAT_COMPANION_CHANGES,
  CHAT_COMPANION_DOCUMENT,
  CHAT_COMPANION_GIT,
  CHAT_COMPANION_MODE_FOCUSED,
  CHAT_COMPANION_MODE_SPLIT,
  activateChatCompanionView,
  clampChatCompanionWidth,
  closeChatCompanionView,
  createChatCompanionViewRegistry,
  createDocumentCompanionView,
  filterChatCompanionViewsForThread,
  formatAgentCompanionLabel,
  moveChatCompanionView,
  normalizeChatCompanion,
  openChatCompanionView,
  resolveChatCompanionDragStage,
  resolveChatCompanionMaximumWidth,
  resolveChatCompanionSplitMaximumWidth,
  shouldUseChatCompanionTakeover,
  shouldCloseAgentCompanionOnThreadChange,
  shouldShowAgentCompanionTrigger,
} from '../../src/renderer/components/chat/chat-companion-state.mjs'
import {
  createAgentRunState,
  hydrateAgentRunSnapshot,
} from '../../src/renderer/store/agents/agent-run-reducer.mjs'
import { selectAgentCompanionStatus } from '../../src/renderer/store/agents/agent-run-selectors.mjs'

const NOW = 1_752_600_500_000
const SCOPE = Object.freeze({ projectId: 'project_01', threadId: 'thread_01' })

/** Mirrors i18next enough to assert the chosen key and interpolated count. */
function translate(key, options = {}) {
  const count = Number(options?.count || 0)
  return `${key}:${count}`
}

function makeNode(id, overrides = {}) {
  return {
    id,
    runId: 'run_01',
    parentNodeId: 'run_01_root',
    rootNodeId: 'run_01_root',
    depth: 1,
    branchPath: ['run_01_root', id],
    providerId: 'openrouter',
    modelId: 'anthropic/claude-sonnet-5',
    roleId: 'reviewer',
    roleLabel: `Agent ${id}`,
    taskSummary: `Task ${id}`,
    status: 'running',
    capabilitySnapshot: { mode: 'managed_hierarchy', visibilityReason: null },
    workspaceMode: 'local_worktree',
    createdAt: NOW,
    startedAt: NOW,
    finishedAt: null,
    childCount: 0,
    resultSummary: null,
    errorSummary: null,
    ...overrides,
  }
}

function stateWith(nodes, { threadId = SCOPE.threadId } = {}) {
  return hydrateAgentRunSnapshot(createAgentRunState(), {
    schemaVersion: 1,
    run: {
      id: 'run_01',
      projectId: SCOPE.projectId,
      threadId,
      turnId: 'turn_01',
      rootNodeId: 'run_01_root',
      status: 'running',
      createdAt: NOW - 20_000,
      lastRunSequence: 5,
    },
    nodes: [
      makeNode('run_01_root', { parentNodeId: null, depth: 0 }),
      ...nodes,
    ],
    attempts: [],
    approvals: [],
    artifacts: [],
    workspaces: [],
    mergeQueue: [],
    lastRunSequence: 5,
    nodeSequences: {},
  })
}

test('chat companions normalize to the known singleton views', () => {
  assert.equal(normalizeChatCompanion('git'), CHAT_COMPANION_GIT)
  assert.equal(normalizeChatCompanion('agents'), CHAT_COMPANION_AGENTS)
  assert.equal(normalizeChatCompanion('source-control'), '')
})

test('the static registry accepts bounded test descriptors without changing the shell', () => {
  const registry = createChatCompanionViewRegistry([
    { type: CHAT_COMPANION_GIT, singleton: true },
    { type: CHAT_COMPANION_AGENTS, singleton: true },
    { type: CHAT_COMPANION_DOCUMENT, singleton: false },
    { type: 'test-view', singleton: true },
  ])

  assert.equal(registry.get('test-view')?.singleton, true)
  assert.equal(registry.get(CHAT_COMPANION_DOCUMENT)?.singleton, false)
  assert.throws(
    () => createChatCompanionViewRegistry([{ type: '../unsafe', singleton: true }]),
    /invalid companion view type/i,
  )
})

test('document views reuse canonical project paths and evict the oldest document deterministically', () => {
  const initial = {
    activeKey: '',
    views: [{ key: CHAT_COMPANION_GIT, type: CHAT_COMPANION_GIT, label: 'Git' }],
  }
  const firstDocument = createDocumentCompanionView({
    projectId: 'project_1',
    filePath: 'docs/plan.md',
    label: 'Plan',
  })
  const opened = openChatCompanionView(initial, firstDocument, { maxDocuments: 2 })
  const reused = openChatCompanionView(opened, createDocumentCompanionView({
    projectId: 'project_1',
    filePath: 'docs\\plan.md',
    label: 'Renamed label',
  }), { maxDocuments: 2 })
  const second = openChatCompanionView(reused, createDocumentCompanionView({
    projectId: 'project_1',
    filePath: 'docs/two.md',
  }), { maxDocuments: 2 })
  const third = openChatCompanionView(second, createDocumentCompanionView({
    projectId: 'project_1',
    filePath: 'docs/three.md',
  }), { maxDocuments: 2 })

  assert.equal(reused.views.length, 2)
  assert.equal(reused.activeKey, firstDocument.key)
  assert.deepEqual(
    third.views.map((view) => view.key),
    [CHAT_COMPANION_GIT, second.views.at(-1).key, third.activeKey],
  )
})

test('document view labels always use the canonical filename instead of originating link copy', () => {
  const projectDocument = createDocumentCompanionView({
    projectId: 'project_1',
    filePath: 'docs/HARDWARE_TOOL_IMPROVEMENT_PLAN.md',
    label: 'View the revised HARDWARE_TOOL_IMPROVEMENT_PLAN.md',
  })
  const evidenceDocument = createDocumentCompanionView({
    sourceKind: 'evidence',
    filePath: 'C:/tmp/evidence/session/result.md',
    sourceFilePath: 'session/result.md',
    label: 'Read the generated result.md',
  })

  assert.equal(projectDocument.label, 'HARDWARE_TOOL_IMPROVEMENT_PLAN.md')
  assert.equal(evidenceDocument.label, 'result.md')
})

test('a managed plan keeps one thread-scoped companion key across document revisions', () => {
  const first = createDocumentCompanionView({
    sourceKind: 'managed_plan',
    projectRoot: 'C:/workspace/project',
    threadId: 'thread_1',
    planId: 'plan_1',
    initialDocument: { ok: true, revision: 1, content: '# First' },
  })
  const refreshed = createDocumentCompanionView({
    sourceKind: 'managed_plan',
    projectRoot: 'C:/workspace/project',
    threadId: 'thread_1',
    planId: 'plan_1',
    initialDocument: { ok: true, revision: 2, name: 'CSV output plan', content: '# Revised' },
  })
  const opened = openChatCompanionView({ views: [first], activeKey: first.key }, refreshed)

  assert.equal(first.key, refreshed.key)
  assert.equal(opened.views.length, 1)
  assert.equal(opened.views[0].initialDocument.revision, 2)
  // The tab carries the plan's own name once it has one.
  assert.equal(first.label, 'Plan.md')
  assert.equal(opened.views[0].label, 'CSV output plan')
})

test('thread switching retains only the managed plan owned by the active thread', () => {
  const projectDocument = createDocumentCompanionView({
    projectId: 'project_1',
    filePath: 'docs/reference.md',
  })
  const threadOnePlan = createDocumentCompanionView({
    sourceKind: 'managed_plan',
    projectRoot: 'C:/workspace/project',
    threadId: 'thread_1',
    planId: 'plan_1',
  })
  const threadTwoPlan = createDocumentCompanionView({
    sourceKind: 'managed_plan',
    projectRoot: 'C:/workspace/project',
    threadId: 'thread_2',
    planId: 'plan_2',
  })
  const state = {
    activeKey: threadOnePlan.key,
    views: [projectDocument, threadOnePlan, threadTwoPlan],
  }

  const threadOne = filterChatCompanionViewsForThread(state, 'thread_1')
  const threadTwo = filterChatCompanionViewsForThread({
    ...state,
    activeKey: threadTwoPlan.key,
  }, 'thread_2')

  assert.notEqual(threadOnePlan.key, threadTwoPlan.key)
  assert.deepEqual(threadOne.views.map((view) => view.key), [projectDocument.key, threadOnePlan.key])
  assert.equal(threadOne.activeKey, threadOnePlan.key)
  assert.deepEqual(threadTwo.views.map((view) => view.key), [projectDocument.key, threadTwoPlan.key])
  assert.equal(threadTwo.activeKey, threadTwoPlan.key)
})

test('closing and activating views use stable deterministic fallback', () => {
  const doc = createDocumentCompanionView({ projectId: 'project_1', filePath: 'PLAN.md' })
  const state = {
    activeKey: doc.key,
    views: [
      { key: CHAT_COMPANION_GIT, type: CHAT_COMPANION_GIT, label: 'Git' },
      { key: CHAT_COMPANION_AGENTS, type: CHAT_COMPANION_AGENTS, label: 'Agents' },
      doc,
    ],
  }
  const closed = closeChatCompanionView(state, doc.key)

  assert.equal(closed.activeKey, CHAT_COMPANION_AGENTS)
  assert.equal(activateChatCompanionView(closed, CHAT_COMPANION_GIT).activeKey, CHAT_COMPANION_GIT)
  assert.equal(activateChatCompanionView(closed, 'missing').activeKey, CHAT_COMPANION_AGENTS)
})

test('closing a linked document returns to its originating companion view', () => {
  const doc = createDocumentCompanionView({
    projectId: 'project_1',
    filePath: 'docs/child.md',
    originViewKey: CHAT_COMPANION_GIT,
  })
  const closed = closeChatCompanionView({
    activeKey: doc.key,
    views: [
      { key: CHAT_COMPANION_GIT, type: CHAT_COMPANION_GIT, label: 'Git' },
      { key: CHAT_COMPANION_AGENTS, type: CHAT_COMPANION_AGENTS, label: 'Agents' },
      doc,
    ],
  }, doc.key)

  assert.equal(closed.activeKey, CHAT_COMPANION_GIT)
})

test('moving a companion view preserves the active view and clamps the destination', () => {
  const first = createDocumentCompanionView({ projectId: 'project_1', filePath: 'docs/first.md' })
  const second = createDocumentCompanionView({ projectId: 'project_1', filePath: 'docs/second.md' })
  const state = {
    activeKey: first.key,
    views: [
      { key: CHAT_COMPANION_AGENTS, type: CHAT_COMPANION_AGENTS, label: 'Agents' },
      first,
      second,
    ],
  }

  const moved = moveChatCompanionView(state, second.key, 0)
  assert.deepEqual(moved.views.map((view) => view.key), [second.key, CHAT_COMPANION_AGENTS, first.key])
  assert.equal(moved.activeKey, first.key)

  const clamped = moveChatCompanionView(moved, second.key, 99)
  assert.deepEqual(clamped.views.map((view) => view.key), [CHAT_COMPANION_AGENTS, first.key, second.key])
  assert.equal(clamped.activeKey, first.key)
})

test('split width clamps against a readable chat surface while modes stay explicit', () => {
  assert.equal(CHAT_COMPANION_MODE_SPLIT, 'split')
  assert.equal(CHAT_COMPANION_MODE_FOCUSED, 'focused')
  assert.equal(clampChatCompanionWidth(120, 1400), 260)
  assert.equal(clampChatCompanionWidth(440, 1400), 440)
  // The window is the only outer bound; beside the chat, the split maximum applies.
  assert.equal(clampChatCompanionWidth(900, 1400), 900)
})

test('the panel takes over only when the measured workspace cannot keep the chat beside its narrowest width', () => {
  // 260px panel + 480px chat; a wider panel narrows to fit before it takes over.
  assert.equal(shouldUseChatCompanionTakeover(739), true)
  assert.equal(shouldUseChatCompanionTakeover(740), false)
  assert.equal(shouldUseChatCompanionTakeover(0), false)
})

test('beside the chat the panel narrows to fit, so a wide Projects list does not hide the chat', () => {
  // A 1707px window with Projects at its widest leaves 1139px: the panel may take 659px.
  assert.equal(resolveChatCompanionSplitMaximumWidth(1_139, 1_707), 659)
  // With room to spare, the panel grows until the chat reaches its minimum.
  assert.equal(resolveChatCompanionSplitMaximumWidth(1_900, 1_920), 1_420)
  // Not measured yet: only the window bounds apply.
  assert.equal(resolveChatCompanionSplitMaximumWidth(0, 1_707), resolveChatCompanionMaximumWidth(1_707))
})

test('a browser drag past the chat minimum folds the projects list, then offers to expand', () => {
  const drag = (requestedWidth, state = {}) => resolveChatCompanionDragStage({
    requestedWidth, availableWidth: 2_000, railWidth: 300, canExpand: true, ...state,
  })
  // 2000px beside the chat leaves the browser 1520px; the first stretch past it is a stop.
  assert.deepEqual(drag(1_440), { width: 1_440, railFolded: false, expand: false })
  assert.deepEqual(drag(1_540), { width: 1_520, railFolded: false, expand: false })
  // Further on, the projects list folds and gives the browser its width.
  assert.deepEqual(drag(1_560), { width: 1_560, railFolded: true, expand: false })
  assert.deepEqual(drag(1_890, { railFolded: true }), { width: 1_820, railFolded: true, expand: false })
  // Past that, releasing expands the browser; coming back undoes each step.
  assert.deepEqual(drag(1_930, { railFolded: true }), { width: 1_820, railFolded: true, expand: true })
  assert.equal(drag(1_910, { railFolded: true, expand: true }).expand, true)
  assert.equal(drag(1_900, { railFolded: true, expand: true }).expand, false)
  assert.equal(drag(1_530, { railFolded: true }).railFolded, true)
  assert.equal(drag(1_520, { railFolded: true }).railFolded, false)
})

test('a browser drag without a projects list to fold goes straight to expand', () => {
  const stage = (requestedWidth, canExpand = true) => resolveChatCompanionDragStage({
    requestedWidth, availableWidth: 1_500, railWidth: 0, canExpand,
  })
  assert.deepEqual(stage(1_140), { width: 1_020, railFolded: false, expand: true })
  assert.deepEqual(stage(1_100, false), { width: 1_020, railFolded: false, expand: false })
  assert.deepEqual(stage(100), { width: 260, railFolded: false, expand: false })
})

test('a thread with no agents reports nothing for the trigger', () => {
  const status = selectAgentCompanionStatus(createAgentRunState(), SCOPE)

  assert.deepEqual(status, {
    visible: false,
    total: 0,
    activeCount: 0,
    failedCount: 0,
    cutOffCount: 0,
    attentionStatus: null,
  })
  assert.equal(shouldShowAgentCompanionTrigger(status, ''), false)
})

test('the trigger counts every agent in the thread including nested ones', () => {
  const state = stateWith([
    makeNode('alpha', { status: 'running' }),
    makeNode('nested', { parentNodeId: 'alpha', depth: 2, status: 'queued' }),
    makeNode('beta', { status: 'completed' }),
    makeNode('gamma', { status: 'failed' }),
  ])

  const status = selectAgentCompanionStatus(state, SCOPE)

  assert.equal(status.total, 4)
  assert.equal(status.activeCount, 2)
  assert.equal(status.failedCount, 1)
  assert.equal(status.attentionStatus, 'failed')
})

test('an approval outranks a failure in the trigger copy', () => {
  const state = stateWith([
    makeNode('alpha', { status: 'approval_required' }),
    makeNode('beta', { status: 'failed' }),
  ])

  const status = selectAgentCompanionStatus(state, SCOPE)

  assert.equal(status.attentionStatus, 'approval_required')
})

test('agents from another thread never reach this thread trigger', () => {
  const state = stateWith([makeNode('alpha')], { threadId: 'thread_other' })

  assert.equal(selectAgentCompanionStatus(state, SCOPE).total, 0)
})

test('the trigger stays available for settled agents so completed work can be revisited', () => {
  const state = stateWith([makeNode('alpha', { status: 'completed' })])
  const status = selectAgentCompanionStatus(state, SCOPE)

  assert.equal(status.visible, true)
  assert.equal(shouldShowAgentCompanionTrigger(status, ''), true)
  assert.equal(shouldShowAgentCompanionTrigger(status, CHAT_COMPANION_GIT), true)
})

test('trigger copy prefers active work, then approval, then failures', () => {
  assert.equal(
    formatAgentCompanionLabel(translate, { activeCount: 2, failedCount: 1 }),
    'core:agentTrigger.active:2',
  )
  assert.equal(
    formatAgentCompanionLabel(translate, {
      activeCount: 0,
      failedCount: 1,
      attentionStatus: 'approval_required',
    }),
    'core:agentTrigger.approval:0',
  )
  assert.equal(
    formatAgentCompanionLabel(translate, { activeCount: 0, failedCount: 3 }),
    'core:agentTrigger.failed:3',
  )
  assert.equal(formatAgentCompanionLabel(translate, null), 'core:agentTrigger.idle:0')
})

test('Agents closes only when navigation leaves its owner for a thread with no active agents', () => {
  assert.equal(shouldCloseAgentCompanionOnThreadChange({
    ownerThreadId: 'thread_a',
    activeThreadId: 'thread_a',
    hasActiveAgents: false,
  }), false)
  assert.equal(shouldCloseAgentCompanionOnThreadChange({
    ownerThreadId: 'thread_a',
    activeThreadId: 'thread_b',
    hasActiveAgents: false,
  }), true)
  assert.equal(shouldCloseAgentCompanionOnThreadChange({
    ownerThreadId: 'thread_a',
    activeThreadId: 'thread_b',
    hasActiveAgents: true,
  }), false)
})

test('the Notes view belongs to its thread', async () => {
  const { createNotesCompanionView, isChatCompanionViewVisible, openChatCompanionView, switchChatCompanionThread } = await import('../../src/renderer/components/chat/chat-companion-state.mjs')
  const key = createNotesCompanionView({ threadId: 't1' }).key
  const opened = openChatCompanionView({ views: [], activeKey: '' }, createNotesCompanionView({ threadId: 't1' }))
  assert.equal(isChatCompanionViewVisible(opened, key), true)
  assert.equal(opened.views.find((view) => view.key === key).type, 'notes')
  // Another thread parks it; coming back shows it again.
  const away = switchChatCompanionThread(opened, { from: 't1', to: 't2' })
  assert.equal(away.dock.views.some((view) => view.key === key), false)
  const back = switchChatCompanionThread(away.dock, { from: 't2', to: 't1', parked: away.parked })
  assert.equal(isChatCompanionViewVisible(back.dock, key), true)
  assert.equal(createNotesCompanionView({ threadId: '' }), null)
})

test('a default window keeps Projects, chat and Changes side by side at the default zoom', async () => {
  const { WORKSPACE_RAIL_DEFAULT_WIDTH } = await import('../../src/renderer/components/workspace/workspace-rail-state.mjs')
  const { DEFAULT_UI_ZOOM_FACTOR } = await import('../../src/common/ui/application-zoom.mjs')
  const available = Math.floor(1280 / DEFAULT_UI_ZOOM_FACTOR) - WORKSPACE_RAIL_DEFAULT_WIDTH
  assert.equal(shouldUseChatCompanionTakeover(available, { companionType: CHAT_COMPANION_CHANGES }), false)
  assert.equal(shouldUseChatCompanionTakeover(available, { companionType: CHAT_COMPANION_GIT }), false)
})

test('a dock change keeps the document a view was opened with, so the view does not redraw from it', () => {
  const initialDocument = { ok: true, content: '# Plan', document: { revision: 1 } }
  const plan = createDocumentCompanionView({ sourceKind: 'managed_plan', projectRoot: 'C:/p', threadId: 't1', planId: 'p1', initialDocument })
  const notes = createDocumentCompanionView({ projectId: 'project_1', filePath: 'docs/notes.md', initialDocument: { ok: true, content: '# Notes' } })
  let dock = openChatCompanionView(openChatCompanionView({}, plan), notes)
  dock = activateChatCompanionView(dock, plan.key)
  // Clicking the tab that is already open changes nothing the view reads.
  dock = activateChatCompanionView(dock, plan.key)
  const views = Object.fromEntries(dock.views.map((view) => [view.key, view]))
  assert.equal(views[plan.key].initialDocument, initialDocument)
  assert.equal(views[notes.key].initialDocument, notes.initialDocument)
})
