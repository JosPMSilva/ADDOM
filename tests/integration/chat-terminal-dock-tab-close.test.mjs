import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

let ChatTerminalDockTitleArea = null
let ShellPicker = null
let ChatTerminalDock, terminalStore, chatStore, appStore

before(async () => {
  ChatTerminalDockTitleArea = (await ssrLoadRendererModule('/components/chat/ChatTerminalDockTitleArea.jsx'))?.default || null
  ShellPicker = (await ssrLoadRendererModule('/components/chat/ChatTerminalDockShellPicker.jsx'))?.default || null
  ChatTerminalDock = (await ssrLoadRendererModule('/components/chat/ChatTerminalDock.jsx')).default
  terminalStore = (await ssrLoadRendererModule('/store/useTerminalStore.js')).default
  chatStore = (await ssrLoadRendererModule('/store/useChatStore.js')).default
  appStore = (await ssrLoadRendererModule('/store/useAppStore.js')).default
})

after(async () => {
  await closeViteSsrLoader()
})

const sessionTab = (id, label, closeCapability = true) => ({
  id,
  key: `session:${id}`,
  label,
  kind: 'session',
  session: { id, closeCapability },
})
const tabs = [
  sessionTab('term_a', 'cmd 1'),
  sessionTab('term_b', 'cmd 2'),
  sessionTab('term_ended', 'cmd 3', false),
  { id: 'approval:x', key: 'approval:x', label: 'Approval', kind: 'pending', approval: { approvalId: 'x' } },
]

function props(overrides = {}) {
  return {
    labels: { closeSession: 'Close session', shellsMenu: 'Shells', unread: 'Unread', newTerminal: 'New terminal', browseSessions: 'Browse sessions' },
    selectedTab: tabs[0],
    showTabs: true,
    tabs,
    resolvedSelectedTabId: 'term_a',
    onSelectTab: () => {},
    onCloseTab: () => {},
    ...overrides,
  }
}

// Calls the component once with a minimal hook dispatcher, so its handlers can be driven
// without a DOM.
function renderTree(element, { open = false } = {}) {
  const internals = React.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE
  const previous = internals.H
  internals.H = {
    // `open` renders the shell picker with its menu showing.
    useState: (initial) => [open && initial === false ? true : (typeof initial === 'function' ? initial() : initial), () => {}],
    useId: () => 'shell-menu',
    useMemo: (factory) => factory(),
    useCallback: (callback) => callback,
    useRef: (initial) => ({ current: initial }),
    useEffect: () => {},
    useLayoutEffect: () => {},
    useInsertionEffect: () => {},
    useDebugValue: () => {},
    useSyncExternalStore: (_subscribe, getSnapshot) => getSnapshot(),
  }
  try {
    return element.type(element.props)
  } finally {
    internals.H = previous
  }
}

function findAll(node, predicate, found = []) {
  if (Array.isArray(node)) {
    node.forEach((child) => findAll(child, predicate, found))
  } else if (node && typeof node === 'object' && node.props) {
    if (predicate(node)) found.push(node)
    findAll(node.props.children, predicate, found)
  }
  return found
}

test('several shells sit behind a picker named after the current shell', () => {
  const html = renderToStaticMarkup(React.createElement(ChatTerminalDockTitleArea, props()))
  assert.match(html, /data-ui="terminal-dock-shell-picker-trigger"/)
  assert.match(html, /aria-haspopup="menu"/)
  assert.match(html, />cmd 1</)
  assert.doesNotMatch(html, /role="tab"/)
})

test('the shell menu lists every shell, each closable one with a close button named after it', () => {
  const tree = renderTree(React.createElement(ShellPicker, props()), { open: true })
  const items = findAll(tree, (node) => node.props.role === 'menuitemradio')
  assert.deepEqual(items.map((item) => item.props['aria-checked']), [true, false, false, false])
  const closeButtons = findAll(tree, (node) => node.props['data-ui'] === 'terminal-dock-shell-close')
  assert.deepEqual(closeButtons.map((button) => button.props.title), ['Close session: cmd 1', 'Close session: cmd 2'])
  for (const button of closeButtons) {
    assert.equal(button.props.tabIndex, -1)
    assert.match(button.props.className, /opacity-0/)
  }
})

test('the close button closes its own shell without switching to it', () => {
  const closed = []
  const selected = []
  const tree = renderTree(React.createElement(ShellPicker, props({
    onCloseTab: (sessionId) => closed.push(sessionId),
    onSelectTab: (tab) => selected.push(tab.id),
  })), { open: true })
  const closeButtons = findAll(tree, (node) => node.props['data-ui'] === 'terminal-dock-shell-close')
  let stopped = 0
  closeButtons[1].props.onClick({ stopPropagation: () => { stopped += 1 } })
  assert.deepEqual(closed, ['term_b'])
  assert.deepEqual(selected, [])
  assert.equal(stopped, 1)
})

test('Delete on a focused shell closes it; shells that cannot close ignore it', () => {
  const closed = []
  const tree = renderTree(React.createElement(ShellPicker, props({
    onCloseTab: (sessionId) => closed.push(sessionId),
  })), { open: true })
  const items = findAll(tree, (node) => node.props.role === 'menuitemradio')
  const press = (item) => item.props.onKeyDown({ key: 'Delete', preventDefault: () => {} })
  press(items[0])
  press(items[2])
  press(items[3])
  assert.deepEqual(closed, ['term_a'])
})

test('a shell that needs attention marks the picker while another one is shown', () => {
  const failed = { ...tabs[1], session: { ...tabs[1].session, failureReason: 'exit 1' } }
  const tree = renderTree(React.createElement(ShellPicker, props({ tabs: [tabs[0], failed] })))
  assert.equal(findAll(tree, (node) => node.props['data-ui'] === 'terminal-dock-shell-attention').length, 1)
  const html = renderToStaticMarkup(React.createElement(ShellPicker, props({ tabs: [tabs[0], failed] })))
  assert.match(html, /class="sr-only">, cmd 2: Failed</)
  const calm = renderTree(React.createElement(ShellPicker, props({ tabs: [tabs[0], tabs[1]] })))
  assert.equal(findAll(calm, (node) => node.props['data-ui'] === 'terminal-dock-shell-attention').length, 0)
})

test('without a close handler the shell menu has no close buttons', () => {
  const tree = renderTree(React.createElement(ShellPicker, props({ onCloseTab: null })), { open: true })
  assert.equal(findAll(tree, (node) => node.props['data-ui'] === 'terminal-dock-shell-close').length, 0)
})


test('a single terminal offers a named close button that shows on hover and stays keyboard-reachable', () => {
  const html = renderToStaticMarkup(React.createElement(ChatTerminalDockTitleArea, props({
    showTabs: false, tabs: [tabs[0]], selectedIdentityLabel: tabs[0].label,
  })))
  assert.match(html, /data-ui="terminal-dock-tab-close"/)
  assert.match(html, /aria-label="Close cmd 1"/)
  assert.match(html, /title="Close session \(Ctrl\+Shift\+W\)"/)
  const closeButton = html.match(/<button[^>]*data-ui="terminal-dock-tab-close"[^>]*>/)?.[0] || ''
  // Hidden until the pill is hovered or the button has keyboard focus; never taken out of the tab order.
  assert.match(closeButton, /group-hover:opacity-100/)
  assert.match(closeButton, /focus-visible:opacity-100/)
  assert.doesNotMatch(closeButton, /tabindex="-1"|aria-hidden="true"/)
})

test('an ended single terminal without close capability has no close button', () => {
  const html = renderToStaticMarkup(React.createElement(ChatTerminalDockTitleArea, props({
    showTabs: false, selectedTab: tabs[2], tabs: [tabs[2]], selectedIdentityLabel: tabs[2].label,
  })))
  assert.doesNotMatch(html, /terminal-dock-tab-close/)
})


test('closing restores focus before the process exit event arrives', async () => {
  const stores = [terminalStore, chatStore, appStore]
  const saved = stores.map(store => store.getState())
  const threadId = 'thread-close-focus'
  try {
    for (const count of [1, 2]) {
      appStore.setState({ commandPaletteEvent: null })
      terminalStore.setState({
        sessions: Array.from({ length: count }, (_, index) => ({ id: `term_${index}`, threadId, status: 'running', closeCapability: true })),
        runtimeHealth: { status: 'supported' }, activeSessionId: 'term_0',
        closeSession: async id => {
          terminalStore.setState(state => ({ sessions: state.sessions.map(session => session.id === id ? { ...session, status: 'closing' } : session) }))
          return true // The process exit event has not arrived yet.
        },
      })
      chatStore.getState().setTerminalDockState({ collapsed: false, browserOpen: false, selectedTabId: 'term_0' }, { threadId })
      const wrapper = renderTree(React.createElement(ChatTerminalDock, { activeThreadId: threadId }))
      const tree = renderTree(wrapper)
      const title = findAll(tree, node => typeof node.props.onCloseTab === 'function')[0]
      assert.ok(title)
      assert.equal(await title.props.onCloseTab('term_0'), true)
      if (count === 1) assert.equal(appStore.getState().commandPaletteEvent?.type, 'chat.focusComposer')
      else {
        assert.equal(chatStore.getState().getThreadState(threadId).terminalDock.selectedTabId, 'term_1')
        assert.equal(terminalStore.getState().activeSessionId, 'term_1')
        assert.equal(appStore.getState().commandPaletteEvent, null)
      }
    }
  } finally { stores.forEach((store, index) => store.setState(saved[index], true)) }
})
