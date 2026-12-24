import test from 'node:test'
import assert from 'node:assert/strict'

async function withToolStore(testFn) {
  const prevWindow = globalThis.window
  const respondCalls = []
  globalThis.window = {
    addom: {
      tool: {
        respond: (...args) => {
          respondCalls.push(args)
        },
      },
    },
  }

  try {
    const mod = await import(`../../src/renderer/store/useToolStore.js?threadScope=${Date.now()}_${Math.random().toString(36).slice(2, 8)}`)
    const store = mod.default
    if (typeof store?.setState === 'function' && typeof store?.getInitialState === 'function') {
      store.setState(store.getInitialState(), true)
    } else if (typeof store?.setState === 'function') {
      store.setState({ pendingByThreadId: {}, history: [] }, true)
    }
    return await testFn({ store, respondCalls })
  } finally {
    globalThis.window = prevWindow
  }
}

function makeApproval(approvalId, threadId = '') {
  return {
    approvalId,
    threadId,
    responseChannel: `tool:approval-response:${approvalId}`,
    toolName: 'write_file',
    toolInput: { path: `src/${approvalId}.txt`, content: approvalId },
    meta: { label: 'Write File', risk: 'high' },
  }
}

test('useToolStore keeps thread-scoped approvals isolated', async () => {
  await withToolStore(async ({ store }) => {
    store.getState().setPending(makeApproval('approval_thread_a', 'thread_A'))
    store.getState().setPending(makeApproval('approval_thread_b', 'thread_B'))

    assert.equal(store.getState().getPendingListForThread('thread_A')[0]?.approvalId, 'approval_thread_a')
    assert.equal(store.getState().getPendingListForThread('thread_B')[0]?.approvalId, 'approval_thread_b')
    assert.deepEqual(store.getState().getPendingListForThread('thread_C'), [])
  })
})

test('useToolStore clears only the matching approval and preserves other threads', async () => {
  await withToolStore(async ({ store, respondCalls }) => {
    store.getState().setPending(makeApproval('approval_thread_a', 'thread_A'))
    store.getState().setPending(makeApproval('approval_thread_b', 'thread_B'))

    store.getState().approve('approval_thread_a')

    assert.equal(respondCalls.length, 1)
    assert.equal(respondCalls[0][0], 'approval_thread_a')
    assert.deepEqual(store.getState().getPendingListForThread('thread_A'), [])
    assert.equal(store.getState().getPendingListForThread('thread_B')[0]?.approvalId, 'approval_thread_b')

    store.getState().clearPending({ threadId: 'thread_B' })
    assert.deepEqual(store.getState().getPendingListForThread('thread_B'), [])
  })
})

test('the pending approval list ignores unscoped approvals and stays thread-scoped', async () => {
  await withToolStore(async ({ store }) => {
    store.getState().setPending(makeApproval('approval_thread_a', 'thread_A'))

    const pendingByThreadId = {
      ...store.getState().pendingByThreadId,
      '': [makeApproval('approval_legacy')],
    }
    store.setState({ pendingByThreadId })
    assert.equal(store.getState().getPendingListForThread('thread_A')[0]?.approvalId, 'approval_thread_a')
    assert.deepEqual(store.getState().getPendingListForThread('thread_B'), [])
    assert.deepEqual(store.getState().getPendingListForThread(''), [])
  })
})

test('useToolStore keeps approval visible and marks failure when renderer response dispatch is rejected', async () => {
  const prevWindow = globalThis.window
  globalThis.window = {
    addom: {
      tool: {
        respond: () => false,
      },
    },
  }

  try {
    const mod = await import(`../../src/renderer/store/useToolStore.js?approvalFailure=${Date.now()}_${Math.random().toString(36).slice(2, 8)}`)
    const store = mod.default
    store.setState(store.getInitialState(), true)
    store.getState().setPending(makeApproval('approval_rejected', 'thread_rejected'))

    store.getState().approve('approval_rejected')

    assert.equal(store.getState().getPendingListForThread('thread_rejected')[0]?.approvalId, 'approval_rejected')
    const approvalAction = store.getState().approvalActionsById.approval_rejected
    assert.equal(approvalAction?.status, 'failed')
    assert.match(approvalAction?.message, /rejected/i)
  } finally {
    globalThis.window = prevWindow
  }
})
