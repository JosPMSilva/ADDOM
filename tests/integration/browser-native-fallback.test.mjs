import test from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { openBrowserToolPage, registerNativeBrowserHost } from '../../src/main/tools/browser-tool.mjs'

test('a failed native host reports its error instead of launching a streamed replacement', async (t) => {
  let headlessLaunches = 0
  // A fake headless launch prevents any real browser launch or runtime install on the old path.
  t.mock.method(chromium, 'launch', async () => {
    headlessLaunches += 1
    return { newContext: async () => { throw new Error('Unexpected headless replacement') } }
  })
  const error = new Error('Native host initialization failed')
  registerNativeBrowserHost(async () => { throw error })
  t.after(() => registerNativeBrowserHost(null))
  await assert.rejects(openBrowserToolPage({ threadId: 'native-host-failure' }), (received) => received === error)
  assert.equal(headlessLaunches, 0)
})
