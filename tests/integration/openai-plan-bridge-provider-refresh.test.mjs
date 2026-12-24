import test from 'node:test'
import assert from 'node:assert/strict'
import useVaultStore from '../../src/renderer/store/useVaultStore.js'

test('the plan state read at startup loads providers from caches; a later account change refetches', async () => {
  const originalWindow = globalThis.window
  const reads = []
  let pushState
  const signedIn = { accounts: [{ id: 'acc-1', active: true, status: 'ready' }] }
  globalThis.window = {
    addom: {
      vault: { getProviders: async (forceRefresh) => { reads.push(forceRefresh); return [] } },
      openaiPlan: {
        getState: async () => signedIn,
        onStateUpdated: (listener) => { pushState = listener; return () => {} },
      },
    },
  }
  const cleanup = useVaultStore.getState().initializeOpenAIPlanBridge()
  try {
    await new Promise((resolve) => setTimeout(resolve, 0))
    await useVaultStore.getState().loadProvidersInFlight
    assert.deepEqual(reads, [false])

    pushState({ accounts: [{ id: 'acc-2', active: true, status: 'ready' }] })
    await new Promise((resolve) => setTimeout(resolve, 0))
    await useVaultStore.getState().loadProvidersInFlight
    assert.deepEqual(reads, [false, true])
  } finally {
    cleanup()
    globalThis.window = originalWindow
  }
})
