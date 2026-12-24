import test from 'node:test'
import assert from 'node:assert/strict'

function createMemoryLocalStorage() {
  const map = new Map()
  return {
    getItem(key) {
      return map.has(key) ? map.get(key) : null
    },
    setItem(key, value) {
      map.set(String(key), String(value))
    },
    removeItem(key) {
      map.delete(String(key))
    },
    clear() {
      map.clear()
    },
  }
}

async function withWorkspaceStore(workspaceApi, testFn) {
  const prevWindow = globalThis.window
  const prevLocalStorage = globalThis.localStorage
  const localStorage = createMemoryLocalStorage()
  let injectedCrypto = false
  if (!globalThis.crypto) {
    globalThis.crypto = { randomUUID: () => `uuid_${Math.random().toString(36).slice(2, 10)}` }
    injectedCrypto = true
  }
  globalThis.window = {
    localStorage,
    addom: {
      workspace: {
        listTimeline: async () => [],
        listProjects: async () => ([{ id: 'project_1', path: 'C:/repo', name: 'Repo' }]),
        listThreads: async () => ([{ id: 'thread_a' }, { id: 'thread_b' }]),
        setActiveThread: async (_projectId, threadId) => ({ thread: { id: threadId } }),
        createThread: async () => ({ thread: { id: 'thread_new' } }),
        ...workspaceApi,
      },
    },
  }
  globalThis.localStorage = localStorage

  try {
    const chatMod = await import('../../src/renderer/store/useChatStore.js')
    const appMod = await import('../../src/renderer/store/useAppStore.js')
    const workspaceMod = await import('../../src/renderer/store/useWorkspaceStore.js')
    const useChatStore = chatMod.default
    const useAppStore = appMod.default
    const useWorkspaceStore = workspaceMod.default
    useChatStore.setState(useChatStore.getInitialState?.() || useChatStore.getState())
    useAppStore.setState({
      ...useAppStore.getState(),
      activeProjectId: 'project_1',
      activeThreadId: 'thread_a',
      projectFolder: 'C:/repo',
      workspaceViewMode: 'workspace',
    })
    useWorkspaceStore.setState({
      ...useWorkspaceStore.getState(),
      initialized: true,
      loadingProjects: false,
      projects: [{ id: 'project_1', path: 'C:/repo', name: 'Repo' }],
      activeProjectId: 'project_1',
      activeThreadId: 'thread_a',
      threads: [{ id: 'thread_a' }, { id: 'thread_b' }],
      error: '',
    })
    await testFn({ useWorkspaceStore, useAppStore, useChatStore })
  } finally {
    globalThis.window = prevWindow
    globalThis.localStorage = prevLocalStorage
    if (injectedCrypto) delete globalThis.crypto
  }
}

test('loadProjects({ quiet: true }) refreshes rows without flipping loadingProjects', async () => {
  const loadingSamples = []
  await withWorkspaceStore({}, async ({ useWorkspaceStore }) => {
    globalThis.window.addom.workspace.listProjects = async () => {
      loadingSamples.push(useWorkspaceStore.getState().loadingProjects)
      return [{ id: 'project_1', path: 'C:/repo', name: 'Repo', activeThreadId: 'thread_b' }]
    }
    assert.equal(useWorkspaceStore.getState().loadingProjects, false)
    await useWorkspaceStore.getState().loadProjects({ quiet: true })
    assert.equal(useWorkspaceStore.getState().loadingProjects, false)
    assert.equal(useWorkspaceStore.getState().projects[0]?.activeThreadId, 'thread_b')
    assert.ok(loadingSamples.every((value) => value === false))
  })
})

test('setActiveThread uses quiet project refresh so the rail never enters loadingProjects', async () => {
  const loadingSamples = []
  await withWorkspaceStore({}, async ({ useWorkspaceStore, useAppStore }) => {
    globalThis.window.addom.workspace.listProjects = async () => {
      loadingSamples.push(useWorkspaceStore.getState().loadingProjects)
      return [{ id: 'project_1', path: 'C:/repo', name: 'Repo' }]
    }
    globalThis.window.addom.workspace.setActiveThread = async (_projectId, threadId) => ({
      thread: { id: threadId, lastProvider: 'openai', lastModel: 'gpt-test' },
    })
    await useWorkspaceStore.getState().setActiveThread('thread_b')
    assert.equal(useWorkspaceStore.getState().activeThreadId, 'thread_b')
    assert.equal(useAppStore.getState().activeThreadId, 'thread_b')
    assert.equal(useWorkspaceStore.getState().loadingProjects, false)
    assert.ok(loadingSamples.length >= 1)
    assert.ok(loadingSamples.every((value) => value === false))
  })
})

test('returning to a running thread preserves its current model over stale last-completed metadata', async () => {
  await withWorkspaceStore({ setActiveThread: async (_projectId, id) => ({ thread: { id, lastProvider: 'anthropic', lastModel: 'claude-haiku-5-5' } }) }, async ({ useWorkspaceStore, useChatStore }) => {
    useChatStore.getState().setActiveThread('thread_b')
    useChatStore.getState().setSelectedProvider('openai')
    useChatStore.getState().setSelectedModel('gpt-6-luna')
    useChatStore.setState({ streamingId: 'running-message', messages: [{ id: 'running-message', role: 'assistant', status: 'streaming', content: '' }] })
    useChatStore.getState().setActiveThread('thread_a')
    await useWorkspaceStore.getState().setActiveThread('thread_b')
    assert.equal(useChatStore.getState().selectedProvider, 'openai')
    assert.equal(useChatStore.getState().selectedModel, 'gpt-6-luna')
  })
})

test('bootstrap restores the thread model when global persisted selection belongs to another thread', async () => {
  await withWorkspaceStore({
    setActiveProject: async () => ({}),
    listThreads: async () => [{ id: 'thread_b', lastProvider: 'anthropic', lastModel: 'claude-haiku-5-5' }],
  }, async ({ useWorkspaceStore, useChatStore, useAppStore }) => {
    useChatStore.getState().setSelectedProvider('openai')
    useChatStore.getState().setSelectedModel('gpt-6-luna')
    useWorkspaceStore.setState({ initialized: false, activeThreadId: 'thread_b', restoreWorkspaceViewMode: 'workspace' })
    await useWorkspaceStore.getState().bootstrap()
    assert.equal(useAppStore.getState().activeThreadId, 'thread_b')
    assert.equal(useChatStore.getState().selectedProvider, 'anthropic')
    assert.equal(useChatStore.getState().selectedModel, 'claude-haiku-5-5')
  })
})

test('workspace project tree only shows skeletons when no projects are loaded yet', async () => {
  const source = await import('node:fs').then((fs) => (
    fs.readFileSync('src/renderer/components/workspace/useWorkspaceProjectTree.js', 'utf8')
  ))
  assert.match(source, /showProjectsLoading = \(!initialized \|\| loadingProjects\) && projects\.length === 0/)
  assert.doesNotMatch(source, /const showProjectsLoading = !initialized \|\| loadingProjects\n/)
})

test('setActiveThread and createThread call quiet loadProjects', async () => {
  const source = await import('node:fs').then((fs) => (
    fs.readFileSync('src/renderer/store/useWorkspaceStore.js', 'utf8')
  ))
  assert.match(source, /loadProjects:\s*async \(options = \{\}\) =>/)
  assert.match(source, /const quiet = options\?\.quiet === true/)
  assert.match(source, /if \(!quiet\) set\(\{ loadingProjects: true, error: '' \}\)/)
  assert.match(source, /setActiveThread:[\s\S]*loadProjects\(\{ quiet: true \}\)/)
  assert.match(source, /createThread:[\s\S]*loadProjects\(\{ quiet: true \}\)/)
})

test('the thread list records which project it belongs to and a slower answer for a left project does not replace it', async () => {
  const pending = {}
  await withWorkspaceStore({
    listThreads: (projectId) => new Promise((resolve) => { pending[projectId] = resolve }),
  }, async ({ useWorkspaceStore }) => {
    const store = useWorkspaceStore.getState()
    const first = store.loadThreads('project_ledger')
    const second = store.loadThreads('project_release')
    pending.project_release([{ id: 'thread_release' }])
    await second
    pending.project_ledger([{ id: 'thread_ledger' }])
    assert.deepEqual(await first, [{ id: 'thread_ledger' }], 'the caller still gets its own answer')

    const state = useWorkspaceStore.getState()
    assert.equal(state.threadsProjectId, 'project_release')
    assert.deepEqual(state.threads, [{ id: 'thread_release' }])
  })
})

test('the sidebar only refreshes a project entry from a thread list loaded for that project', async () => {
  const { readFileSync } = await import('node:fs')
  const source = readFileSync(new URL('../../src/renderer/components/workspace/useWorkspaceProjectTree.js', import.meta.url), 'utf8')
  assert.match(source, /if \(threadsProjectId !== activeProjectId\) return\n\s+updateThreadState\(activeProjectId, resolveProjectThreadLoadState\(threads\)\)/)
})

test('a thread click loads its timeline before the stored selection answers, with one route update', async () => {
  const order = []
  let answerSelection = null
  const probes = []
  await withWorkspaceStore({
    listTimeline: async (threadId) => { order.push(`timeline:${threadId}`); return [] },
    setActiveThread: (_projectId, threadId) => new Promise((resolve) => {
      order.push(`select:${threadId}`)
      answerSelection = () => resolve({ thread: { id: threadId, lastProvider: 'openai', lastModel: 'gpt-test' } })
    }),
  }, async ({ useWorkspaceStore, useAppStore, useChatStore }) => {
    globalThis.window.addom.vault = { getModelCapabilities: async (...args) => { probes.push(args.join(':')); return {} } }
    useWorkspaceStore.setState({ threads: [{ id: 'thread_a' }, { id: 'thread_b', lastProvider: 'openai', lastModel: 'gpt-test' }] })
    const switching = useWorkspaceStore.getState().setActiveThread('thread_b')
    await new Promise((resolve) => setTimeout(resolve, 0))
    // The thread shows, and its timeline loads, before the main process answers.
    assert.equal(useAppStore.getState().activeThreadId, 'thread_b')
    assert.deepEqual(order.slice().sort(), ['select:thread_b', 'timeline:thread_b'])
    answerSelection()
    const thread = await switching
    assert.equal(thread.id, 'thread_b')
    assert.equal(useChatStore.getState().getThreadState('thread_b').selectedModel, 'gpt-test')
    // Provider and model land in one update: one capability probe, for the thread's own model.
    assert.deepEqual(probes, ['openai:gpt-test'])
  })
})

test('a thread the main process cannot open hands the selection back to the previous thread', async () => {
  await withWorkspaceStore({
    setActiveThread: async () => ({ thread: null }),
  }, async ({ useWorkspaceStore, useAppStore }) => {
    const result = await useWorkspaceStore.getState().setActiveThread('thread_b')
    assert.equal(result, null)
    assert.equal(useWorkspaceStore.getState().activeThreadId, 'thread_a')
    assert.equal(useAppStore.getState().activeThreadId, 'thread_a')
    assert.equal(useWorkspaceStore.getState().error, 'Failed to switch thread.')
  })
})

test('a cross-project jump opens the target thread once and never loads the project\'s previous thread', async () => {
  const calls = []
  await withWorkspaceStore({
    listProjects: async () => ([{ id: 'project_1', path: 'C:/repo' }, { id: 'project_2', path: 'C:/other', activeThreadId: 'thread_old' }]),
    listThreads: async (projectId) => (projectId === 'project_2' ? [{ id: 'thread_old' }, { id: 'thread_target' }] : [{ id: 'thread_a' }]),
    listTimeline: async (threadId) => { calls.push(`timeline:${threadId}`); return [] },
    setActiveProject: async (projectId) => {
      calls.push(`project:${projectId}`)
      return { project: { id: projectId, path: 'C:/other', activeThreadId: 'thread_old' }, activeThread: { id: 'thread_old' } }
    },
    setActiveThread: async (projectId, threadId) => { calls.push(`select:${projectId}:${threadId}`); return { thread: { id: threadId } } },
  }, async ({ useWorkspaceStore, useAppStore }) => {
    const result = await useWorkspaceStore.getState().activateWorkspaceTarget({ projectId: 'project_2', threadId: 'thread_target' })
    assert.equal(result?.thread?.id, 'thread_target')
    assert.equal(useAppStore.getState().activeThreadId, 'thread_target')
    assert.deepEqual(calls, ['project:project_2', 'select:project_2:thread_target', 'timeline:thread_target'])
  })
})

const storedEvent = (eventId, extra = {}) => ({
  eventId,
  threadId: 'thread_b',
  turnId: 'turn_1',
  kind: eventId === 1 ? 'user_message' : 'assistant_message',
  role: eventId === 1 ? 'user' : 'assistant',
  content: `row ${eventId}`,
  meta: {},
  createdAt: eventId,
  ...extra,
})

function countHydrations(useChatStore) {
  const original = useChatStore.getState().hydrateFromTimeline
  const calls = []
  useChatStore.setState({ hydrateFromTimeline: (events, options) => { calls.push(options?.threadId); return original(events, options) } })
  return calls
}

test('revisiting a held thread with nothing new asks once after its last row and rebuilds nothing', async () => {
  const requests = []
  await withWorkspaceStore({
    listTimeline: async (threadId, options = {}) => {
      requests.push([threadId, options.afterEventId || 0])
      if (threadId !== 'thread_b') return []
      return options.afterEventId ? [] : [storedEvent(1), storedEvent(2)]
    },
  }, async ({ useWorkspaceStore, useChatStore }) => {
    const hydrations = countHydrations(useChatStore)
    await useWorkspaceStore.getState().setActiveThread('thread_b')
    await useWorkspaceStore.getState().setActiveThread('thread_a')
    requests.length = 0
    hydrations.length = 0
    await useWorkspaceStore.getState().setActiveThread('thread_b')
    assert.deepEqual(requests, [['thread_b', 2]])
    assert.deepEqual(hydrations, [])
    assert.equal(useChatStore.getState().messages.length, 2)
  })
})

test('a thread cleared since its last load loads its stored history again', async () => {
  const requests = []
  await withWorkspaceStore({
    listTimeline: async (threadId, options = {}) => {
      requests.push([threadId, options.afterEventId || 0])
      if (threadId !== 'thread_b') return []
      return options.afterEventId ? [] : [storedEvent(1), storedEvent(2)]
    },
  }, async ({ useWorkspaceStore, useChatStore }) => {
    await useWorkspaceStore.getState().setActiveThread('thread_b')
    useChatStore.getState().clearMessages()
    await useWorkspaceStore.getState().setActiveThread('thread_a')
    requests.length = 0
    await useWorkspaceStore.getState().setActiveThread('thread_b')
    assert.deepEqual(requests.filter(([threadId]) => threadId === 'thread_b'), [['thread_b', 0]])
    assert.equal(useChatStore.getState().messages.length, 2)
  })
})

test('a streaming row that finished while the thread was away loads the history again', async () => {
  let finished = false
  const requests = []
  const streaming = (lifecycle, content) => storedEvent(2, { content, canonical: { threadId: 'thread_b', progressiveKey: 'answer:turn_1', lifecycle } })
  await withWorkspaceStore({
    listTimeline: async (threadId, options = {}) => {
      if (threadId !== 'thread_b') return []
      requests.push(options.afterEventId || 0)
      const row = finished ? streaming('completed', 'row 2 done') : streaming('streaming', 'row 2')
      return options.afterEventId ? [row] : [storedEvent(1), row]
    },
  }, async ({ useWorkspaceStore, useChatStore }) => {
    await useWorkspaceStore.getState().setActiveThread('thread_b')
    await useWorkspaceStore.getState().setActiveThread('thread_a')
    // Unchanged open row: the probe starts just before it, and nothing reloads.
    requests.length = 0
    await useWorkspaceStore.getState().setActiveThread('thread_b')
    assert.deepEqual(requests, [1])
    await useWorkspaceStore.getState().setActiveThread('thread_a')
    finished = true
    requests.length = 0
    const hydrations = countHydrations(useChatStore)
    await useWorkspaceStore.getState().setActiveThread('thread_b')
    assert.deepEqual(requests, [1, 0])
    assert.deepEqual(hydrations, ['thread_b'])
    assert.equal(useChatStore.getState().getThreadHistoryCursor('thread_b').resumeAfter, 2)
  })
})

test('a superseded or failed load leaves no cursor, so the next visit loads the whole history', async () => {
  let release = null
  let calls = 0
  await withWorkspaceStore({
    listTimeline: async (threadId) => {
      if (threadId !== 'thread_b') return []
      calls += 1
      // The first load is slow; the second fails while it waits.
      if (calls === 1) return new Promise((resolve) => { release = () => resolve([storedEvent(1)]) })
      if (calls === 2) throw new Error('read failed')
      return [storedEvent(1)]
    },
  }, async ({ useWorkspaceStore, useChatStore }) => {
    const slow = useWorkspaceStore.getState().loadTimeline('thread_b')
    await new Promise((resolve) => setTimeout(resolve, 0))
    await useWorkspaceStore.getState().loadTimeline('thread_b')
    assert.equal(useChatStore.getState().getThreadHistoryCursor('thread_b'), null)
    release()
    await slow
    // The older load finished last: it is superseded and says nothing about what is held.
    assert.equal(useChatStore.getState().getThreadHistoryCursor('thread_b'), null)
    await useWorkspaceStore.getState().loadTimeline('thread_b')
    assert.equal(useChatStore.getState().getThreadHistoryCursor('thread_b').lastEventId, 1)
  })
})

test('only the most recently opened threads keep their history; open and live threads always do', async () => {
  const { THREAD_HISTORY_CACHE_LIMIT, evictColdThreadHistories, noteThreadVisit } = await import('../../src/renderer/store/chat/thread-history-cursor.mjs')
  const session = (id) => ({ messages: [{ id: `m-${id}` }], timeline: [{ id: `t-${id}` }], toolActivity: [], historyCursor: { lastEventId: 1 }, selectedModel: `model-${id}`, pendingContextPrefix: `draft-${id}` })
  const ids = Array.from({ length: THREAD_HISTORY_CACHE_LIMIT + 3 }, (_, index) => `t${index}`)
  let recent = []
  for (const id of ids) recent = noteThreadVisit(recent, id)
  const map = Object.fromEntries(ids.map((id) => [id, session(id)]))
  const active = ids.at(-1)
  const next = evictColdThreadHistories(map, { recentThreadIds: recent, activeThreadId: active, isProtected: (id) => id === 't0' })
  // The open thread t8 and the 6 before it keep theirs; t0 is live (protected); t1 is cold.
  assert.equal(next.t0.messages.length, 1)
  for (const id of ['t1']) {
    assert.deepEqual([next[id].messages, next[id].timeline, next[id].historyCursor], [[], [], null])
    // What is not history stays: the thread's route and its drafted context.
    assert.equal(next[id].selectedModel, `model-${id}`)
    assert.equal(next[id].pendingContextPrefix, `draft-${id}`)
  }
  for (const id of ids.slice(2)) assert.equal(next[id], map[id])
  // Nothing to drop: the same map comes back.
  assert.equal(evictColdThreadHistories(next, { recentThreadIds: recent, activeThreadId: active, isProtected: (id) => id === 't0' }), next)
})

test('a thread whose history was dropped loads it whole when opened again', async () => {
  const requests = []
  const threads = Array.from({ length: 9 }, (_, index) => ({ id: `thread_${index}` }))
  await withWorkspaceStore({
    listThreads: async () => threads,
    listTimeline: async (threadId, options = {}) => {
      requests.push([threadId, options.afterEventId || 0])
      return options.afterEventId ? [] : [storedEvent(1, { threadId })]
    },
  }, async ({ useWorkspaceStore, useChatStore }) => {
    useWorkspaceStore.setState({ threads })
    for (const thread of threads) await useWorkspaceStore.getState().setActiveThread(thread.id)
    assert.equal(useChatStore.getState().getThreadHistoryCursor('thread_0'), null)
    assert.equal(useChatStore.getState().threadStateById.thread_0.messages.length, 0)
    requests.length = 0
    await useWorkspaceStore.getState().setActiveThread('thread_0')
    assert.deepEqual(requests, [['thread_0', 0]])
    assert.equal(useChatStore.getState().messages.length, 1)
    // A recent thread still catches up from where it was left.
    requests.length = 0
    await useWorkspaceStore.getState().setActiveThread('thread_8')
    assert.deepEqual(requests, [['thread_8', 1]])
  })
})

test('historical active progressive rows inside settled turns do not defeat revisit caching', async () => {
  const { buildThreadHistoryCursor, isThreadHistoryUnchanged } = await import('../../src/renderer/store/chat/thread-history-cursor.mjs')
  const events = [
    storedEvent(10, { turnId: 'turn_1', kind: 'execution_reasoning_chunk', meta: { round: 1 }, canonical: { threadId: 'thread_b', progressiveKey: 'execution_reasoning:1:0', lifecycle: 'active' } }),
    storedEvent(11, { turnId: 'turn_1', kind: 'approval_countdown', canonical: { threadId: 'thread_b', progressiveKey: 'approval_countdown:a1', lifecycle: 'active' } }),
    storedEvent(12, { turnId: 'turn_1', kind: 'assistant_final', canonical: { threadId: 'thread_b', progressiveKey: '', lifecycle: 'completed' } }),
    storedEvent(13, { turnId: 'turn_1', kind: 'turn_state', meta: { state: 'completed' }, canonical: { threadId: 'thread_b', progressiveKey: '', lifecycle: 'succeeded' } }),
    storedEvent(14, { turnId: 'turn_1', kind: 'execution_commentary_chunk', canonical: { threadId: 'thread_b', progressiveKey: 'execution_commentary:post', lifecycle: 'succeeded' } }),
  ]
  const cursor = buildThreadHistoryCursor(events)
  assert.equal(cursor.lastEventId, 14)
  assert.equal(cursor.resumeAfter, 14)
  assert.deepEqual(cursor.openRows, [])
  assert.equal(cursor.tailEventCount, 0)
  assert.equal(isThreadHistoryUnchanged(cursor, []), true)
  assert.equal(isThreadHistoryUnchanged(cursor, [storedEvent(15)]), false)

  // A post-turn progressive row written AFTER turn_state remains tracked until terminal.
  const withPostTurnActive = [
    ...events.slice(0, 4),
    storedEvent(14, { turnId: 'turn_1', kind: 'execution_commentary_chunk', canonical: { threadId: 'thread_b', progressiveKey: 'execution_commentary:post', lifecycle: 'active' } }),
  ]
  const postTurnCursor = buildThreadHistoryCursor(withPostTurnActive)
  assert.equal(postTurnCursor.resumeAfter, 13)
  assert.equal(postTurnCursor.openRows.length, 1)
  assert.equal(isThreadHistoryUnchanged(postTurnCursor, [withPostTurnActive[4]]), true)
  assert.equal(isThreadHistoryUnchanged(postTurnCursor, [events[4]]), false)
})

test('an open progressive row followed by non-progressive rows still matches when unchanged', async () => {
  const { buildThreadHistoryCursor, isThreadHistoryUnchanged } = await import('../../src/renderer/store/chat/thread-history-cursor.mjs')
  const openRow = storedEvent(20, { turnId: 'turn_live', kind: 'execution_commentary_chunk', content: 'working', canonical: { threadId: 'thread_b', progressiveKey: 'execution_commentary:1', lifecycle: 'active' } })
  const trailingTool = storedEvent(21, { turnId: 'turn_live', kind: 'tool_pending', content: 'read_file', canonical: { threadId: 'thread_b', progressiveKey: '', lifecycle: 'completed' } })
  const cursor = buildThreadHistoryCursor([storedEvent(19, { turnId: 'turn_live' }), openRow, trailingTool])
  assert.equal(cursor.resumeAfter, 19)
  assert.equal(cursor.openRows.length, 1)
  assert.equal(cursor.tailEventCount, 2)
  assert.equal(isThreadHistoryUnchanged(cursor, [openRow, trailingTool]), true)
  // An in-place update or an appended event both invalidate the cached history.
  assert.equal(isThreadHistoryUnchanged(cursor, [{ ...openRow, content: 'working more' }, trailingTool]), false)
  assert.equal(isThreadHistoryUnchanged(cursor, [openRow, trailingTool, storedEvent(22, { turnId: 'turn_live' })]), false)
})
