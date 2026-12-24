import test from 'node:test'
import assert from 'node:assert/strict'

import useTerminalStore, { appendOutputState, mergeAttachOutput } from '../../src/renderer/store/useTerminalStore.js'
import { TERMINAL_CLIENT_BUFFER_LIMIT } from '../../src/renderer/store/terminal-store-shared.js'
import useAppStore from '../../src/renderer/store/useAppStore.js'
import useChatStore from '../../src/renderer/store/useChatStore.js'
import useSettingsStore from '../../src/renderer/store/useSettingsStore.js'
import useToolStore from '../../src/renderer/store/useToolStore.js'
import { handleTerminalCollaborationEvent } from '../../src/renderer/components/chat/chat-event-bridge-terminal-collaboration.mjs'

function resetStore(store) {
  if (!store || typeof store.setState !== 'function') return
  const initialState = typeof store.getInitialState === 'function'
    ? store.getInitialState()
    : store.getState()
  store.setState(initialState, true)
}

test.afterEach(async () => {
  delete global.window
  resetStore(useAppStore)
  resetStore(useChatStore)
  resetStore(useSettingsStore)
  resetStore(useToolStore)
  useTerminalStore.getState().resetState()
  await useTerminalStore.getState().disposeSubscriptions()
})

// The side panel shows a thread's terminal; a thread not shown keeps it parked for its return.
function terminalInPanel(threadId) {
  const app = useAppStore.getState()
  const key = `terminal:${encodeURIComponent(threadId)}`
  return app.chatCompanionViews.some((view) => view.key === key)
    || (app.chatCompanionParkedByThread?.[threadId]?.shown || []).includes(key)
}

test('after a renderer reload the panel offers the shells a thread still runs, unless the user closed its terminal', async () => {
  const running = (id, threadId) => ({ id, threadId, cwd: process.cwd(), cols: 120, rows: 40, status: 'running', outputSequence: 0 })
  global.window = { addom: { terminal: {
    getRuntimeHealth: async () => ({ status: 'supported', reason: 'pty_spawn_ok' }),
    listSessions: async () => ({ ok: true, sessions: [running('term_reload', 'thread-reload'), running('term_other', 'thread-other'), running('term_hidden', 'thread-hidden')] }),
    subscribe: async () => async () => {},
    attachSession: async (sessionId) => ({ ok: true, session: running(sessionId, ''), output: { chunks: [], nextSequence: 0, truncated: false } }),
  } } }
  useAppStore.getState().setActiveThreadId('thread-reload')
  // The user closed this terminal earlier in the same renderer: it keeps its tab and stays closed.
  useChatStore.getState().setTerminalDockState({ selectedTabId: 'term_hidden' }, { threadId: 'thread-hidden' })

  await useTerminalStore.getState().hydratePanel({ projectFolder: process.cwd(), permissionMode: 'ask' })

  assert.equal(useChatStore.getState().getThreadState('thread-reload').terminalDock.selectedTabId, 'term_reload')
  assert.equal(terminalInPanel('thread-reload'), true)
  assert.equal(terminalInPanel('thread-other'), true, 'a thread not shown gets its terminal when shown')
  assert.equal(terminalInPanel('thread-hidden'), false)
})

test('closing the final model terminal closes its panel view without reopening it from the result event', () => {
  useAppStore.getState().setActiveThreadId('thread-close')
  useTerminalStore.setState({ sessions: [{ id: 'last', threadId: 'thread-close', status: 'running' }] })
  useAppStore.getState().openChatCompanionTerminal('thread-close')
  useTerminalStore.getState().applySessionEvent({ type: 'closed', sessionId: 'last', session: { id: 'last', threadId: 'thread-close', status: 'closed' } })
  assert.equal(terminalInPanel('thread-close'), false)
  handleTerminalCollaborationEvent({
    payload: { threadId: 'thread-close', terminalSession: { sessionId: 'last', action: 'close', status: 'closed', panelIntent: 'none' } },
    useTerminalStore, useChatStore, useAppStore,
  })
  assert.equal(terminalInPanel('thread-close'), false)
})

test('closing a terminal keeps the view for another session and for explicitly browsed history', () => {
  const threadId = 'thread-close'
  useAppStore.getState().setActiveThreadId(threadId)
  useTerminalStore.setState({ sessions: [{ id: 'one', threadId, status: 'running' }, { id: 'two', threadId, status: 'running' }] })
  useAppStore.getState().openChatCompanionTerminal(threadId)
  useTerminalStore.getState().applySessionEvent({ type: 'closed', sessionId: 'one', session: { id: 'one', threadId } })
  assert.equal(terminalInPanel(threadId), true)
  useChatStore.getState().setTerminalDockState({ browserOpen: true, browserSection: 'history' }, { threadId })
  useTerminalStore.getState().applySessionEvent({ type: 'closed', sessionId: 'two', session: { id: 'two', threadId } })
  assert.equal(terminalInPanel(threadId), true)
})

test('terminal store buffers subscription events until the attach snapshot is applied', async () => {
  let subscriptionCallback = null
  let unsubscribeCalls = 0

  global.window = {
    addom: {
      terminal: {
        subscribe: async (_options, cb) => {
          subscriptionCallback = cb
          return async () => {
            unsubscribeCalls += 1
          }
        },
        attachSession: async () => {
          subscriptionCallback?.({
            type: 'data',
            sessionId: 'term_store_1',
            session: {
              id: 'term_store_1',
              cwd: process.cwd(),
              cols: 120,
              rows: 40,
              status: 'running',
              outputSequence: 2,
            },
            chunk: {
              sequence: 2,
              data: 'two',
            },
          })
          return {
            ok: true,
            session: {
              id: 'term_store_1',
              cwd: process.cwd(),
              cols: 120,
              rows: 40,
              status: 'running',
              outputSequence: 1,
            },
            output: {
              chunks: [{ sequence: 1, data: 'one' }],
              nextSequence: 1,
              truncated: false,
            },
          }
        },
      },
    },
  }

  useTerminalStore.setState({
    hydratedProjectFolder: process.cwd(),
    hydratedPermissionMode: 'ask',
    sessions: [{
      id: 'term_store_1',
      cwd: process.cwd(),
      cols: 120,
      rows: 40,
      status: 'running',
      outputSequence: 0,
    }],
    activeSessionId: 'term_store_1',
    rawOutputBySessionId: {},
    actionError: '',
  })

  await useTerminalStore.getState().ensureSessionConnected('term_store_1')

  const outputState = useTerminalStore.getState().rawOutputBySessionId.term_store_1
  assert.equal(outputState?.rawOutput, 'onetwo')
  assert.equal(outputState?.lastSequence, 2)
  assert.equal(unsubscribeCalls, 0)
})

test('terminal store applies a burst of live output in one update, in order', async () => {
  let subscriptionCallback = null
  const session = (outputSequence) => ({ id: 'term_burst', cwd: process.cwd(), cols: 120, rows: 40, status: 'running', outputSequence })
  global.window = { addom: { terminal: {
    subscribe: async (_options, cb) => {
      subscriptionCallback = cb
      return async () => {}
    },
    attachSession: async () => ({
      ok: true,
      session: session(0),
      output: { chunks: [], nextSequence: 0, truncated: false },
    }),
  } } }
  useTerminalStore.setState({
    hydratedProjectFolder: process.cwd(),
    hydratedPermissionMode: 'ask',
    sessions: [session(0)],
    activeSessionId: 'term_burst',
    rawOutputBySessionId: {},
    actionError: '',
  })
  await useTerminalStore.getState().ensureSessionConnected('term_burst')

  for (let sequence = 1; sequence <= 50; sequence += 1) {
    subscriptionCallback({ type: 'data', sessionId: 'term_burst', session: session(sequence), chunk: { sequence, data: `${sequence};` } })
  }
  // Nothing renders mid-burst: the events that queued up land together in the next task.
  assert.equal(useTerminalStore.getState().rawOutputBySessionId.term_burst?.rawOutput || '', '')
  await new Promise((resolve) => setTimeout(resolve, 0))

  const outputState = useTerminalStore.getState().rawOutputBySessionId.term_burst
  assert.equal(outputState?.rawOutput, Array.from({ length: 50 }, (_, index) => `${index + 1};`).join(''))
  assert.equal(outputState?.lastSequence, 50)
})

test('terminal store dedupes unchanged resize requests before invoking terminal IPC', async () => {
  const resizeCalls = []

  global.window = {
    addom: {
      terminal: {
        resizeSession: async (sessionId, cols, rows) => {
          resizeCalls.push({ sessionId, cols, rows })
          return {
            ok: true,
            session: {
              id: sessionId,
              cwd: process.cwd(),
              cols,
              rows,
              status: 'running',
              outputSequence: 0,
            },
          }
        },
      },
    },
  }

  useTerminalStore.setState({
    hydratedProjectFolder: process.cwd(),
    hydratedPermissionMode: 'ask',
    sessions: [{
      id: 'term_store_resize_1',
      cwd: process.cwd(),
      cols: 120,
      rows: 40,
      status: 'running',
      outputSequence: 0,
    }],
    activeSessionId: 'term_store_resize_1',
    rawOutputBySessionId: {},
    actionError: '',
  })

  const firstNoOp = await useTerminalStore.getState().resizeSession('term_store_resize_1', { cols: 120, rows: 40 })
  const firstRealResize = await useTerminalStore.getState().resizeSession('term_store_resize_1', { cols: 121, rows: 41 })
  const secondNoOp = await useTerminalStore.getState().resizeSession('term_store_resize_1', { cols: 121, rows: 41 })

  assert.equal(firstNoOp, true)
  assert.equal(firstRealResize, true)
  assert.equal(secondNoOp, true)
  assert.deepEqual(resizeCalls, [{
    sessionId: 'term_store_resize_1',
    cols: 121,
    rows: 41,
  }])
})

test('terminal input and protocol replies preserve explicit takeover feedback without a false input notice', async () => {
  global.window = {
    addom: {
      terminal: {
        takeOverSession: async (sessionId) => ({
          ok: true,
          session: {
            id: sessionId,
            cwd: process.cwd(),
            cols: 120,
            rows: 40,
            status: 'running',
            outputSequence: 0,
            controlOwner: 'user',
            takeoverState: 'user_takeover',
          },
        }),
        writeSession: async () => ({ ok: true }),
      },
    },
  }

  useTerminalStore.setState({
    hydratedProjectFolder: process.cwd(),
    hydratedPermissionMode: 'ask',
    sessions: [{
      id: 'term_takeover_1',
      cwd: process.cwd(),
      cols: 120,
      rows: 40,
      status: 'running',
      outputSequence: 0,
      controlOwner: 'model',
      takeoverState: 'ai_controlling',
    }],
    activeSessionId: 'term_takeover_1',
    rawOutputBySessionId: {},
    actionError: '',
  })

  const takeoverOk = await useTerminalStore.getState().takeOverSession('term_takeover_1')
  assert.equal(takeoverOk, true)
  assert.deepEqual(useTerminalStore.getState().actionNotice, {
    tone: 'success',
    message: 'Takeover active. Keyboard input now goes to this session.',
  })

  const writeOk = await useTerminalStore.getState().writeInput('term_takeover_1', 'dir\n')
  const state = useTerminalStore.getState()

  assert.equal(writeOk, true)
  assert.deepEqual(state.actionNotice, {
    tone: 'success',
    message: 'Takeover active. Keyboard input now goes to this session.',
  })
  useTerminalStore.setState({ actionNotice: null })
  assert.equal(await useTerminalStore.getState().writeInput('term_takeover_1', '\u001b[?1;2c'), true)
  assert.equal(useTerminalStore.getState().actionNotice, null)
})

test('terminal store preserves path case when filtering sessions on non-Windows platforms', async () => {
  const subscribeCalls = []
  const attachCalls = []

  global.window = {
    addom: {
      terminal: {
        getRuntimeHealth: async () => ({
          status: 'supported',
          reason: 'pty_spawn_ok',
          platform: 'linux',
        }),
        listSessions: async () => ({
          ok: true,
          sessions: [
            {
              id: 'term_hidden_case_only',
              cwd: '/workspace/repo',
              cols: 120,
              rows: 40,
              status: 'running',
              outputSequence: 0,
            },
            {
              id: 'term_visible_exact_case',
              cwd: '/workspace/Repo/service',
              cols: 120,
              rows: 40,
              status: 'running',
              outputSequence: 0,
            },
          ],
        }),
        subscribe: async (options, cb) => {
          subscribeCalls.push({ options, cbType: typeof cb })
          return async () => {}
        },
        attachSession: async (sessionId) => {
          attachCalls.push(sessionId)
          return {
            ok: true,
            session: {
              id: sessionId,
              cwd: '/workspace/Repo/service',
              cols: 120,
              rows: 40,
              status: 'running',
              outputSequence: 0,
            },
            output: {
              chunks: [],
              nextSequence: 0,
              truncated: false,
            },
          }
        },
      },
    },
  }

  await useTerminalStore.getState().hydratePanel({
    projectFolder: '/workspace/Repo',
  })

  assert.deepEqual(
    useTerminalStore.getState().sessions.map((session) => session.id),
    ['term_visible_exact_case'],
  )
  assert.deepEqual(attachCalls, ['term_visible_exact_case'])
  assert.equal(subscribeCalls.length, 1)
})

test('terminal store keeps the current raw tail on reconnect when a truncated attach snapshot has no new chunks', async () => {
  global.window = {
    addom: {
      terminal: {
        subscribe: async () => async () => {},
        attachSession: async () => ({
          ok: true,
          session: {
            id: 'term_store_reconnect_1',
            cwd: process.cwd(),
            cols: 120,
            rows: 40,
            status: 'running',
            outputSequence: 12,
          },
          output: {
            chunks: [],
            nextSequence: 12,
            truncated: true,
          },
        }),
      },
    },
  }

  useTerminalStore.setState({
    hydratedProjectFolder: process.cwd(),
    hydratedPermissionMode: 'ask',
    sessions: [{
      id: 'term_store_reconnect_1',
      cwd: process.cwd(),
      cols: 120,
      rows: 40,
      status: 'running',
      outputSequence: 12,
    }],
    activeSessionId: 'term_store_reconnect_1',
    rawOutputBySessionId: {
      term_store_reconnect_1: {
        rawOutput: 'tail-11tail-12',
        lastSequence: 12,
        truncated: true,
      },
    },
    actionError: '',
  })

  await useTerminalStore.getState().ensureSessionConnected('term_store_reconnect_1')

  assert.deepEqual(useTerminalStore.getState().rawOutputBySessionId.term_store_reconnect_1, {
    rawOutput: 'tail-11tail-12',
    lastSequence: 12,
    truncated: true,
    endOffset: 0,
    epoch: 0,
  })
})

test('terminal store preserves the current session buffer when the panel rehydrates for the same workspace', async () => {
  const attachCalls = []

  global.window = {
    addom: {
      terminal: {
        getRuntimeHealth: async () => ({
          status: 'supported',
          reason: 'pty_spawn_ok',
          platform: 'win32',
        }),
        listSessions: async () => ({
          ok: true,
          sessions: [
            {
              id: 'term_store_rehydrate_1',
              cwd: process.cwd(),
              cols: 120,
              rows: 40,
              status: 'running',
              outputSequence: 2,
            },
          ],
        }),
        subscribe: async () => async () => {},
        attachSession: async (sessionId, options = {}) => {
          attachCalls.push({
            sessionId,
            sinceSequence: Number(options?.sinceSequence || 0) || 0,
          })
          return {
            ok: true,
            session: {
              id: sessionId,
              cwd: process.cwd(),
              cols: 120,
              rows: 40,
              status: 'running',
              outputSequence: 2,
            },
            output: {
              chunks: [],
              nextSequence: 2,
              truncated: false,
            },
          }
        },
      },
    },
  }

  useTerminalStore.setState({
    runtimeHealth: {
      status: 'supported',
      reason: 'pty_spawn_ok',
    },
    hydratedProjectFolder: process.cwd(),
    hydratedPermissionMode: 'ask',
    sessions: [{
      id: 'term_store_rehydrate_1',
      cwd: process.cwd(),
      cols: 120,
      rows: 40,
      status: 'running',
      outputSequence: 2,
    }],
    activeSessionId: 'term_store_rehydrate_1',
    rawOutputBySessionId: {
      term_store_rehydrate_1: {
        rawOutput: 'boot\r\nprompt>',
        lastSequence: 2,
        truncated: false,
      },
    },
    actionError: '',
  })

  await useTerminalStore.getState().hydratePanel({
    projectFolder: process.cwd(),
    permissionMode: 'ask',
  })

  assert.deepEqual(attachCalls, [{
    sessionId: 'term_store_rehydrate_1',
    sinceSequence: 2,
  }])
  assert.deepEqual(useTerminalStore.getState().rawOutputBySessionId.term_store_rehydrate_1, {
    rawOutput: 'boot\r\nprompt>',
    lastSequence: 2,
    truncated: false,
    endOffset: 0,
    epoch: 0,
  })
})

test('terminal store returns the created session before attach completes', async () => {
  let resolveAttach
  let subscribeCalls = 0
  let attachCalls = 0
  const createCalls = []

  global.window = {
    addom: {
      terminal: {
        createSession: async (payload = {}) => {
          createCalls.push(payload)
          return {
            ok: true,
            session: {
              id: 'term_store_create_fast_1',
              cwd: process.cwd(),
              cols: 120,
              rows: 40,
              status: 'running',
              outputSequence: 0,
            },
          }
        },
        subscribe: async () => {
          subscribeCalls += 1
          return async () => {}
        },
        attachSession: async () => {
          attachCalls += 1
          return new Promise((resolve) => {
            resolveAttach = () => resolve({
              ok: true,
              session: {
                id: 'term_store_create_fast_1',
                cwd: process.cwd(),
                cols: 120,
                rows: 40,
                status: 'running',
                outputSequence: 0,
              },
              output: {
                chunks: [],
                nextSequence: 0,
                truncated: false,
              },
            })
          })
        },
      },
    },
  }

  useTerminalStore.setState({
    hydratedProjectFolder: process.cwd(),
    hydratedPermissionMode: 'ask',
    actionError: '',
  })

  const createdSessionId = await Promise.race([
    useTerminalStore.getState().createSession({
      projectFolder: process.cwd(),
      cwd: process.cwd(),
    }),
    new Promise((_, reject) => setTimeout(() => reject(new Error('createSession should not wait for attachSession')), 50)),
  ])

  assert.equal(createdSessionId, 'term_store_create_fast_1')
  assert.equal(useTerminalStore.getState().creatingSession, false)
  assert.equal(useTerminalStore.getState().activeSessionId, 'term_store_create_fast_1')
  assert.equal(useTerminalStore.getState().sessions[0]?.id, 'term_store_create_fast_1')
  assert.equal(subscribeCalls, 1)
  assert.equal(attachCalls, 1)
  assert.deepEqual(createCalls, [{
    projectFolder: process.cwd(),
    cwd: process.cwd(),
    shell: 'default',
    cols: 120,
    rows: 32,
    threadId: '',
    preferredSurface: 'chat_dock',
    sessionTitle: '',
  }])

  resolveAttach()
  await new Promise((resolve) => setTimeout(resolve, 0))
})

test('terminal store renames a live session through terminal IPC', async () => {
  const renameCalls = []

  global.window = {
    addom: {
      terminal: {
        renameSession: async (sessionId, sessionTitle, options = {}) => {
          renameCalls.push({ sessionId, sessionTitle, options })
          return {
            ok: true,
            session: {
              id: sessionId,
              cwd: process.cwd(),
              cols: 120,
              rows: 40,
              status: 'running',
              outputSequence: 0,
              sessionTitle,
            },
          }
        },
      },
    },
  }

  useTerminalStore.setState({
    hydratedProjectFolder: process.cwd(),
    hydratedPermissionMode: 'ask',
    sessions: [{
      id: 'term_store_rename_1',
      cwd: process.cwd(),
      cols: 120,
      rows: 40,
      status: 'running',
      outputSequence: 0,
      sessionTitle: 'Old title',
    }],
    activeSessionId: 'term_store_rename_1',
    actionError: '',
  })

  const renamed = await useTerminalStore.getState().renameSession('term_store_rename_1', 'Build logs')

  assert.equal(renamed, true)
  assert.deepEqual(renameCalls, [{
    sessionId: 'term_store_rename_1',
    sessionTitle: 'Build logs',
    options: {
      projectFolder: process.cwd(),
    },
  }])
  assert.equal(useTerminalStore.getState().sessions[0]?.sessionTitle, 'Build logs')
})

test('terminal store duplicates a session using the current shell and cwd metadata', async () => {
  const createCalls = []

  global.window = {
    addom: {
      terminal: {
        createSession: async (payload = {}) => {
          createCalls.push(payload)
          return {
            ok: true,
            session: {
              id: 'term_store_duplicate_2',
              threadId: payload.threadId,
              cwd: payload.cwd,
              shell: payload.shell,
              shellKind: payload.shell,
              cols: payload.cols,
              rows: payload.rows,
              status: 'running',
              outputSequence: 0,
            },
          }
        },
        subscribe: async () => async () => {},
        attachSession: async (sessionId) => ({
          ok: true,
          session: {
            id: sessionId,
            threadId: 'thread_duplicate',
            cwd: 'C:\\repo\\packages\\api',
            shell: 'pwsh',
            shellKind: 'pwsh',
            cols: 120,
            rows: 40,
            status: 'running',
            outputSequence: 0,
          },
          output: {
            chunks: [],
            nextSequence: 0,
            truncated: false,
          },
        }),
      },
    },
  }

  useTerminalStore.setState({
    hydratedProjectFolder: 'C:\\repo',
    hydratedPermissionMode: 'ask',
    viewportMetricsByMode: {
      chat_terminal_compact: { cols: 120, rows: 32 },
    },
    sessions: [{
      id: 'term_store_duplicate_1',
      threadId: 'thread_duplicate',
      cwd: 'C:\\repo\\packages\\api',
      shell: 'pwsh',
      shellKind: 'pwsh',
      cols: 100,
      rows: 24,
      status: 'running',
      outputSequence: 0,
    }],
    activeSessionId: 'term_store_duplicate_1',
  })

  const duplicateId = await useTerminalStore.getState().duplicateSession('term_store_duplicate_1')

  assert.equal(duplicateId, 'term_store_duplicate_2')
  assert.deepEqual(createCalls, [{
    projectFolder: 'C:\\repo',
    cwd: 'C:\\repo\\packages\\api',
    shell: 'pwsh',
    cols: 120,
    rows: 32,
    threadId: 'thread_duplicate',
    preferredSurface: 'chat_dock',
    sessionTitle: '',
  }])
})

test('terminal store switches active terminal sessions within a thread', async () => {
  const focusCalls = []

  global.window = {
    addom: {
      terminal: {
        focusSessionSurface: async (sessionId, surface) => {
          focusCalls.push({ sessionId, surface })
          return {
            ok: true,
            session: {
              id: sessionId,
              threadId: 'thread_switch',
              cwd: process.cwd(),
              cols: 120,
              rows: 40,
              status: 'running',
              outputSequence: 0,
            },
          }
        },
      },
    },
  }

  useTerminalStore.setState({
    hydratedProjectFolder: process.cwd(),
    hydratedPermissionMode: 'ask',
    sessions: [
      { id: 'term_switch_3', threadId: 'other_thread', cwd: process.cwd(), cols: 120, rows: 40, status: 'running' },
      { id: 'term_switch_2', threadId: 'thread_switch', cwd: process.cwd(), cols: 120, rows: 40, status: 'running' },
      { id: 'term_switch_1', threadId: 'thread_switch', cwd: process.cwd(), cols: 120, rows: 40, status: 'running' },
    ],
    activeSessionId: 'term_switch_1',
  })
  useChatStore.getState().setTerminalDockSelectedTab('term_switch_1', { threadId: 'thread_switch' })

  const nextId = await useTerminalStore.getState().switchThreadSession({
    threadId: 'thread_switch',
    direction: 'next',
  })
  const previousId = await useTerminalStore.getState().switchThreadSession({
    threadId: 'thread_switch',
    direction: 'previous',
  })

  assert.equal(nextId, 'term_switch_2')
  assert.equal(previousId, 'term_switch_1')
  assert.deepEqual(focusCalls, [
    { sessionId: 'term_switch_2', surface: 'chat_dock' },
    { sessionId: 'term_switch_1', surface: 'chat_dock' },
  ])
  assert.equal(useChatStore.getState().getThreadState('thread_switch')?.terminalDock?.selectedTabId, 'term_switch_1')
  assert.equal(useTerminalStore.getState().activeSessionId, 'term_switch_1')
})

test('terminal store opens a thread-scoped chat terminal and focuses the dock', async () => {
  const createCalls = []
  const focusCalls = []

  global.window = {
    addom: {
      terminal: {
        createSession: async (payload = {}) => {
          createCalls.push(payload)
          return {
            ok: true,
            session: {
              id: 'term_thread_chat_1',
              threadId: payload.threadId,
              cwd: payload.cwd || process.cwd(),
              cols: 120,
              rows: 40,
              status: 'running',
              outputSequence: 0,
            },
          }
        },
        focusSessionSurface: async (sessionId, surface) => {
          focusCalls.push({ sessionId, surface })
          return {
            ok: true,
            session: {
              id: sessionId,
              threadId: 'thread_chat_1',
              cwd: process.cwd(),
              cols: 120,
              rows: 40,
              status: 'running',
              outputSequence: 0,
            },
          }
        },
        subscribe: async () => async () => {},
        attachSession: async (sessionId) => ({
          ok: true,
          session: {
            id: sessionId,
            threadId: 'thread_chat_1',
            cwd: process.cwd(),
            cols: 120,
            rows: 40,
            status: 'running',
            outputSequence: 0,
          },
          output: {
            chunks: [],
            nextSequence: 0,
            truncated: false,
          },
        }),
      },
    },
  }

  useAppStore.setState({ activeThreadId: 'thread_chat_1' })
  useChatStore.getState().setTerminalDockState({
    browserOpen: true,
    browserSection: 'history',
    browserSelectionSessionId: 'archived_chat_1',
  }, { threadId: 'thread_chat_1' })
  useTerminalStore.setState({
    hydratedProjectFolder: process.cwd(),
    hydratedPermissionMode: 'ask',
  })

  const sessionId = await useTerminalStore.getState().openThreadTerminal({
    threadId: 'thread_chat_1',
    projectFolder: process.cwd(),
    cwd: process.cwd(),
  })

  assert.equal(sessionId, 'term_thread_chat_1')
  assert.deepEqual(createCalls, [{
    projectFolder: process.cwd(),
    cwd: process.cwd(),
    shell: 'default',
    cols: 120,
    rows: 32,
    threadId: 'thread_chat_1',
    preferredSurface: 'chat_dock',
    sessionTitle: '',
  }])
  assert.deepEqual(focusCalls, [{
    sessionId: 'term_thread_chat_1',
    surface: 'chat_dock',
  }])
  assert.equal(useTerminalStore.getState().activeSessionId, 'term_thread_chat_1')
  assert.equal(terminalInPanel('thread_chat_1'), true)
  assert.equal(useChatStore.getState().getThreadState('thread_chat_1')?.terminalDock?.browserOpen, false)
  assert.equal(useChatStore.getState().getThreadState('thread_chat_1')?.terminalDock?.selectedTabId, 'term_thread_chat_1')
  const sessionOpenedEvent = useTerminalStore.getState().telemetryEvents.find((event) => event?.type === 'session_opened')
  assert.equal(sessionOpenedEvent?.detail?.source, 'chat_composer_rail')
})

test('terminal store resolves terminal launch defaults from saved terminal settings', async () => {
  const createCalls = []

  global.window = {
    addom: {
      terminal: {
        createSession: async (payload = {}) => {
          createCalls.push(payload)
          return {
            ok: true,
            session: {
              id: 'term_thread_settings_1',
              threadId: payload.threadId,
              cwd: payload.cwd,
              shell: payload.shell,
              cols: 120,
              rows: 40,
              status: 'running',
              outputSequence: 0,
            },
          }
        },
        focusSessionSurface: async (sessionId) => ({
          ok: true,
          session: {
            id: sessionId,
            threadId: 'thread_settings_1',
            cwd: 'C:\\repo\\packages\\web',
            cols: 120,
            rows: 40,
            status: 'running',
            outputSequence: 0,
          },
        }),
        subscribe: async () => async () => {},
        attachSession: async (sessionId) => ({
          ok: true,
          session: {
            id: sessionId,
            threadId: 'thread_settings_1',
            cwd: 'C:\\repo\\packages\\web',
            shell: 'pwsh',
            cols: 120,
            rows: 40,
            status: 'running',
            outputSequence: 0,
          },
          output: {
            chunks: [],
            nextSequence: 0,
            truncated: false,
          },
        }),
      },
    },
  }

  useSettingsStore.setState({
    coreSettings: {
      terminal: {
        defaultShell: 'pwsh',
        defaultCwdBehavior: 'editor_folder',
      },
    },
  })
  useAppStore.setState({ activeThreadId: 'thread_settings_1' })
  useTerminalStore.setState({
    hydratedProjectFolder: 'C:\\repo',
    hydratedPermissionMode: 'ask',
  })

  const sessionId = await useTerminalStore.getState().openThreadTerminal({
    threadId: 'thread_settings_1',
    projectFolder: 'C:\\repo',
    launchContext: {
      editorCwd: 'C:\\repo\\packages\\web',
      sessionCwd: 'C:\\repo\\packages\\api',
    },
  })

  assert.equal(sessionId, 'term_thread_settings_1')
  assert.deepEqual(createCalls, [{
    projectFolder: 'C:\\repo',
    cwd: 'C:\\repo\\packages\\web',
    shell: 'pwsh',
    cols: 120,
    rows: 32,
    threadId: 'thread_settings_1',
    preferredSurface: 'chat_dock',
    sessionTitle: '',
  }])
})

test('terminal store focuses an existing thread terminal instead of creating another one', async () => {
  let createCalls = 0
  const focusCalls = []

  global.window = {
    addom: {
      terminal: {
        createSession: async () => {
          createCalls += 1
          throw new Error('createSession should not be called when the thread already has a live terminal')
        },
        focusSessionSurface: async (sessionId, surface) => {
          focusCalls.push({ sessionId, surface })
          return {
            ok: true,
            session: {
              id: sessionId,
              threadId: 'thread_chat_existing',
              cwd: process.cwd(),
              cols: 120,
              rows: 40,
              status: 'running',
              outputSequence: 0,
            },
          }
        },
      },
    },
  }

  useTerminalStore.setState({
    sessions: [{
      id: 'term_existing_1',
      threadId: 'thread_chat_existing',
      cwd: process.cwd(),
      cols: 120,
      rows: 40,
      status: 'running',
      outputSequence: 0,
    }],
    activeSessionId: '',
  })
  useChatStore.getState().setTerminalDockState({
    browserOpen: true,
  }, { threadId: 'thread_chat_existing' })

  const focusedSessionId = await useTerminalStore.getState().openThreadTerminal({
    threadId: 'thread_chat_existing',
    projectFolder: process.cwd(),
    cwd: process.cwd(),
  })

  assert.equal(focusedSessionId, 'term_existing_1')
  assert.equal(createCalls, 0)
  assert.deepEqual(focusCalls, [{
    sessionId: 'term_existing_1',
    surface: 'chat_dock',
  }])
  assert.equal(useTerminalStore.getState().activeSessionId, 'term_existing_1')
  assert.equal(terminalInPanel('thread_chat_existing'), true)
  assert.equal(useChatStore.getState().getThreadState('thread_chat_existing')?.terminalDock?.browserOpen, false)
  assert.equal(useChatStore.getState().getThreadState('thread_chat_existing')?.terminalDock?.selectedTabId, 'term_existing_1')
})

test('opening the thread terminal while its live shells are still loading reuses them instead of creating another', async () => {
  let createCalls = 0
  const liveSession = {
    id: 'term_after_reload',
    threadId: 'thread_reload',
    project: process.cwd(),
    cwd: process.cwd(),
    cols: 120,
    rows: 40,
    status: 'running',
    outputSequence: 0,
  }
  global.window = {
    addom: {
      terminal: {
        // A slow runtime probe, as after a window reload.
        getRuntimeHealth: () => new Promise((resolve) => setTimeout(() => resolve({ status: 'supported' }), 50)),
        listSessions: async () => ({ ok: true, sessions: [liveSession] }),
        listArchivedSessions: async () => ({ ok: true, archives: [] }),
        subscribe: async () => () => {},
        attachSession: async () => ({ ok: true, session: liveSession, output: [] }),
        createSession: async () => {
          createCalls += 1
          return { ok: true, session: { ...liveSession, id: 'term_duplicate' } }
        },
        focusSessionSurface: async (sessionId) => ({ ok: true, session: { ...liveSession, id: sessionId } }),
      },
    },
  }

  const hydration = useTerminalStore.getState().hydratePanel({ projectFolder: process.cwd(), permissionMode: 'ask' })
  const sessionId = await useTerminalStore.getState().openThreadTerminal({
    threadId: 'thread_reload',
    projectFolder: process.cwd(),
  })
  await hydration

  assert.equal(createCalls, 0)
  assert.equal(sessionId, 'term_after_reload')
})

test('opening a restored terminal does not wait for unrelated attach snapshots', async () => {
  const attached = Promise.withResolvers()
  const attachStarted = Promise.withResolvers()
  const session = { id: 'restored', threadId: 'restored-thread', project: process.cwd(), cwd: process.cwd(), status: 'running' }
  let createCalls = 0
  global.window = { addom: { terminal: {
    getRuntimeHealth: async () => ({ status: 'supported' }),
    listSessions: async () => ({ ok: true, sessions: [session] }),
    subscribe: async () => () => {},
    attachSession: async () => { attachStarted.resolve(); await attached.promise; return { ok: true, session } },
    focusSessionSurface: async () => ({ ok: true, session }),
    createSession: async () => { createCalls += 1; return { ok: false } },
  } } }
  const hydration = useTerminalStore.getState().hydratePanel({ projectFolder: process.cwd(), permissionMode: 'ask' })
  await attachStarted.promise
  let opened = false
  const opening = useTerminalStore.getState().openThreadTerminal({ threadId: session.threadId }).then((id) => { opened = true; return id })
  await new Promise(setImmediate)
  try {
    assert.equal(opened, true, 'the session list is ready even though the attach is still pending')
    assert.equal(createCalls, 0)
  } finally {
    attached.resolve()
    await hydration
    assert.equal(await opening, session.id)
  }
})

test('opening a terminal follows a newer hydration without waiting for the superseded probe', async () => {
  const oldProbe = Promise.withResolvers()
  const session = { id: 'newest', threadId: 'newest-thread', project: process.cwd(), cwd: process.cwd(), status: 'running' }
  let probes = 0
  global.window = { addom: { terminal: {
    getRuntimeHealth: () => ++probes === 1 ? oldProbe.promise : Promise.resolve({ status: 'supported' }),
    listSessions: async () => ({ ok: true, sessions: [session] }),
    subscribe: async () => () => {},
    attachSession: async () => ({ ok: true, session }),
    focusSessionSurface: async () => ({ ok: true, session }),
  } } }
  const options = { projectFolder: process.cwd(), permissionMode: 'ask' }
  const oldHydration = useTerminalStore.getState().hydratePanel(options)
  await new Promise(setImmediate)
  let opened = false
  const opening = useTerminalStore.getState().openThreadTerminal({ threadId: session.threadId }).then((id) => { opened = true; return id })
  await useTerminalStore.getState().hydratePanel(options)
  await new Promise(setImmediate)
  try {
    assert.equal(opened, true, 'a superseded probe cannot hold the newer session list hostage')
  } finally {
    oldProbe.resolve({ status: 'supported' })
    await oldHydration
    assert.equal(await opening, session.id)
  }
})

test('a failed session list never causes a blind duplicate shell to be created', async () => {
  let createCalls = 0
  global.window = { addom: { terminal: {
    getRuntimeHealth: async () => ({ status: 'supported' }),
    listSessions: async () => { throw new Error('session list unavailable') },
    createSession: async () => { createCalls += 1; return { ok: false } },
  } } }
  const hydration = useTerminalStore.getState().hydratePanel({ projectFolder: process.cwd(), permissionMode: 'ask' })
  const sessionId = await useTerminalStore.getState().openThreadTerminal({ threadId: 'unknown-sessions' })
  await hydration
  assert.equal(createCalls, 0)
  assert.equal(sessionId, null)
  assert.equal(useTerminalStore.getState().actionError, 'session list unavailable')
})

test('terminal store replaces the local replay tail when a truncated attach snapshot reveals a sequence gap', () => {
  const merged = mergeAttachOutput({
    rawOutput: 'one-two-three',
    lastSequence: 3,
    truncated: false,
  }, {
    chunks: [
      { sequence: 5, data: 'five' },
      { sequence: 6, data: 'six' },
    ],
    nextSequence: 6,
    truncated: true,
  })

  assert.deepEqual(merged, {
    rawOutput: 'fivesix',
    lastSequence: 6,
    truncated: true,
    endOffset: 7,
    epoch: 1,
  })
})

test('terminal store counts every character received, including the ones it trims', () => {
  let state = appendOutputState(null, 'a'.repeat(TERMINAL_CLIENT_BUFFER_LIMIT), 1)
  state = appendOutputState(state, 'bc', 2)
  state = appendOutputState(state, 'late duplicate', 2)

  assert.equal(state.rawOutput.length, TERMINAL_CLIENT_BUFFER_LIMIT)
  assert.equal(state.rawOutput.endsWith('bc'), true)
  assert.equal(state.endOffset, TERMINAL_CLIENT_BUFFER_LIMIT + 2)
  assert.equal(state.epoch, 0)
})

test('terminal store appends only unseen chunks from a truncated attach snapshot without a gap', () => {
  const merged = mergeAttachOutput({
    rawOutput: 'two-three-',
    lastSequence: 3,
    truncated: true,
    endOffset: 10,
    epoch: 2,
  }, {
    chunks: [
      { sequence: 3, data: 'three-' },
      { sequence: 4, data: 'four' },
    ],
    nextSequence: 4,
    truncated: true,
  })

  assert.deepEqual(merged, {
    rawOutput: 'two-three-four',
    lastSequence: 4,
    truncated: true,
    endOffset: 14,
    epoch: 2,
  })
})

test('terminal store reflects model-driven close activity immediately', () => {
  useTerminalStore.setState({
    sessions: [{
      id: 'term_store_close_1',
      cwd: process.cwd(),
      cols: 120,
      rows: 40,
      status: 'running',
      closeRequested: false,
      outputSequence: 8,
    }],
    activeSessionId: 'term_store_close_1',
    rawOutputBySessionId: {
      term_store_close_1: {
        rawOutput: 'prompt>',
        lastSequence: 8,
        truncated: false,
      },
    },
  })

  useTerminalStore.getState().noteModelSessionActivity({
    sessionId: 'term_store_close_1',
    action: 'close',
    status: 'closing',
    closeRequested: true,
    displayName: 'term_store_close_1',
  })

  assert.equal(useTerminalStore.getState().sessions[0]?.status, 'closing')
  assert.equal(useTerminalStore.getState().sessions[0]?.closeRequested, true)

  useTerminalStore.getState().noteModelSessionActivity({
    sessionId: 'term_store_close_1',
    action: 'close',
    status: 'closed',
    closeRequested: true,
    displayName: 'term_store_close_1',
  })

  assert.deepEqual(useTerminalStore.getState().sessions, [])
  assert.equal(useTerminalStore.getState().activeSessionId, '')
  assert.equal(useTerminalStore.getState().rawOutputBySessionId.term_store_close_1, undefined)
})

test('terminal store hydrates archived sessions separately and selects archive detail in read-only mode', async () => {
  global.window = {
    addom: {
      terminal: {
        getRuntimeHealth: async () => ({
          status: 'disabled',
          reason: 'disabled_by_env',
          platform: 'win32',
        }),
        listArchivedSessions: async () => ({
          ok: true,
          archives: [{
            sessionId: 'term_archive_store_1',
            cwd: 'C:\\repo\\feature-a',
            shell: 'pwsh',
            shellKind: 'pwsh',
            status: 'ended',
            openedAt: 10,
            closedAt: 20,
            openedBy: 'model',
            closedBy: 'model',
            sessionTitle: 'Archive selection',
            outputTail: [{ sequence: 1, at: 11, data: 'done\n' }],
          }],
        }),
        getArchivedSession: async () => ({
          ok: true,
          archive: {
            sessionId: 'term_archive_store_1',
            cwd: 'C:\\repo\\feature-a',
            shell: 'pwsh',
            shellKind: 'pwsh',
            status: 'ended',
            openedAt: 10,
            closedAt: 20,
            openedBy: 'model',
            closedBy: 'model',
            sessionTitle: 'Archive selection',
            outputTail: [{ sequence: 1, at: 11, data: 'done\n' }],
          },
        }),
      },
    },
  }

  await useTerminalStore.getState().hydratePanel({
    projectFolder: 'C:\\repo',
  })

  assert.deepEqual(useTerminalStore.getState().sessions, [])
  assert.equal(useTerminalStore.getState().archivedSessions.length, 1)
  assert.equal(useTerminalStore.getState().archivedSessions[0]?.sessionId, 'term_archive_store_1')

  const selected = await useTerminalStore.getState().selectArchivedSession('term_archive_store_1')
  assert.equal(selected?.sessionId, 'term_archive_store_1')
  assert.equal(useTerminalStore.getState().activeArchivedSessionId, 'term_archive_store_1')
})

test('terminal store refreshes archived sessions when a live session closes', async () => {
  let archiveListCalls = 0
  global.window = {
    addom: {
      terminal: {
        listArchivedSessions: async () => {
          archiveListCalls += 1
          return {
            ok: true,
            archives: [{
              sessionId: 'term_store_closed_to_archive_1',
              cwd: process.cwd(),
              shell: 'bash',
              shellKind: 'bash',
              status: 'ended',
              openedAt: 1,
              closedAt: 2,
              openedBy: 'user',
              closedBy: 'user',
              outputTail: [{ sequence: 1, at: 2, data: 'archived\n' }],
            }],
          }
        },
      },
    },
  }

  useTerminalStore.setState({
    hydratedProjectFolder: process.cwd(),
    hydratedPermissionMode: 'ask',
    sessions: [{
      id: 'term_store_closed_to_archive_1',
      cwd: process.cwd(),
      cols: 120,
      rows: 40,
      status: 'running',
      outputSequence: 1,
    }],
    activeSessionId: 'term_store_closed_to_archive_1',
    rawOutputBySessionId: {
      term_store_closed_to_archive_1: {
        rawOutput: 'prompt>',
        lastSequence: 1,
        truncated: false,
      },
    },
    archivedSessions: [],
  })

  useTerminalStore.getState().applySessionEvent({
    type: 'closed',
    sessionId: 'term_store_closed_to_archive_1',
    session: {
      id: 'term_store_closed_to_archive_1',
      cwd: process.cwd(),
      cols: 120,
      rows: 40,
      status: 'closed',
      outputSequence: 1,
    },
  })

  await new Promise((resolve) => setTimeout(resolve, 0))

  assert.equal(archiveListCalls, 1)
  assert.deepEqual(useTerminalStore.getState().sessions, [])
  assert.equal(useTerminalStore.getState().archivedSessions[0]?.sessionId, 'term_store_closed_to_archive_1')
})

test('terminal store deletes archived sessions and clears the panel archive state', async () => {
  let resolveDelete
  global.window = {
    addom: {
      terminal: {
        deleteArchivedSession: () => new Promise((resolve) => {
          resolveDelete = () => resolve({
            ok: true,
            sessionId: 'term_store_delete_archive_1',
            deletedArchive: {
              sessionId: 'term_store_delete_archive_1',
            },
          })
        }),
      },
    },
  }

  useTerminalStore.setState({
    hydratedProjectFolder: process.cwd(),
    archivedSessions: [{
      sessionId: 'term_store_delete_archive_1',
      threadId: 'thread-terminal-panel',
      cwd: process.cwd(),
      shell: 'bash',
      shellKind: 'bash',
      status: 'ended',
      openedAt: 1,
      closedAt: 2,
      openedBy: 'model',
      closedBy: 'model',
    }],
    activeArchivedSessionId: 'term_store_delete_archive_1',
    expandedArchivedSessionIds: ['term_store_delete_archive_1'],
  })

  const deletePromise = useTerminalStore.getState().deleteArchivedSession('term_store_delete_archive_1')
  assert.equal(useTerminalStore.getState().archiveDeletePendingBySessionId?.['term_store_delete_archive_1'], true)
  resolveDelete()
  const deleted = await deletePromise
  assert.equal(deleted, true)
  assert.equal(useTerminalStore.getState().archiveDeletePendingBySessionId?.['term_store_delete_archive_1'], undefined)
  assert.deepEqual(useTerminalStore.getState().archivedSessions, [])
  assert.equal(useTerminalStore.getState().activeArchivedSessionId, '')
  assert.deepEqual(useTerminalStore.getState().expandedArchivedSessionIds, [])
})

test('a queued output event cannot resurrect a closed session', async () => {
  let emit
  const session = { id: 'term_closed_burst', threadId: 'thread-burst', cwd: process.cwd(), cols: 120, rows: 40, status: 'running', outputSequence: 0 }
  global.window = { addom: { terminal: {
    subscribe: async (_options, cb) => { emit = cb; return async () => {} },
    attachSession: async () => ({ ok: true, session, output: { chunks: [], nextSequence: 0, truncated: false } }),
    closeSession: async () => ({ ok: true, closed: true }),
  } } }
  useTerminalStore.setState({ sessions: [session], hydratedProjectFolder: process.cwd(), hydratedPermissionMode: 'ask' })
  await useTerminalStore.getState().ensureSessionConnected(session.id)
  emit({ type: 'data', sessionId: session.id, session: { ...session, outputSequence: 1 }, chunk: { sequence: 1, data: 'late text' } })
  await useTerminalStore.getState().closeSession(session.id)
  assert.equal(useTerminalStore.getState().sessions.length, 0)
  await new Promise(resolve => setTimeout(resolve, 0))
  assert.equal(useTerminalStore.getState().sessions.length, 0)
  assert.equal(useTerminalStore.getState().rawOutputBySessionId[session.id], undefined)
})


test('disposing subscriptions drops buffered events before a workspace reset', async () => {
  let emit
  const session = { id: 'term_disposed_burst', cwd: process.cwd(), cols: 120, rows: 40, status: 'running', outputSequence: 0 }
  global.window = { addom: { terminal: {
    subscribe: async (_options, cb) => { emit = cb; return async () => {} },
    attachSession: async () => ({ ok: true, session, output: { chunks: [], nextSequence: 0, truncated: false } }),
  } } }
  useTerminalStore.setState({ sessions: [session], hydratedProjectFolder: process.cwd(), hydratedPermissionMode: 'ask' })
  await useTerminalStore.getState().ensureSessionConnected(session.id)
  emit({ type: 'data', sessionId: session.id, session, chunk: { sequence: 1, data: 'previous workspace' } })
  await useTerminalStore.getState().disposeSubscriptions()
  useTerminalStore.getState().resetState()
  await new Promise(resolve => setTimeout(resolve, 0))
  assert.deepEqual(useTerminalStore.getState().sessions, [])
  assert.deepEqual(useTerminalStore.getState().rawOutputBySessionId, {})
})

test('a shell that will not start still opens the terminal panel, so its error shows', async () => {
  let calls = 0
  global.window = { addom: { terminal: {
    createSession: async () => { calls += 1; return { ok: false, error: 'No shell found.' } },
    subscribe: async () => async () => {},
  } } }
  useAppStore.setState({ activeThreadId: 'thread_fail_1' })
  // Earlier tests leave a panel hydration behind; this one starts with the panel ready.
  const { whenPanelHydrated } = useTerminalStore.getState()
  useTerminalStore.setState({ hydratedProjectFolder: process.cwd(), hydratedPermissionMode: 'ask', sessions: [], actionError: '',
    whenPanelHydrated: async () => true })
  try {
    for (const open of ['openThreadTerminal', 'openNewThreadTerminal']) {
      const threadId = `thread_fail_${open}`
      const sessionId = await useTerminalStore.getState()[open]({ threadId, projectFolder: process.cwd(), cwd: process.cwd(), permissionMode: 'ask' })
      assert.equal(sessionId, null, open)
      assert.notEqual(useTerminalStore.getState().actionError, '', open)
      assert.equal(terminalInPanel(threadId), true, open)
    }
    assert.equal(calls, 2, 'each entry tried to start the shell')
  } finally {
    useTerminalStore.setState({ whenPanelHydrated })
  }
})
