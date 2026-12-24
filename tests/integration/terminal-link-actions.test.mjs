import test, { afterEach } from 'node:test'
import assert from 'node:assert/strict'
import useAppStore from '../../src/renderer/store/useAppStore.js'
import { openTerminalUrl } from '../../src/renderer/components/terminal/terminal-link-actions.mjs'
import { takeBrowserPendingAddress } from '../../src/renderer/components/chat/browser-pending-address.mjs'

const originalWindow = globalThis.window
const opened = []

function start({ views = [] } = {}) {
  opened.length = 0
  globalThis.window = { addom: {
    shell: { openExternal: async (url) => { opened.push(['external', url]) } },
    browserPreview: { open: async (threadId, url) => { opened.push(['browser', threadId, url]) } },
  } }
  useAppStore.setState({
    activeThreadId: 'thread-a',
    chatCompanionViews: views,
    openChatCompanionPreview: (threadId) => { opened.push(['shown', threadId]) },
  })
}

afterEach(() => { globalThis.window = originalWindow })

test('a page served on this computer opens in the browser beside the terminal', () => {
  start({ views: [{ type: 'preview', threadId: 'thread-a' }] })
  for (const url of ['http://127.0.0.1:5173/', 'http://localhost:3000/', 'http://[::1]:8080/']) openTerminalUrl(url)
  assert.deepEqual(opened.filter(([kind]) => kind === 'browser').map((entry) => entry[2]),
    ['http://127.0.0.1:5173/', 'http://localhost:3000/', 'http://[::1]:8080/'])
  assert.equal(opened.some(([kind]) => kind === 'external'), false)
})

test('a browser not open yet is shown and loads the address once attached', () => {
  start()
  openTerminalUrl('http://localhost:5173/')
  assert.deepEqual(opened, [['shown', 'thread-a']])
  assert.equal(takeBrowserPendingAddress('thread-a'), 'http://localhost:5173/')
})

test('any other address opens in the user’s own browser', () => {
  start()
  openTerminalUrl('https://example.com/localhost')
  openTerminalUrl('https://localhost.example.com/')
  assert.deepEqual(opened, [['external', 'https://example.com/localhost'], ['external', 'https://localhost.example.com/']])
})
