import test from 'node:test'
import assert from 'node:assert/strict'
import { closeEditorTabWithDecision } from '../../src/renderer/components/editor/editor-close-tab.mjs'

for (const choice of ['save', 'discard', 'cancel']) {
  test(`unsaved tab ${choice} uses one named choice and preserves cancellation`, async () => {
    const calls = []
    const result = await closeEditorTabWithDecision({
      tabId: 'tab1',
      tab: { label: 'math.js' },
      closeTab: (_id, options) => {
        calls.push(['close', options])
        return options?.force ? { ok: true } : { ok: false, reason: 'dirty_tab' }
      },
      choose: async (fileLabel) => {
        calls.push(['choose', fileLabel])
        return choice
      },
      save: async () => {
        calls.push(['save'])
        return { ok: true }
      },
      alert: async () => {},
    })
    assert.equal(calls.filter((c) => c[0] === 'choose').length, 1)
    assert.deepEqual(
      calls.find((c) => c[0] === 'choose'),
      ['choose', 'math.js'],
    )
    assert.equal(
      calls.some((c) => c[0] === 'save'),
      choice === 'save',
    )
    assert.equal(
      calls.some((c) => c[0] === 'close' && c[1]?.force),
      choice !== 'cancel',
    )
    assert.equal(result.ok, choice !== 'cancel')
  })
}

test('failed save leaves the tab and alerts once', async () => {
  let forceClosed = false
  let alerts = 0
  const result = await closeEditorTabWithDecision({
    tabId: 't',
    tab: { filePath: 'src/example.js' },
    closeTab: (_id, options) => {
      forceClosed = Boolean(options?.force)
      return { ok: false, reason: 'dirty_tab' }
    },
    choose: async () => 'save',
    save: async () => ({ ok: false, error: 'disk full' }),
    alert: async (failure) => {
      assert.equal(failure.error, 'disk full')
      alerts++
    },
  })
  assert.equal(result.ok, false)
  assert.equal(forceClosed, false)
  assert.equal(alerts, 1)
})

for (const scenario of ['unknown choice', 'project changed', 'tab closed', 'changed while saving']) {
  test(scenario + ' cannot force close or silently discard', async () => {
    let current = true,
      saves = 0,
      forced = 0
    const result = await closeEditorTabWithDecision({
      tabId: 't',
      tab: { filePath: 'src/example.js' },
      isCurrent: () => current,
      closeTab: (_id, options) => {
        if (options?.force) forced++
        return { ok: false, reason: 'dirty_tab' }
      },
      choose: async () => {
        if (scenario === 'project changed' || scenario === 'tab closed') current = false
        return scenario === 'unknown choice' ? undefined : 'save'
      },
      save: async () => {
        saves++
        if (scenario === 'changed while saving') current = false
        return { ok: true }
      },
      alert: async () => {},
    })
    assert.equal(result.reason, 'close_cancelled')
    assert.equal(forced, 0)
    assert.equal(saves, scenario === 'changed while saving' ? 1 : 0)
  })
}

test('typing during a save keeps the modified tab open', async () => {
  let forced = 0
  const result = await closeEditorTabWithDecision({
    tabId: 't',
    tab: { filePath: 'src/file.js' },
    isDirty: () => true,
    closeTab: (_id, options) => {
      if (options?.force) forced++
      return { ok: false, reason: 'dirty_tab' }
    },
    choose: async () => 'save',
    save: async () => ({ ok: true }),
    alert: async () => {},
  })
  assert.equal(result.reason, 'close_cancelled')
  assert.equal(forced, 0)
})
