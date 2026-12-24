import test from 'node:test'
import assert from 'node:assert/strict'
import useWorkspaceStore from '../../src/renderer/store/useWorkspaceStore.js'
import useAppStore from '../../src/renderer/store/useAppStore.js'

test('startup restores main-process project activation before exposing the saved workspace', async () => {
  const previousWindow = globalThis.window
  const previousState = useWorkspaceStore.getState()
  const previousApp = useAppStore.getState()
  const calls = []
  let initializedAtTimelineLoad
  const project = { id: 'fixture-project', path: 'C:/workspace/project', activeThreadId: 'fixture-thread' }
  const thread = { id: 'fixture-thread', projectId: project.id, metadata: {} }
  globalThis.window = { addom: { workspace: {
    listProjects: async () => [project],
    setActiveProject: async (id, options) => {
      calls.push(['activate', id, options])
      assert.equal(useAppStore.getState().projectFolder, null)
      return { project, activeThread: thread }
    },
    listThreads: async () => [thread],
    listTimeline: async () => {
      initializedAtTimelineLoad = useWorkspaceStore.getState().initialized
      return []
    },
  } } }
  useAppStore.setState({ projectFolder: null })
  useWorkspaceStore.setState({ initialized: false, activeProjectId: project.id,
    activeThreadId: thread.id, restoreWorkspaceViewMode: 'workspace' })
  try {
    await useWorkspaceStore.getState().bootstrap()
    assert.deepEqual(calls, [['activate', project.id, { notifyRenderer: false }]])
    assert.equal(useAppStore.getState().projectFolder, project.path)
    assert.equal(initializedAtTimelineLoad, false, 'Do not reveal before the saved transcript loads')
    assert.equal(useWorkspaceStore.getState().initialized, true)
  } finally {
    useWorkspaceStore.setState(previousState, true)
    useAppStore.setState(previousApp, true)
    globalThis.window = previousWindow
  }
})
