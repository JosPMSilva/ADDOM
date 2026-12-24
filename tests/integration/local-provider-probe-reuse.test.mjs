import test from 'node:test'
import assert from 'node:assert/strict'
import {
  getProviderManifest,
  __resetDynamicModelCache,
} from '../../src/main/api-clients/ai-provider-capability-probes.mjs'

const json = (body) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })

test('a recent local probe answers the next listing while a new probe runs; a forced refresh waits', async () => {
  const originalFetch = globalThis.fetch
  __resetDynamicModelCache()
  let hang = false
  let release
  globalThis.fetch = async (url) => {
    const href = String(url)
    if (href.includes(':11434/api/tags')) {
      if (hang) await new Promise((resolve) => { release = resolve })
      return json({ models: [{ name: 'fixture-local' }] })
    }
    if (href.includes(':11434/api/ps')) return json({ models: [] })
    throw new TypeError('fetch failed')
  }
  try {
    const first = await getProviderManifest()
    assert.equal(first.find((entry) => entry.id === 'ollama').localAvailable, true)

    hang = true
    const second = await getProviderManifest()
    const ollama = second.find((entry) => entry.id === 'ollama')
    assert.equal(ollama.localAvailable, true)
    assert.deepEqual(ollama.models.map((model) => model.id), ['fixture-local'])

    let forcedSettled = false
    const forced = getProviderManifest({ forceRefresh: true }).then((manifest) => { forcedSettled = true; return manifest })
    await new Promise((resolve) => setTimeout(resolve, 20))
    assert.equal(forcedSettled, false)
    release()
    assert.equal((await forced).find((entry) => entry.id === 'ollama').localAvailable, true)
  } finally {
    globalThis.fetch = originalFetch
    __resetDynamicModelCache()
  }
})
