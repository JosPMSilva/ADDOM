import test from 'node:test'
import assert from 'node:assert/strict'

import { normalizeWorkspaceTargetIntent } from '../../src/renderer/workspace-target-transition.mjs'
import { createChatStorePersistConfig } from '../../src/renderer/store/chat/use-chat-store-persist-config.mjs'
import { normalizeExplicitRoute, resolveHomeRoute, resolveNewThreadRoute } from '../../src/renderer/store/chat/new-thread-route.mjs'

function createMemoryLocalStorage() {
  const map = new Map()
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => { map.set(String(key), String(value)) },
    removeItem: (key) => { map.delete(key) },
    clear: () => map.clear(),
  }
}

const PROVIDERS = [
  { id: 'openai', hasCredential: true, defaultModel: 'gpt-5.4', models: [{ id: 'gpt-5.4' }, { id: 'gpt-5.4-mini' }] },
  { id: 'anthropic', hasCredential: true, defaultModel: 'claude-sonnet-5-5', models: [{ id: 'claude-sonnet-5-5' }, { id: 'claude-opus-4-1' }] },
  { id: 'gemini', hasCredential: false, defaultModel: 'gemini-3-pro' },
]

async function withStores(testFn, workspaceApi = {}) {
  const prevWindow = globalThis.window
  const prevLocalStorage = globalThis.localStorage
  const localStorage = createMemoryLocalStorage()
  let nextThread = 0
  globalThis.window = {
    localStorage,
    addEventListener() {},
    removeEventListener() {},
    addom: {
      workspace: {
        listTimeline: async () => [],
        listProjects: async () => [],
        listThreads: async () => [],
        createThread: async () => ({ thread: { id: `new_thread_${++nextThread}` } }),
        setActiveThread: async (_projectId, threadId) => ({ thread: { id: threadId } }),
        ...workspaceApi,
      },
    },
  }
  globalThis.localStorage = localStorage
  try {
    const chatStore = (await import('../../src/renderer/store/useChatStore.js')).default
    const workspaceStore = (await import('../../src/renderer/store/useWorkspaceStore.js')).default
    const appStore = (await import('../../src/renderer/store/useAppStore.js')).default
    for (const store of [chatStore, workspaceStore, appStore]) store.setState(store.getInitialState(), true)
    chatStore.getState().setProviders(PROVIDERS)
    workspaceStore.setState({ activeProjectId: 'project' })
    return await testFn({ chatStore, workspaceStore, appStore })
  } finally {
    globalThis.window = prevWindow
    globalThis.localStorage = prevLocalStorage
  }
}

test('a new thread starts on the route the user picked explicitly', async () => {
  await withStores(async ({ chatStore, workspaceStore }) => {
    const chat = chatStore.getState()
    chat.setSelectedProvider('openai')
    chat.setSelectedProvider('anthropic', { explicit: true })
    chat.setSelectedModel('claude-opus-4-1', { explicit: true })
    // The thread then drifts to another route without a pick (restored from a saved thread, for example).
    chat.setSelectedProvider('openai')
    assert.equal(chatStore.getState().selectedProvider, 'openai')

    const created = await workspaceStore.getState().createThread()
    const session = chatStore.getState().threadStateById[created.id]
    assert.equal(session.selectedProvider, 'anthropic')
    assert.equal(session.selectedModel, 'claude-opus-4-1')
    assert.equal(chatStore.getState().selectedProvider, 'anthropic')
    assert.equal(chatStore.getState().selectedModel, 'claude-opus-4-1')
  })
})

test('creating a thread leaves the route of the thread the user was on unchanged', async () => {
  await withStores(async ({ chatStore, workspaceStore }) => {
    const first = await workspaceStore.getState().createThread()
    chatStore.getState().setSelectedProvider('openai', { threadId: first.id })
    chatStore.getState().setSelectedModel('gpt-5.4-mini', { threadId: first.id })
    chatStore.getState().setSelectedProvider('anthropic', { explicit: true, threadId: first.id })
    chatStore.getState().setSelectedProvider('openai', { threadId: first.id })
    chatStore.getState().setSelectedModel('gpt-5.4-mini', { threadId: first.id })
    const second = await workspaceStore.getState().createThread()
    const sessions = chatStore.getState().threadStateById
    assert.equal(sessions[second.id].selectedProvider, 'anthropic')
    assert.equal(sessions[first.id].selectedProvider, 'openai')
    assert.equal(sessions[first.id].selectedModel, 'gpt-5.4-mini')
  })
})

test('routes set without a pick do not count as the explicit route', async () => {
  await withStores(async ({ chatStore, workspaceStore }) => {
    const chat = chatStore.getState()
    chat.setSelectedProvider('anthropic')
    chat.setSelectedModel('claude-opus-4-1')
    assert.equal(chatStore.getState().lastExplicitRoute, null)
    const created = await workspaceStore.getState().createThread()
    // No explicit pick yet: the existing default handling applies, not a remembered route.
    assert.equal(chatStore.getState().threadStateById[created.id].selectedProvider, 'anthropic')
    assert.equal(chatStore.getState().lastExplicitRoute, null)
  })
})

test('the explicit route is persisted and restored, and a malformed one is dropped', () => {
  const config = createChatStorePersistConfig({
    chatStorageKey: 'test',
    sanitizePlanState: (value) => value,
    canonicalizeSelectedModel: (providerId, modelId) => ({ providerId, modelId }),
  })
  const saved = config.partialize({ lastExplicitRoute: { providerId: 'anthropic', model: 'claude-opus-4-1' }, selectedProvider: 'openai' })
  assert.deepEqual(saved.lastExplicitRoute, { providerId: 'anthropic', model: 'claude-opus-4-1' })
  assert.deepEqual(config.merge(saved, { lastExplicitRoute: null }).lastExplicitRoute, { providerId: 'anthropic', model: 'claude-opus-4-1' })
  assert.equal(config.merge({ lastExplicitRoute: 'anthropic' }, { lastExplicitRoute: null }).lastExplicitRoute, null)
  assert.equal(config.merge({}, { lastExplicitRoute: null }).lastExplicitRoute, null)
  assert.equal(config.partialize({ lastExplicitRoute: undefined }).lastExplicitRoute, null)
})

test('an explicit route whose provider can no longer be used falls back to the usual default', async () => {
  await withStores(async ({ chatStore, workspaceStore }) => {
    chatStore.getState().setSelectedProvider('anthropic', { explicit: true })
    chatStore.getState().setProviders([{ id: 'anthropic', hasCredential: false }, PROVIDERS[0]])
    const created = await workspaceStore.getState().createThread()
    assert.equal(chatStore.getState().threadStateById[created.id].selectedProvider, 'openai')
  })
})

test('route resolution ignores unusable providers and models a closed list no longer offers', () => {
  assert.equal(resolveNewThreadRoute({ lastExplicitRoute: null, providers: PROVIDERS }), null)
  assert.equal(resolveNewThreadRoute({ lastExplicitRoute: { providerId: 'gemini', model: 'gemini-3-pro' }, providers: PROVIDERS }), null)
  assert.equal(resolveNewThreadRoute({ lastExplicitRoute: { providerId: 'missing', model: 'x' }, providers: PROVIDERS }), null)
  assert.deepEqual(
    resolveNewThreadRoute({ lastExplicitRoute: { providerId: 'openai', model: 'gpt-5.4-mini' }, providers: PROVIDERS }),
    { providerId: 'openai', model: 'gpt-5.4-mini' },
  )
  // A custom model id stays where the provider accepts custom ids.
  assert.deepEqual(
    resolveNewThreadRoute({ lastExplicitRoute: { providerId: 'openai', model: 'ft:gpt-5.4:acme' }, providers: PROVIDERS }),
    { providerId: 'openai', model: 'ft:gpt-5.4:acme' },
  )
  // A provider whose list is complete drops a model it no longer offers, so its default model applies.
  const closed = [{ ...PROVIDERS[0], capabilities: { customModelIds: false } }]
  assert.deepEqual(resolveNewThreadRoute({ lastExplicitRoute: { providerId: 'openai', model: 'retired-model' }, providers: closed }), { providerId: 'openai', model: '' })
  // Before providers load the pick is kept as it is.
  assert.deepEqual(resolveNewThreadRoute({ lastExplicitRoute: { providerId: 'anthropic', model: 'claude-opus-4-1' }, providers: [] }), { providerId: 'anthropic', model: 'claude-opus-4-1' })
  assert.deepEqual(normalizeExplicitRoute({ providerId: ' openai ', model: ' m ' }), { providerId: 'openai', model: 'm' })
  assert.equal(normalizeExplicitRoute({ model: 'm' }), null)
  assert.equal(normalizeExplicitRoute([]), null)
})

test('the provider and model menus pass the pick as explicit', async () => {
  const fs = await import('node:fs')
  const source = fs.readFileSync('src/renderer/components/chat/ChatPanelView.jsx', 'utf8')
  assert.match(source, /setSelectedProvider\(providerId, \{ explicit: true \}\)/)
  assert.match(source, /setSelectedModel\(modelId, \{ explicit: true \}\)/)
  assert.match(source, /onProviderChange=\{handleExplicitProviderChange\}/)
  assert.match(source, /onModelChange=\{handleExplicitModelChange\}/)
})

// A project whose last thread ran on another model than the one the new task should use.
function projectWithOldThread() {
  const project = { id: 'project_b', path: 'C:/repo/b', activeThreadId: 'old_thread' }
  const threads = [{ id: 'old_thread', title: 'Old work', lastProvider: 'anthropic', lastModel: 'claude-opus-4-1' }]
  return {
    listProjects: async () => [project],
    listThreads: async () => threads.slice(),
    setActiveProject: async () => ({ project, activeThread: threads[0] }),
    createThread: async () => {
      const thread = { id: 'fresh_thread', title: 'New Thread', lastProvider: 'anthropic', lastModel: 'claude-opus-4-1' }
      threads.push(thread)
      return { project, thread }
    },
  }
}

test('a new thread in a project that is not open never shows the last thread of that project', async () => {
  await withStores(async ({ chatStore, workspaceStore, appStore }) => {
    workspaceStore.setState({ activeProjectId: null, activeThreadId: null })
    const seen = []
    const untitled = []
    const record = () => {
      const workspace = workspaceStore.getState()
      for (const id of [workspace.activeThreadId, appStore.getState().activeThreadId, chatStore.getState().activeThreadId]) {
        if (id && !seen.includes(id)) seen.push(id)
      }
      if (workspace.activeThreadId && !workspace.threads.some((row) => row.id === workspace.activeThreadId)) untitled.push(workspace.activeThreadId)
    }
    const stops = [workspaceStore, appStore, chatStore].map((store) => store.subscribe(record))
    const frames = []
    globalThis.window.requestAnimationFrame = (callback) => frames.push(callback)
    const result = await workspaceStore.getState().activateWorkspaceTarget({ projectId: 'project_b', createThread: true })
    stops.forEach((stop) => stop())

    assert.equal(result?.thread?.id, 'fresh_thread')
    assert.equal(result.created, true)
    assert.deepEqual(seen.filter((id) => id !== '__default__'), ['fresh_thread'])
    // Its row is there with it, so the header has a title from the first frame.
    assert.deepEqual(untitled, [])
    assert.equal(frames.length, 1)
    frames[0]()
    assert.equal(appStore.getState().commandPaletteEvent?.type, 'chat.focusComposer')
  }, projectWithOldThread())
})

test('a new thread in the open project is listed as soon as it is shown', async () => {
  const api = projectWithOldThread()
  await withStores(async ({ workspaceStore }) => {
    workspaceStore.setState({ activeProjectId: 'project_b', activeThreadId: 'old_thread', threads: await api.listThreads(), threadsProjectId: 'project_b' })
    const untitled = []
    const stop = workspaceStore.subscribe(({ activeThreadId, threads }) => {
      if (!threads.some((row) => row.id === activeThreadId)) untitled.push(activeThreadId)
    })
    const thread = await workspaceStore.getState().createThread()
    stop()
    assert.equal(thread.id, 'fresh_thread')
    assert.equal(workspaceStore.getState().activeThreadId, 'fresh_thread')
    assert.deepEqual(untitled, [])
  }, api)
})

test('a list read that started before a new thread does not take it off the list', async () => {
  const api = projectWithOldThread()
  let finishOldRead
  let reads = 0
  const listThreads = () => {
    reads += 1
    if (reads > 1) return api.listThreads()
    return api.listThreads().then((rows) => new Promise((resolve) => { finishOldRead = () => resolve(rows) }))
  }
  await withStores(async ({ workspaceStore }) => {
    workspaceStore.setState({ activeProjectId: 'project_b', activeThreadId: 'old_thread' })
    const oldRead = workspaceStore.getState().loadThreads('project_b', { quiet: true })
    await new Promise((resolve) => setImmediate(resolve))
    await workspaceStore.getState().createThread()
    finishOldRead()
    await oldRead
    assert.ok(workspaceStore.getState().threads.some((row) => row.id === 'fresh_thread'))
  }, { ...api, listThreads })
})

test('a task started on the home screen runs on the route the home screen showed', async () => {
  await withStores(async ({ chatStore, workspaceStore }) => {
    workspaceStore.setState({ activeProjectId: null, activeThreadId: null })
    const route = { providerId: 'openai', model: 'gpt-5.4-mini' }
    const intent = normalizeWorkspaceTargetIntent({ projectId: 'project_b', createThread: true, route })
    await workspaceStore.getState().activateWorkspaceTarget(intent)
    assert.equal(chatStore.getState().activeThreadId, 'fresh_thread')
    assert.equal(chatStore.getState().selectedProvider, 'openai')
    assert.equal(chatStore.getState().selectedModel, 'gpt-5.4-mini')
    assert.equal(chatStore.getState().lastExplicitRoute, null)
  }, projectWithOldThread())
})

test('a folder opened for the first time starts on the picked route, a known one keeps its own', async () => {
  const project = { id: 'project_new', path: 'C:/repo/new' }
  let activeThread = { id: 'first_thread', title: 'New Thread', lastProvider: '', lastModel: '' }
  await withStores(async ({ chatStore, workspaceStore }) => {
    workspaceStore.setState({ activeProjectId: null, activeThreadId: null })
    chatStore.getState().setSelectedProvider('anthropic', { explicit: true })
    chatStore.getState().setSelectedModel('claude-opus-4-1', { explicit: true })
    chatStore.getState().setSelectedProvider('openai')
    await workspaceStore.getState().openProjectPath(project.path)
    assert.equal(chatStore.getState().activeThreadId, 'first_thread')
    assert.equal(chatStore.getState().selectedProvider, 'anthropic')
    assert.equal(chatStore.getState().selectedModel, 'claude-opus-4-1')

    activeThread = { id: 'used_thread', title: 'Work', lastProvider: 'openai', lastModel: 'gpt-5.4-mini' }
    await workspaceStore.getState().openProjectPath(project.path)
    assert.equal(chatStore.getState().selectedProvider, 'openai')
    assert.equal(chatStore.getState().selectedModel, 'gpt-5.4-mini')
  }, {
    listProjects: async () => [project],
    listThreads: async () => [activeThread],
    openProject: async () => ({ project, activeThread }),
  })
})

test('the home screen shows the route a new thread gets', () => {
  const shown = { selectedProvider: 'openai', selectedModel: 'gpt-5.4' }
  const picked = { providerId: 'anthropic', model: 'claude-opus-4-1' }
  assert.deepEqual(resolveHomeRoute({ ...shown, lastExplicitRoute: picked, providers: PROVIDERS }), picked)
  // A pick without a model means the provider's default one.
  assert.deepEqual(
    resolveHomeRoute({ ...shown, lastExplicitRoute: { providerId: 'anthropic', model: '' }, providers: PROVIDERS }),
    { providerId: 'anthropic', model: 'claude-sonnet-5-5' },
  )
  // No pick yet, or one that can no longer be used: the current route stays.
  assert.deepEqual(resolveHomeRoute({ ...shown, providers: PROVIDERS }), { providerId: 'openai', model: 'gpt-5.4' })
  assert.deepEqual(
    resolveHomeRoute({ ...shown, lastExplicitRoute: { providerId: 'gemini', model: 'gemini-3-pro' }, providers: PROVIDERS }),
    { providerId: 'openai', model: 'gpt-5.4' },
  )
  // A current route that cannot be used gives way to one that can.
  assert.deepEqual(
    resolveHomeRoute({ selectedProvider: 'gemini', selectedModel: 'gemini-3-pro', providers: PROVIDERS }),
    { providerId: 'openai', model: 'gpt-5.4' },
  )
  assert.equal(resolveHomeRoute({ providers: [] }), null)
})
