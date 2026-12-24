import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { closeViteSsrLoader, getViteSsrTestServer } from '../helpers/vite-ssr-loader.mjs'

after(closeViteSsrLoader)

test('SSR fixture watching stays disabled after Vite merges the project config', async () => {
  const server = await getViteSsrTestServer()
  assert.equal(server.config.server.watch, null,
    'generated-file writes must not replace the fixture module graph and its pinned locale')
  assert.deepEqual(server.watcher.getWatched(), {})
})
