import test, { afterEach } from 'node:test'
import assert from 'node:assert/strict'

import {
  CHAT_COMPANION_AREA_BOTTOM,
  CHAT_COMPANION_AREA_TOP,
  CHAT_COMPANION_GIT,
  CHAT_COMPANION_JOBS,
  createDocumentCompanionView,
  createTerminalCompanionView,
  isChatCompanionViewVisible,
  openChatCompanionView,
  switchChatCompanionThread,
} from '../../src/renderer/components/chat/chat-companion-state.mjs'
import { prepareMarkdownMath } from '../../src/common/chat/markdown-math.mjs'
import { collectTurnSpend, updateThreadSpend } from '../../src/common/chat/thread-spend.mjs'
import useAppStore from '../../src/renderer/store/useAppStore.js'
import useSourceControlStore from '../../src/renderer/store/useSourceControlStore.js'
import useTerminalStore from '../../src/renderer/store/useTerminalStore.js'

const originalWindow = globalThis.window

afterEach(async () => {
  globalThis.window = originalWindow
  useAppStore.setState(useAppStore.getInitialState(), true)
  useSourceControlStore.getState().clear()
  useTerminalStore.getState().resetState()
  await useTerminalStore.getState().disposeSubscriptions()
})

test('switchChatCompanionThread preserves top and bottom split areas regardless of view order', () => {
  const jobs = { key: CHAT_COMPANION_JOBS, type: CHAT_COMPANION_JOBS, label: 'Commands' }
  const git = { key: CHAT_COMPANION_GIT, type: CHAT_COMPANION_GIT, label: 'Git' }
  const plan = createDocumentCompanionView({
    sourceKind: 'managed_plan',
    projectRoot: '/repo-a',
    threadId: 'thread_a',
    planId: 'plan_a',
  })
  const terminal = createTerminalCompanionView({ threadId: 'thread_a' })

  let dock = openChatCompanionView({}, jobs)
  dock = openChatCompanionView(dock, git)
  dock = openChatCompanionView(dock, plan)
  dock = openChatCompanionView(dock, terminal)
  assert.deepEqual(
    dock.views.map((view) => `${view.area}:${view.key}`),
    [`${CHAT_COMPANION_AREA_TOP}:${jobs.key}`, `${CHAT_COMPANION_AREA_TOP}:${git.key}`, `${CHAT_COMPANION_AREA_TOP}:${plan.key}`, `${CHAT_COMPANION_AREA_BOTTOM}:${terminal.key}`],
  )

  const away = switchChatCompanionThread(dock, { from: 'thread_a', to: 'thread_b' })
  assert.deepEqual(away.dock.views.map((view) => view.key), [jobs.key, git.key])

  // Even if parked views were reversed (bottom before top), both return to their exact areas.
  const reversedParked = {
    ...away.parked,
    thread_a: { ...away.parked.thread_a, views: [...away.parked.thread_a.views].reverse() },
  }
  const back = switchChatCompanionThread(away.dock, { from: 'thread_b', to: 'thread_a', parked: reversedParked })
  assert.deepEqual(
    back.dock.views.map((view) => `${view.area}:${view.key}`),
    [`${CHAT_COMPANION_AREA_TOP}:${jobs.key}`, `${CHAT_COMPANION_AREA_TOP}:${git.key}`, `${CHAT_COMPANION_AREA_TOP}:${plan.key}`, `${CHAT_COMPANION_AREA_BOTTOM}:${terminal.key}`],
  )
  assert.equal(isChatCompanionViewVisible(back.dock, plan.key), true)
  assert.equal(isChatCompanionViewVisible(back.dock, terminal.key), true)
  assert.equal(back.dock.activeKey, terminal.key)
})

test('setActiveWorkspaceTarget parks managed plans across project switches and restores them intact', () => {
  const app = useAppStore.getState()
  const planDoc = { ok: true, lifecycle: 'approved', document: { content: '# Plan', revision: 3 } }
  const planView = createDocumentCompanionView({
    sourceKind: 'managed_plan',
    projectRoot: '/repo-a',
    threadId: 'thread_a',
    planId: 'plan_a',
    initialDocument: planDoc,
  })
  const projectDoc = createDocumentCompanionView({
    projectId: 'project_a',
    filePath: 'README.md',
  })

  app.setActiveWorkspaceTarget({ projectId: 'project_a', projectFolder: '/repo-a', threadId: 'thread_a', workspaceViewMode: 'workspace' })
  useAppStore.setState((state) => ({
    ...state,
    chatCompanionViews: [
      { ...planView, area: CHAT_COMPANION_AREA_TOP },
      { ...projectDoc, area: CHAT_COMPANION_AREA_TOP },
    ],
    activeChatCompanion: planView.key,
    chatCompanionAreaKeys: { top: planView.key, bottom: '' },
  }))

  // Switch to project B: project-scoped README drops, managed plan parks for thread A.
  app.setActiveWorkspaceTarget({ projectId: 'project_b', projectFolder: '/repo-b', threadId: 'thread_b', workspaceViewMode: 'workspace' })
  const onB = useAppStore.getState()
  assert.equal(onB.activeProjectId, 'project_b')
  assert.equal(onB.activeThreadId, 'thread_b')
  assert.equal(onB.chatCompanionViews.length, 0)
  assert.ok(onB.chatCompanionParkedByThread.thread_a, 'managed plan stays parked across project switch')

  // Switch back to project A: managed plan restores with its initialDocument snapshot intact.
  app.setActiveWorkspaceTarget({ projectId: 'project_a', projectFolder: '/repo-a', threadId: 'thread_a', workspaceViewMode: 'workspace' })
  const backOnA = useAppStore.getState()
  assert.equal(backOnA.chatCompanionViews.length, 1)
  assert.equal(backOnA.chatCompanionViews[0].key, planView.key)
  assert.equal(backOnA.chatCompanionViews[0].initialDocument, planDoc)
  assert.equal(backOnA.activeChatCompanion, planView.key)
})

test('prepareMarkdownMath returns cached frozen result on repeated calls', () => {
  const sample = 'Formula $x^2 + y^2 = z^2$ and `code $not_math$` plus\n\n$$\na + b\n$$\n'
  const first = prepareMarkdownMath(sample)
  const second = prepareMarkdownMath(sample)
  assert.equal(second, first)
  assert.equal(first.hasMath, true)
  assert.match(first.text, /\$\$x\^2 \+ y\^2 = z\^2\$\$/)
})

test('collectTurnSpend matches iterative updateThreadSpend in linear time', () => {
  const activities = Array.from({ length: 120 }, (_, index) => ({
    eventKind: 'chat_usage',
    spendPayload: {
      turnId: 'turn_1',
      round: index + 1,
      providerId: 'openai',
      modelId: 'gpt-5',
      authMethod: 'api_key',
      usage: {
        inputTokens: 1000 + index,
        outputTokens: 200 + (index % 7),
        cachedInputTokens: 500,
        costAvailable: true,
        costUsd: 0.0025,
      },
    },
  }))
  const iterative = activities.reduce(
    (acc, item) => updateThreadSpend(acc, item.spendPayload),
    null,
  )
  const batched = collectTurnSpend(activities)
  assert.deepEqual(batched, iterative)
  assert.equal(batched.requestSteps, 120)
})

test('useSourceControlStore serves cached folder status immediately with loading false on revisit', async () => {
  let resolveSecondA
  let callsA = 0
  globalThis.window = {
    addom: {
      git: {
        getRepositoryStatus: (folder) => {
          if (folder === '/repo-a') {
            callsA += 1
            if (callsA === 1) {
              return Promise.resolve({
                ok: true,
                status: 'ok',
                repoRoot: '/repo-a',
                branch: 'main',
                entries: [{ key: 'a', projectRelativePath: 'src/a.js', hasUnstagedChanges: true }],
                totals: { staged: 0, unstaged: 1, conflicted: 0, unsupported: 0 },
              })
            }
            return new Promise((resolve) => { resolveSecondA = resolve })
          }
          return Promise.resolve({
            ok: true,
            status: 'ok',
            repoRoot: '/repo-b',
            branch: 'dev',
            entries: [],
            totals: { staged: 0, unstaged: 0, conflicted: 0, unsupported: 0 },
          })
        },
      },
    },
  }

  await useSourceControlStore.getState().refreshStatus('/repo-a')
  await useSourceControlStore.getState().refreshStatus('/repo-b')
  assert.equal(useSourceControlStore.getState().branch, 'dev')

  // Returning to /repo-a hydrates cached entries immediately without flashing loading=true.
  const pendingRefresh = useSourceControlStore.getState().refreshStatus('/repo-a')
  assert.equal(useSourceControlStore.getState().loading, false)
  assert.equal(useSourceControlStore.getState().branch, 'main')
  assert.equal(useSourceControlStore.getState().entries.length, 1)

  resolveSecondA({
    ok: true,
    status: 'ok',
    repoRoot: '/repo-a',
    branch: 'main',
    entries: [{ key: 'a', projectRelativePath: 'src/a.js', hasUnstagedChanges: true }],
    totals: { staged: 0, unstaged: 1, conflicted: 0, unsupported: 0 },
  })
  await pendingRefresh
  assert.equal(useSourceControlStore.getState().loading, false)
})

test('useTerminalStore skips duplicate listSessions, caches runtimeHealth, and primes returning projects synchronously', async () => {
  let probes = 0
  let listCalls = 0
  const sessionA = { id: 'term_a', threadId: 'thread_a', project: '/repo-a', cwd: '/repo-a', status: 'running', outputSequence: 2 }
  globalThis.window = {
    addom: {
      terminal: {
        getRuntimeHealth: async () => { probes += 1; return { status: 'supported', platform: process.platform } },
        listSessions: async ({ projectFolder }) => {
          listCalls += 1
          return { ok: true, sessions: projectFolder === '/repo-a' ? [sessionA] : [] }
        },
        listArchivedSessions: async () => ({ ok: true, archives: [] }),
        subscribe: async () => async () => {},
        attachSession: async () => ({
          ok: true,
          session: sessionA,
          output: { chunks: [{ sequence: 1, data: 'hello ' }, { sequence: 2, data: 'world' }], nextSequence: 2, truncated: false },
        }),
      },
    },
  }

  await useTerminalStore.getState().hydratePanel({ projectFolder: '/repo-a', permissionMode: 'execute' })
  assert.equal(probes, 1, 'probes runtime once on initial hydration')
  assert.equal(listCalls, 1, 'reuses initial listSessions instead of listing twice')
  assert.equal(useTerminalStore.getState().rawOutputBySessionId.term_a?.rawOutput, 'hello world')

  await useTerminalStore.getState().hydratePanel({ projectFolder: '/repo-b', permissionMode: 'ask' })
  assert.equal(probes, 1, 'reuses cached supported runtimeHealth across projects')
  assert.equal(useTerminalStore.getState().sessions.length, 0)

  // Priming /repo-a restores its session and scrollback synchronously before hydration IPC resolves,
  // while keeping hydratedProjectFolder aligned so immediate attach calls never hit the previous project.
  const primed = useTerminalStore.getState().primeCachedProject('/repo-a')
  assert.equal(primed, true)
  assert.equal(useTerminalStore.getState().hydratedProjectFolder, '/repo-a')
  assert.equal(useTerminalStore.getState().primedForReconcile, true)
  assert.equal(useTerminalStore.getState().runtimeHealth.status, 'supported')
  assert.equal(useTerminalStore.getState().sessionsPending, false)
  assert.equal(useTerminalStore.getState().sessions.length, 1)
  assert.equal(useTerminalStore.getState().rawOutputBySessionId.term_a?.rawOutput, 'hello world')

  await useTerminalStore.getState().hydratePanel({ projectFolder: '/repo-a', permissionMode: 'execute' })
  assert.equal(useTerminalStore.getState().primedForReconcile, false)
  assert.equal(probes, 1, 'still skips redundant runtime probe after reconcile')
})

test('useSourceControlStore.primeStatus warms cache and active store without loading flash and coalesces with refreshStatus', async () => {
  let resolveA
  let callsA = 0
  let callsB = 0
  globalThis.window = {
    addom: {
      git: {
        getRepositoryStatus: (folder) => {
          if (folder === '/repo-a') {
            callsA += 1
            return new Promise((resolve) => { resolveA = resolve })
          }
          callsB += 1
          return Promise.resolve({
            ok: true,
            status: 'ok',
            repoRoot: '/repo-b',
            branch: 'feature',
            entries: [{ key: 'b', projectRelativePath: 'src/b.js', hasUnstagedChanges: true }],
            totals: { staged: 0, unstaged: 1, conflicted: 0, unsupported: 0 },
          })
        },
      },
    },
  }

  // Prime starts while store is idle; never sets loading=true.
  const primePromise = useSourceControlStore.getState().primeStatus('/repo-a')
  assert.equal(useSourceControlStore.getState().loading, false)
  assert.equal(callsA, 1)

  // Opening the panel while primeStatus is still in flight adopts the in-flight IPC (1 call, not 2).
  const refreshPromise = useSourceControlStore.getState().refreshStatus('/repo-a')
  assert.equal(callsA, 1, 'refreshStatus adopts in-flight primeStatus promise')

  resolveA({
    ok: true,
    status: 'ok',
    repoRoot: '/repo-a',
    branch: 'main',
    entries: [{ key: 'a', projectRelativePath: 'src/a.js', hasUnstagedChanges: true }],
    totals: { staged: 0, unstaged: 1, conflicted: 0, unsupported: 0 },
  })
  await Promise.all([primePromise, refreshPromise])
  assert.equal(useSourceControlStore.getState().projectFolder, '/repo-a')
  assert.equal(useSourceControlStore.getState().branch, 'main')
  assert.equal(useSourceControlStore.getState().entries.length, 1)

  // Switching workspace target to /repo-b and priming hydrates /repo-b immediately without loading=true.
  useAppStore.getState().setActiveWorkspaceTarget({
    projectId: 'project_b',
    projectFolder: '/repo-b',
    threadId: 'thread_b',
    workspaceViewMode: 'workspace',
  })
  await useSourceControlStore.getState().primeStatus('/repo-b')
  assert.equal(callsB, 1)
  assert.equal(useSourceControlStore.getState().loading, false)
  assert.equal(useSourceControlStore.getState().projectFolder, '/repo-b')
  assert.equal(useSourceControlStore.getState().branch, 'feature')
  assert.equal(useSourceControlStore.getState().entries.length, 1)

  // Quiet revisit on the already-loaded project keeps entries visible with loading=false.
  const quietRefresh = useSourceControlStore.getState().refreshStatus('/repo-b', { quiet: true })
  assert.equal(useSourceControlStore.getState().loading, false)
  assert.equal(useSourceControlStore.getState().entries.length, 1)
  await quietRefresh
  assert.equal(callsB, 2, 'manual/quiet refresh on loaded project performs a fresh read')
})
