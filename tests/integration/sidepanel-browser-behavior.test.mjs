import test, { after, afterEach, before } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'
import {
  CHAT_COMPANION_AREA_BOTTOM,
  CHAT_COMPANION_AREA_TOP,
  CHAT_COMPANION_GIT,
  CHAT_COMPANION_JOBS,
  createDocumentCompanionView,
  createPreviewCompanionView,
  createTerminalCompanionView,
  isChatCompanionViewVisible,
} from '../../src/renderer/components/chat/chat-companion-state.mjs'
import {
  reconcileBrowserPageViews,
} from '../../src/renderer/components/chat/browser-page-views.mjs'
import useAppStore from '../../src/renderer/store/useAppStore.js'
import useBrowserPreviewStore from '../../src/renderer/store/useBrowserPreviewStore.js'
import { clearRecordingBrowserData, recordSessionOrigin } from '../../src/main/tools/browser-recording-data.mjs'
import {
  addSessionTab,
  listSessionTabs,
  watchSessionTabs,
} from '../../src/main/tools/browser-tool-tabs.mjs'
import {
  browserUserSettings,
  clearSavedBrowserPartitionsInProfile,
  listSavedBrowserPartitions,
  savedBrowserPartitionName,
  updateBrowserUserSettings,
} from '../../src/main/tools/browser-user-settings.mjs'
import { isUserBlockedSite } from '../../src/main/tools/browser-tool-policy.mjs'
import { getSettings, setSettingsPatch } from '../../src/main/settings.mjs'
import { registerBrowserPreviewHandlers } from '../../src/main/ipc-handlers/browser-preview.mjs'
import {
  isBrowserLauncherAtPageLimit,
  openLauncherBrowserPage,
} from '../../src/renderer/components/chat/use-panel-launcher.mjs'
import { createRendererTranslator } from '../../src/renderer/i18n/index.mjs'

let ChatCompanionAreaHeader = null
const originalWindow = globalThis.window
const originalUserDataOverride = process.env.ADDOM_USER_DATA_PATH

before(async () => {
  const headerMod = await ssrLoadRendererModule('/components/chat/ChatCompanionAreaHeader.jsx')
  ChatCompanionAreaHeader = headerMod?.default || null
})

after(async () => {
  await closeViteSsrLoader()
})

afterEach(() => {
  globalThis.window = originalWindow
  if (originalUserDataOverride === undefined) delete process.env.ADDOM_USER_DATA_PATH
  else process.env.ADDOM_USER_DATA_PATH = originalUserDataOverride
  useAppStore.setState(useAppStore.getInitialState(), true)
  useBrowserPreviewStore.setState(useBrowserPreviewStore.getInitialState(), true)
  updateBrowserUserSettings({})
})

function previewState(threadId, tabs, { open = true, maxTabs = 10 } = {}) {
  return {
    threadId,
    open,
    maxTabs,
    tabs: tabs.map((tab) => ({
      id: tab.id,
      title: tab.title || `Page ${tab.id}`,
      url: tab.url || `https://example.test/${tab.id}`,
      active: Boolean(tab.active),
    })),
  }
}

function previewIpcHarness({ clearSavedData } = {}) {
  const handlers = new Map()
  const listeners = new Map()
  const sender = Object.assign(new EventEmitter(), {
    mainFrame: {},
    send() {},
    isDestroyed: () => false,
    getZoomFactor: () => 1,
  })
  registerBrowserPreviewHandlers({
    ipcMain: { handle: (key, fn) => handlers.set(key, fn), on: (key, fn) => listeners.set(key, fn) },
    getMainWindow: () => ({ webContents: sender, getContentSize: () => [1280, 800] }),
    clearSavedData,
  })
  const event = { sender, senderFrame: sender.mainFrame }
  return {
    invoke: (name, payload) => handlers.get(`v1:browser-preview:${name}`)(event, payload),
  }
}

// ---------------------------------------------------------------------------
// Sidepanel collapse & thread-state preservation
// ---------------------------------------------------------------------------

test('switching threads keeps an open sidepanel open on surviving tabs and restores thread-owned split state', () => {
  const app = useAppStore.getState()
  const jobs = { key: CHAT_COMPANION_JOBS, type: CHAT_COMPANION_JOBS, label: 'Commands', area: CHAT_COMPANION_AREA_TOP }
  const git = { key: CHAT_COMPANION_GIT, type: CHAT_COMPANION_GIT, label: 'Git', area: CHAT_COMPANION_AREA_TOP }
  const plan = createDocumentCompanionView({
    sourceKind: 'managed_plan',
    projectRoot: '/repo-a',
    threadId: 'thread_a',
    planId: 'plan_a',
  })
  const terminal = createTerminalCompanionView({ threadId: 'thread_a' })

  app.setActiveWorkspaceTarget({ projectId: 'proj_a', projectFolder: '/repo-a', threadId: 'thread_a', workspaceViewMode: 'workspace' })
  useAppStore.setState((state) => ({
    ...state,
    chatCompanionViews: [
      jobs,
      git,
      { ...plan, area: CHAT_COMPANION_AREA_TOP },
      { ...terminal, area: CHAT_COMPANION_AREA_BOTTOM },
    ],
    activeChatCompanion: plan.key,
    chatCompanionAreaKeys: { top: plan.key, bottom: terminal.key },
  }))

  // Switch to thread B which has no plan or terminal: panel must stay OPEN on surviving shared tabs.
  useAppStore.getState().setActiveThreadId('thread_b')
  let state = useAppStore.getState()
  assert.equal(state.activeChatCompanion, CHAT_COMPANION_JOBS)
  assert.deepEqual(state.chatCompanionViews.map((v) => v.key), [CHAT_COMPANION_JOBS, CHAT_COMPANION_GIT])
  assert.equal(state.chatCompanionEmptyOpen, false)

  // Focus Git in thread B, then return to thread A: thread A's Plan + Terminal split returns intact.
  state.activateChatCompanionView(CHAT_COMPANION_GIT)
  useAppStore.getState().setActiveThreadId('thread_a')
  state = useAppStore.getState()
  assert.equal(state.activeChatCompanion, plan.key)
  assert.deepEqual(state.chatCompanionAreaKeys, { top: plan.key, bottom: terminal.key })
  assert.equal(isChatCompanionViewVisible({ activeKey: state.activeChatCompanion, areaKeys: state.chatCompanionAreaKeys }, plan.key), true)
  assert.equal(isChatCompanionViewVisible({ activeKey: state.activeChatCompanion, areaKeys: state.chatCompanionAreaKeys }, terminal.key), true)

  // Switch back to thread B: thread B remembers its Git selection.
  useAppStore.getState().setActiveThreadId('thread_b')
  state = useAppStore.getState()
  assert.equal(state.activeChatCompanion, CHAT_COMPANION_GIT)
  assert.equal(state.chatCompanionAreaKeys.top, CHAT_COMPANION_GIT)
})

test('leaving a thread with only thread-owned tabs keeps the empty panel open and reopens on return', () => {
  const planA = createDocumentCompanionView({
    sourceKind: 'managed_plan',
    projectRoot: '/repo-a',
    threadId: 'thread_a',
    planId: 'plan_a',
  })
  const app = useAppStore.getState()
  app.setActiveWorkspaceTarget({ projectId: 'proj_a', projectFolder: '/repo-a', threadId: 'thread_a', workspaceViewMode: 'workspace' })
  useAppStore.setState((state) => ({
    ...state,
    chatCompanionViews: [{ ...planA, area: CHAT_COMPANION_AREA_TOP }],
    activeChatCompanion: planA.key,
    chatCompanionAreaKeys: { top: planA.key, bottom: '' },
  }))

  // Switch to thread B (no surviving views): panel remains open in empty-launcher state instead of collapsing.
  useAppStore.getState().setActiveThreadId('thread_b')
  let state = useAppStore.getState()
  assert.equal(state.activeChatCompanion, '')
  assert.equal(state.chatCompanionViews.length, 0)
  assert.equal(state.chatCompanionEmptyOpen, true)

  // Return to thread A: planA returns and clears chatCompanionEmptyOpen.
  useAppStore.getState().setActiveThreadId('thread_a')
  state = useAppStore.getState()
  assert.equal(state.activeChatCompanion, planA.key)
  assert.equal(state.chatCompanionEmptyOpen, false)
})

test('an intentionally hidden sidepanel stays hidden across thread switches', () => {
  const app = useAppStore.getState()
  app.setActiveWorkspaceTarget({ projectId: 'proj_a', projectFolder: '/repo-a', threadId: 'thread_a', workspaceViewMode: 'workspace' })
  app.setActiveChatCompanion(CHAT_COMPANION_GIT)
  app.toggleChatCompanionPanel()
  assert.equal(useAppStore.getState().activeChatCompanion, '')
  assert.equal(useAppStore.getState().chatCompanionEmptyOpen, false)

  useAppStore.getState().setActiveThreadId('thread_b')
  assert.equal(useAppStore.getState().activeChatCompanion, '')
  assert.equal(useAppStore.getState().chatCompanionEmptyOpen, false)
})

// "Back to chat" hides the panel instead of closing the view

test('Back to chat hides the panel without closing the active browser page, while Close closes once', () => {
  assert.equal(typeof ChatCompanionAreaHeader, 'function')
  const pageView = createPreviewCompanionView({ threadId: 'review', tabId: 1, label: 'Example' })
  const html = renderToStaticMarkup(React.createElement(ChatCompanionAreaHeader, {
    area: CHAT_COMPANION_AREA_TOP,
    views: [{ ...pageView, area: CHAT_COMPANION_AREA_TOP }],
    currentView: { ...pageView, area: CHAT_COMPANION_AREA_TOP },
    canToggleMode: false,
    showBackToChat: true,
    onHidePanel: () => {},
    onCloseView: () => {},
  }))
  assert.match(html, /data-ui="chat-companion-back-to-chat"/)
  assert.match(html, /data-companion-tab-close="preview:review\/1"/)

  // Verify ChatCompanionShell forwards onHidePanel and Back to chat invokes onHidePanel, not onCloseView.
  const shellSource = fs.readFileSync(path.resolve('src/renderer/components/chat/ChatCompanionShell.jsx'), 'utf8')
  const headerSource = fs.readFileSync(path.resolve('src/renderer/components/chat/ChatCompanionAreaHeader.jsx'), 'utf8')
  assert.match(shellSource, /onActivate,\s*onHidePanel,\s*onCloseView:/)
  assert.match(headerSource, /data-ui="chat-companion-back-to-chat"[\s\S]*?onClick=\{onHidePanel\}/)

  // Full store lifecycle: hide preserves tab ID & URL with 0 close calls; reopen restores it; close calls browser close once.
  const closeCalls = []
  globalThis.window = {
    addom: {
      browserPreview: {
        tab: async (tid, action, tabId) => {
          closeCalls.push({ tid, action, tabId })
          return { ok: true, state: previewState(tid, [], { open: false }) }
        },
      },
    },
  }
  const state = previewState('review', [{ id: 1, active: true, title: 'Example', url: 'https://example.test/home' }])
  useAppStore.getState().setActiveThreadId('review')
  useAppStore.getState().openChatCompanionPreview('review')
  useBrowserPreviewStore.getState().receivePreviewState(state)
  useAppStore.getState().reconcileBrowserPageViews('review', state, 0)
  assert.equal(useAppStore.getState().activeChatCompanion, pageView.key)

  // Hiding via panel hide leaves browser open with zero close calls.
  useAppStore.getState().toggleChatCompanionPanel()
  assert.equal(useAppStore.getState().activeChatCompanion, '')
  assert.equal(closeCalls.length, 0)

  // Reopening brings back the same tab ID and URL.
  useAppStore.getState().toggleChatCompanionPanel()
  assert.equal(useAppStore.getState().activeChatCompanion, pageView.key)
  assert.equal(useBrowserPreviewStore.getState().statesByThreadId.review.tabs[0].url, 'https://example.test/home')

  // Closing the tab explicitly sends exactly one browser close IPC call.
  useAppStore.getState().closeChatCompanionView(pageView.key)
  assert.deepEqual(closeCalls, [{ tid: 'review', action: 'close', tabId: 1 }])
})

// Clear browsing data in recording sessions

test('clearRecordingBrowserData clears storage, cache, sessionStorage, history, and closed-tab origins while keeping tabs intact', async () => {
  const context = new EventEmitter()
  const cdpCalls = []
  const sessionStorageClears = []
  let setStorageStateArg = null

  function createFakePage(initialUrl, { opaque = false } = {}) {
    const page = new EventEmitter()
    let currentUrl = initialUrl
    let closed = false
    const mainFrame = {
      url: () => currentUrl,
      isDetached: () => false,
      evaluate: async (fn) => {
        if (opaque) throw new Error('SecurityError: opaque origin')
        sessionStorageClears.push(currentUrl)
        return fn.toString()
      },
    }
    page.mainFrame = () => mainFrame
    page.frames = () => [mainFrame]
    page.url = () => currentUrl
    page.title = async () => 'Recorded'
    page.opener = async () => null
    page.isClosed = () => closed
    page.setViewportSize = async () => {}
    page.navigate = (nextUrl) => {
      currentUrl = nextUrl
      page.emit('framenavigated', mainFrame)
    }
    page.close = async () => {
      closed = true
      page.emit('close')
    }
    return page
  }

  const openPages = []
  context.pages = () => openPages.filter((p) => !p.isClosed())
  context.cookies = async () => [{ name: 'review_session', value: 'sample', domain: 'review.test', secure: true }]
  context.storageState = async () => ({ origins: [{ origin: 'https://storage.test' }] })
  context.setStorageState = async (state) => {
    setStorageStateArg = state
    // Simulate Playwright creating a temporary page during setStorageState.
    const temp = createFakePage('about:blank', { opaque: true })
    openPages.push(temp)
    context.emit('page', temp)
    await temp.close()
  }
  context.newCDPSession = async (page) => ({
    send: async (method, params) => { cdpCalls.push({ page: page.url(), method, params }) },
    detach: async () => {},
  })

  const session = {
    key: 'recording-thread',
    browser: { isConnected: () => true },
    context,
    page: null,
    tabs: [],
    isRecording: true,
    visitedOrigins: new Set(),
  }
  watchSessionTabs(session, context, {
    onFrameNavigated: (current, frame) => recordSessionOrigin(current, frame?.url?.()),
  })

  const page1 = createFakePage('about:blank')
  const page2 = createFakePage('about:blank')
  const closedPage = createFakePage('about:blank')
  openPages.push(page1, page2, closedPage)
  addSessionTab(session, page1)
  addSessionTab(session, page2)
  addSessionTab(session, closedPage)
  session.page = page1

  page1.navigate('https://open-one.test/app')
  page2.navigate('https://open-two.test/dashboard')
  closedPage.navigate('https://closed-origin.test/secret')
  await closedPage.close()

  const tabsBefore = listSessionTabs(session).map((tab) => tab.id)
  assert.deepEqual(tabsBefore, [1, 2])

  await clearRecordingBrowserData(session)

  assert.deepEqual(setStorageStateArg, { cookies: [], origins: [] })
  assert.ok(cdpCalls.some((c) => c.method === 'Network.clearBrowserCache'))
  assert.ok(cdpCalls.some((c) => c.method === 'Storage.clearCookies'))
  const clearedOrigins = new Set(cdpCalls.filter((c) => c.method === 'Storage.clearDataForOrigin').map((c) => c.params.origin))
  for (const expected of ['https://open-one.test', 'https://open-two.test', 'https://closed-origin.test', 'https://storage.test', 'https://review.test']) {
    assert.ok(clearedOrigins.has(expected), `expected origin cleared: ${expected}`)
  }
  assert.deepEqual(
    cdpCalls.filter((c) => c.method === 'Page.resetNavigationHistory').map((c) => c.page).sort(),
    ['https://open-one.test/app', 'https://open-two.test/dashboard'],
  )
  assert.deepEqual(sessionStorageClears.sort(), ['https://open-one.test/app', 'https://open-two.test/dashboard'])
  // Temporary page must not alter tab IDs, active tab, or recording status.
  assert.deepEqual(listSessionTabs(session).map((tab) => tab.id), [1, 2])
  assert.equal(session.page, page1)
  assert.equal(session.isRecording, true)
  assert.equal(session.clearingData, false)

  // Errors during clearing propagate so IPC reports failure.
  context.newCDPSession = async () => ({
    send: async (method) => { if (method === 'Network.clearBrowserCache') throw new Error('cache_clear_failed') },
    detach: async () => {},
  })
  await assert.rejects(() => clearRecordingBrowserData(session), /cache_clear_failed/)
  assert.equal(session.clearingData, false)
})

// Reveal the active agent page without a flip to the placeholder

test('openChatCompanionPreview activates the backend active page directly without creating a placeholder', () => {
  const threadId = 'thread_reveal'
  useAppStore.getState().setActiveThreadId(threadId)
  useAppStore.getState().openChatCompanionPreview(threadId)
  const state = previewState(threadId, [
    { id: 1, active: true, title: 'One' },
    { id: 2, active: false, title: 'Two' },
  ])
  useBrowserPreviewStore.getState().receivePreviewState(state)
  useAppStore.getState().reconcileBrowserPageViews(threadId, state, 0)

  // Hide panel, then explicitly reveal: page 1 must become active directly with zero placeholder tabs.
  useAppStore.getState().toggleChatCompanionPanel()
  assert.equal(useAppStore.getState().activeChatCompanion, '')

  useAppStore.getState().openChatCompanionPreview(threadId)
  const revealed = useAppStore.getState()
  const expectedKey = createPreviewCompanionView({ threadId, tabId: 1 }).key
  assert.equal(revealed.activeChatCompanion, expectedKey)
  assert.equal(revealed.chatCompanionViews.some((v) => v.type === 'preview' && !v.tabId), false)

  // Fresh thread without pages yet still opens the placeholder view.
  useAppStore.getState().setActiveThreadId('thread_fresh')
  useAppStore.getState().openChatCompanionPreview('thread_fresh')
  const fresh = useAppStore.getState()
  assert.equal(fresh.activeChatCompanion, createPreviewCompanionView({ threadId: 'thread_fresh' }).key)
})

// A page switch in the background keeps the panel hidden when the user hid it

test('background browser page switch keeps a hidden panel hidden and updates hidden focus only when hidden from browser', () => {
  const threadId = 'thread_hidden'
  useAppStore.getState().setActiveThreadId(threadId)
  const state1 = previewState(threadId, [
    { id: 1, active: true, title: 'One' },
    { id: 2, active: false, title: 'Two' },
  ])
  const state2 = previewState(threadId, [
    { id: 1, active: false, title: 'One' },
    { id: 2, active: true, title: 'Two' },
  ])
  const page1Key = createPreviewCompanionView({ threadId, tabId: 1 }).key
  const page2Key = createPreviewCompanionView({ threadId, tabId: 2 }).key

  // Scenario A: hidden from browser page 1 -> background switch to page 2 stays hidden; reopen shows page 2.
  useAppStore.getState().openChatCompanionPreview(threadId)
  useBrowserPreviewStore.getState().receivePreviewState(state1)
  useAppStore.getState().reconcileBrowserPageViews(threadId, state1, 0)
  assert.equal(useAppStore.getState().activeChatCompanion, page1Key)
  useAppStore.getState().toggleChatCompanionPanel()
  assert.equal(useAppStore.getState().activeChatCompanion, '')

  useBrowserPreviewStore.getState().receivePreviewState(state2)
  useAppStore.getState().reconcileBrowserPageViews(threadId, state2, 1)
  assert.equal(useAppStore.getState().activeChatCompanion, '', 'ordinary page update must not reopen hidden panel')

  useAppStore.getState().toggleChatCompanionPanel()
  assert.equal(useAppStore.getState().activeChatCompanion, page2Key)

  // Scenario B: hidden from Git -> background switch to page 1 stays hidden; reopen returns to Git.
  useAppStore.getState().setActiveChatCompanion(CHAT_COMPANION_GIT)
  useAppStore.getState().toggleChatCompanionPanel()
  assert.equal(useAppStore.getState().activeChatCompanion, '')

  useBrowserPreviewStore.getState().receivePreviewState(state1)
  useAppStore.getState().reconcileBrowserPageViews(threadId, state1, 2)
  assert.equal(useAppStore.getState().activeChatCompanion, '')

  useAppStore.getState().toggleChatCompanionPanel()
  assert.equal(useAppStore.getState().activeChatCompanion, CHAT_COMPANION_GIT)

  // Scenario C: explicit reveal still opens immediately.
  useAppStore.getState().toggleChatCompanionPanel()
  useAppStore.getState().openChatCompanionPreview(threadId)
  assert.equal(useAppStore.getState().activeChatCompanion, page1Key)
})

// Browser settings are read from a cache, not on every request

test('blocked-site decisions perform zero settings file reads and reflect successful writes while preserving snapshot on write failure', async (t) => {
  const tempProfile = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-browser-settings-cache-'))
  t.after(() => fs.rmSync(tempProfile, { recursive: true, force: true }))
  process.env.ADDOM_USER_DATA_PATH = tempProfile

  updateBrowserUserSettings(getSettings().browser)

  let fsReads = 0
  const origRead = fs.readFileSync
  const origStat = fs.statSync
  t.mock.method(fs, 'readFileSync', (...args) => {
    if (String(args[0] || '').includes('settings.json')) fsReads += 1
    return origRead.apply(fs, args)
  })
  t.mock.method(fs, 'statSync', (...args) => {
    if (String(args[0] || '').includes('settings.json')) fsReads += 1
    return origStat.apply(fs, args)
  })

  for (let i = 0; i < 100; i += 1) {
    assert.equal(isUserBlockedSite(`https://site-${i}.example.com/resource.js`), false)
  }
  assert.equal(fsReads, 0, '100 blocked-site decisions must make 0 settings.json reads')

  // Block a site via Settings patch: immediately reflected in snapshot.
  await setSettingsPatch({ browser: { blockedSites: ['blocked.example.com'] } })
  assert.equal(isUserBlockedSite('https://sub.blocked.example.com/script.js'), true)
  assert.deepEqual(browserUserSettings().blockedSites, ['blocked.example.com'])

  // Unblock via Settings patch: immediately cleared.
  await setSettingsPatch({ browser: { blockedSites: [] } })
  assert.equal(isUserBlockedSite('https://sub.blocked.example.com/script.js'), false)

  // Failed settings write must preserve the last accepted snapshot.
  await setSettingsPatch({ browser: { blockedSites: ['keep-me.example.com'] } })
  assert.equal(isUserBlockedSite('https://keep-me.example.com/'), true)
  const origWrite = fs.writeFileSync
  const writeMock = t.mock.method(fs, 'writeFileSync', (...args) => {
    if (String(args[0] || '').includes('settings.json')) {
      throw Object.assign(new Error('disk full'), { code: 'ENOSPC' })
    }
    return origWrite.apply(fs, args)
  })
  await assert.rejects(() => setSettingsPatch({ browser: { blockedSites: ['never-saved.example.com'] } }), /disk full/)
  writeMock.mock.restore()
  assert.deepEqual(browserUserSettings().blockedSites, ['keep-me.example.com'])
  assert.equal(isUserBlockedSite('https://keep-me.example.com/'), true)
  assert.equal(isUserBlockedSite('https://never-saved.example.com/'), false)
})

// Browser tab order follows the dock, and the dock follows it

test('reordering browser tabs in the dock syncs backend order, ignores non-browser slots, handles rapid drags, and restores on failure', async () => {
  const threadId = 'thread_order'
  const doc = createDocumentCompanionView({ projectId: 'proj_1', filePath: 'README.md' })
  const p1 = createPreviewCompanionView({ threadId, tabId: 1, label: 'One' })
  const p2 = createPreviewCompanionView({ threadId, tabId: 2, label: 'Two' })

  const deferreds = []
  const tabCalls = []
  globalThis.window = {
    addom: {
      browserPreview: {
        tab: (tid, action, tabId, index) => {
          tabCalls.push({ tid, action, tabId, index })
          let resolve
          const promise = new Promise((res) => { resolve = res })
          deferreds.push({ resolve })
          return promise
        },
      },
    },
  }

  useAppStore.getState().setActiveThreadId(threadId)
  const initialState = previewState(threadId, [
    { id: 1, active: true, title: 'One' },
    { id: 2, active: false, title: 'Two' },
  ])
  useBrowserPreviewStore.getState().receivePreviewState(initialState)
  useAppStore.setState((state) => ({
    ...state,
    chatCompanionViews: [
      { ...p1, area: CHAT_COMPANION_AREA_TOP },
      { ...doc, area: CHAT_COMPANION_AREA_TOP },
      { ...p2, area: CHAT_COMPANION_AREA_TOP },
    ],
    activeChatCompanion: p1.key,
    chatCompanionAreaKeys: { top: p1.key, bottom: '' },
  }))

  // Move 1: drag p2 to dock index 0 -> relative browser index is 0 (doc does not count).
  useAppStore.getState().moveChatCompanionView(p2.key, 0)
  assert.deepEqual(useAppStore.getState().chatCompanionViews.map((v) => v.key), [p2.key, p1.key, doc.key])
  assert.deepEqual(tabCalls[0], { tid: threadId, action: 'move', tabId: 2, index: 0 })

  // Move 2 (rapid, before Move 1 resolves): drag p1 back to dock index 0 -> browser index 0.
  useAppStore.getState().moveChatCompanionView(p1.key, 0)
  assert.deepEqual(useAppStore.getState().chatCompanionViews.map((v) => v.key), [p1.key, p2.key, doc.key])
  assert.deepEqual(tabCalls[1], { tid: threadId, action: 'move', tabId: 1, index: 0 })

  // Late reply from Move 1 arrives with [2, 1]: must NOT overwrite Move 2's [1, 2]!
  deferreds[0].resolve({
    ok: true,
    state: previewState(threadId, [{ id: 2, active: false }, { id: 1, active: true }]),
  })
  await new Promise((r) => setTimeout(r, 10))
  assert.deepEqual(useAppStore.getState().chatCompanionViews.map((v) => v.key), [p1.key, p2.key, doc.key])

  // Move 2 resolves with [1, 2].
  deferreds[1].resolve({
    ok: true,
    state: previewState(threadId, [{ id: 1, active: true }, { id: 2, active: false }]),
  })
  await new Promise((r) => setTimeout(r, 10))
  assert.deepEqual(useAppStore.getState().chatCompanionViews.map((v) => v.key), [p1.key, p2.key, doc.key])

  // Inbound backend reorder [2, 1] with Document between browser slots keeps Document in slot 1.
  const interleaved = {
    views: [
      { ...p1, area: CHAT_COMPANION_AREA_TOP },
      { ...doc, area: CHAT_COMPANION_AREA_TOP },
      { ...p2, area: CHAT_COMPANION_AREA_TOP },
    ],
    activeKey: doc.key,
    areaKeys: { top: doc.key, bottom: '' },
  }
  const reordered = reconcileBrowserPageViews(interleaved, {
    threadId,
    state: previewState(threadId, [
      { id: 2, active: false, title: 'Two' },
      { id: 1, active: true, title: 'One' },
    ]),
    previousActiveId: 1,
  })
  assert.deepEqual(reordered.views.map((v) => v.key), [p2.key, doc.key, p1.key])
  assert.equal(reordered.activeKey, doc.key)

  // Refused move restores backend order and requests an alert dialog.
  useAppStore.getState().moveChatCompanionView(p2.key, 0)
  deferreds[2].resolve({ ok: false, error: 'browser_tabs_not_saved' })
  await new Promise((r) => setTimeout(r, 10))
  assert.deepEqual(useAppStore.getState().chatCompanionViews.map((v) => v.key), [p1.key, p2.key, doc.key])
  assert.ok(useAppStore.getState().confirmDialog, 'failed move must surface an alert dialog')
  useAppStore.getState().resolveConfirmDialog(true)
})

// A failure to list saved browser data is reported

test('saved partition enumeration ignores ENOENT, clears closed-thread partitions, and reports EACCES/EIO via IPC', async (t) => {
  const enoent = Object.assign(new Error('missing'), { code: 'ENOENT' })
  assert.deepEqual(await listSavedBrowserPartitions({ userDataPath: '/missing', readdir: async () => { throw enoent } }), [])

  for (const code of ['EACCES', 'EIO']) {
    const err = Object.assign(new Error(`failed ${code}`), { code })
    await assert.rejects(() => listSavedBrowserPartitions({ userDataPath: '/locked', readdir: async () => { throw err } }), { code })
    const h = previewIpcHarness({
      clearSavedData: () => clearSavedBrowserPartitionsInProfile({
        userDataPath: '/locked',
        readdir: async () => { throw err },
        clearPartition: async () => {},
      }),
    })
    const res = await h.invoke('clear-data')
    assert.equal(res.ok, false, `${code} must return ok: false through IPC`)
  }

  // Real temporary profile directory with a saved partition for a closed thread.
  const tempProfile = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-saved-partitions-'))
  t.after(() => fs.rmSync(tempProfile, { recursive: true, force: true }))
  const closedThreadPartition = savedBrowserPartitionName('closed-thread-42')
  fs.mkdirSync(path.join(tempProfile, 'Partitions', closedThreadPartition), { recursive: true })
  fs.mkdirSync(path.join(tempProfile, 'Partitions', 'unrelated-folder'), { recursive: true })

  const cleared = []
  const h = previewIpcHarness({
    clearSavedData: () => clearSavedBrowserPartitionsInProfile({
      userDataPath: tempProfile,
      clearPartition: async (name) => { cleared.push(name) },
    }),
  })
  const okRes = await h.invoke('clear-data')
  assert.equal(okRes.ok, true)
  assert.deepEqual(cleared, [closedThreadPartition])
})

test('kept site data stays under the Windows path limit in a profile with a long path', () => {
  const profile = `C:\\Users\\${'u'.repeat(12)}\\AppData\\Local\\Packages\\${'p'.repeat(30)}\\LocalCache\\Roaming\\addom`
  const deepestFile = `Service Worker\\CacheStorage\\${'0'.repeat(40)}\\${'0'.repeat(36)}\\index-dir\\the-real-index`
  const file = [profile, 'Partitions', savedBrowserPartitionName('thread_1'), deepestFile].join('\\')
  assert.ok(file.length < 260, `${file.length} characters`)
  assert.notEqual(savedBrowserPartitionName('thread_1'), savedBrowserPartitionName('thread_2'))
})

// Explain why a new browser page cannot open at the limit or after an error

test('panel launcher disables new browser pages at the 10-page limit, re-enables below limit, and alerts on creation error', async () => {
  const threadId = 'thread_limit'
  const t = createRendererTranslator({ locale: 'en' })
  const tenTabs = Array.from({ length: 10 }, (_, idx) => ({ id: idx + 1, active: idx === 0, title: `Tab ${idx + 1}` }))
  const fullState = previewState(threadId, tenTabs, { maxTabs: 10 })
  useAppStore.getState().setActiveThreadId(threadId)
  useAppStore.getState().openChatCompanionPreview(threadId)
  useBrowserPreviewStore.getState().receivePreviewState(fullState)
  useAppStore.getState().reconcileBrowserPageViews(threadId, fullState, 0)

  assert.equal(
    isBrowserLauncherAtPageLimit({ views: useAppStore.getState().chatCompanionViews, threadId, preview: fullState }),
    true,
  )
  assert.equal(t('core:panelLauncher.pageLimit', { count: 10 }), '10 pages max')

  let ipcCalls = 0
  const alerts = []
  const blockedResult = await openLauncherBrowserPage({
    threadId,
    t,
    previewApi: { tab: async () => { ipcCalls += 1; return { ok: true } } },
    alert: async (payload) => { alerts.push(payload) },
  })
  assert.equal(blockedResult.ok, false)
  assert.equal(ipcCalls, 0, 'at page limit, launcher must send zero IPC calls')
  assert.equal(alerts.length, 0)

  // Closing one page drops below limit: creation works again.
  const nineState = previewState(threadId, tenTabs.slice(0, 9), { maxTabs: 10 })
  useBrowserPreviewStore.getState().receivePreviewState(nineState)
  useAppStore.getState().reconcileBrowserPageViews(threadId, nineState, 1)
  assert.equal(
    isBrowserLauncherAtPageLimit({ views: useAppStore.getState().chatCompanionViews, threadId, preview: nineState }),
    false,
  )

  // Below limit, a backend browser_tabs_not_saved failure surfaces a localized alert and preserves tab count.
  const saveFailResult = await openLauncherBrowserPage({
    threadId,
    t,
    previewApi: { tab: async () => { ipcCalls += 1; return { ok: false, error: 'browser_tabs_not_saved' } } },
    alert: async (payload) => { alerts.push(payload) },
  })
  assert.equal(saveFailResult.ok, false)
  assert.equal(ipcCalls, 1)
  assert.equal(alerts.length, 1)
  assert.equal(alerts[0].title, "Couldn't open a new page")
  assert.equal(alerts[0].message, "Couldn't save the browser tabs, so no new tab was opened.")
  assert.equal(useBrowserPreviewStore.getState().statesByThreadId[threadId].tabs.length, 9)

  // A successful creation updates preview state.
  const createdResult = await openLauncherBrowserPage({
    threadId,
    t,
    previewApi: { tab: async () => { ipcCalls += 1; return { ok: true, state: fullState } } },
    alert: async (payload) => { alerts.push(payload) },
  })
  assert.equal(createdResult.ok, true)
  assert.equal(useBrowserPreviewStore.getState().statesByThreadId[threadId].tabs.length, 10)
})
