import assert from 'node:assert/strict'
import test from 'node:test'

import { createPreloadHarness } from './preload-bridge-test-helpers.mjs'

test('preload exposes the website preview on versioned channels with clean payloads', async () => {
  const harness = await createPreloadHarness()
  const api = harness.addom.browserPreview
  for (const method of ['attach', 'detach', 'open', 'history', 'tab', 'openFile', 'capture', 'saveScreenshot', 'editContext', 'edit', 'setViewport', 'setDisplay', 'setSurface', 'focusPage', 'input', 'ackFrame', 'onFrame', 'onState', 'onShow', 'onSnapshot', 'onFocusAddress']) {
    assert.equal(typeof api?.[method], 'function', method)
  }
  assert.equal(api.invoke, undefined)

  await api.attach(' thread_01 ', { width: '640', height: 480, scale: 'x', extra: true })
  await api.open('thread_01', ` ${'a'.repeat(5000)} `)
  await api.setViewport('thread_01', { preset: ' phone ', width: 'wide' })
  assert.deepEqual(harness.invokeCalls[0], {
    channel: 'v1:browser-preview:attach',
    payload: { threadId: 'thread_01', display: { width: 640, height: 480, scale: 1 } },
  })
  assert.equal(harness.invokeCalls[1].payload.url.length, 4096)
  assert.deepEqual(harness.invokeCalls[2].payload, { threadId: 'thread_01', preset: 'phone', width: 0, height: 0 })
  await api.editContext(' thread_01 ')
  await api.edit(' thread_01 ', ' ctx ', ' paste ', ' exact text ')
  assert.deepEqual(harness.invokeCalls[3], { channel: 'v1:browser-preview:edit-context', payload: { threadId: 'thread_01' } })
  assert.deepEqual(harness.invokeCalls[4], { channel: 'v1:browser-preview:edit', payload: {
    threadId: 'thread_01', contextId: 'ctx', action: 'paste', text: ' exact text ',
  } })

  api.input('thread_01', { type: 'mouse-down', x: 10, y: '20', button: 'left', clickCount: 2, script: 'nope' })
  api.input('thread_01', { type: 'eval', text: 'ignored' })
  api.setDisplay('thread_01', { width: 0, height: 0, scale: 2 })
  api.ackFrame('thread_01')
  api.setSurface('thread_01', { x: '4', y: 5.5, width: 600, height: null, mode: ' covered ', generation: 7.9, extra: 'no' })
  api.setSurface('thread_01', { width: 600, height: 400, mode: 'fullscreen', generation: -3 })
  api.focusPage(' thread_01 ')
  api.setSurface('thread_01', { width: 600, height: 400, mode: 'capturing', generation: 2 })
  assert.deepEqual(harness.sent.map((row) => row.channel), [
    'v1:browser-preview:input',
    'v1:browser-preview:display',
    'v1:browser-preview:frame-ack',
    'v1:browser-preview:surface',
    'v1:browser-preview:surface',
    'v1:browser-preview:focus',
    'v1:browser-preview:surface',
  ])
  assert.deepEqual(harness.sent[5].payload, { threadId: 'thread_01' })
  assert.equal(harness.sent[6].payload.mode, 'capturing')
  assert.deepEqual(harness.sent[3].payload, { threadId: 'thread_01', x: 4, y: 5.5, width: 600, height: 0, mode: 'covered', generation: 7 })
  assert.equal(harness.sent[4].payload.mode, 'hidden')
  assert.equal(harness.sent[4].payload.generation, 0)
  assert.deepEqual(harness.sent[0].payload, {
    threadId: 'thread_01',
    event: { type: 'mouse-down', x: 10, y: 20, button: 'left', clickCount: 2, deltaX: 0, deltaY: 0, key: '', text: '' },
  })
  assert.deepEqual(harness.sent[1].payload, { threadId: 'thread_01', width: 0, height: 0, scale: 2 })
})

test('preload sends only the look of the agent cover, and null to take it away', async () => {
  const harness = await createPreloadHarness()
  const api = harness.addom.browserPreview
  api.setControl(' thread_01 ', { message: ' Working ', stop: 'Stop', zoom: '1.25', beside: 'yes', html: '<b>', colors: { surface: '#111', text: 5, extra: '#222' } })
  api.setControl('thread_01', null)
  assert.deepEqual(harness.sent.map((row) => [row.channel, row.payload]), [
    ['v1:browser-preview:control', { threadId: 'thread_01', look: { message: 'Working', stop: 'Stop', zoom: 1.25, beside: false,
      colors: { surface: '#111', text: '5', border: '', hover: '' } } }],
    ['v1:browser-preview:control', { threadId: 'thread_01', look: null }],
  ])
})

test('preload preview events share one bridge listener per channel', async () => {
  const harness = await createPreloadHarness()
  const api = harness.addom.browserPreview
  const first = []
  const second = []
  const offFirst = api.onFrame((frame) => first.push(frame.data))
  const offSecond = api.onFrame((frame) => second.push(frame.data))
  assert.equal(harness.listenerCount('v1:browser-preview:frame'), 1)
  harness.emit('v1:browser-preview:frame', { threadId: 't1', data: 'one' })
  offFirst()
  harness.emit('v1:browser-preview:frame', { threadId: 't1', data: 'two' })
  assert.deepEqual(first, ['one'])
  assert.deepEqual(second, ['one', 'two'])
  offSecond()
  assert.equal(harness.listenerCount('v1:browser-preview:frame'), 0)
  assert.throws(() => api.onState(null), /callback must be a function/)
})

test('preload sends tab requests with a whole, non-negative tab number', async () => {
  const harness = await createPreloadHarness()
  const api = harness.addom.browserPreview
  await api.tab(' thread_01 ', ' switch ', 3)
  await api.tab('thread_01', 'close', 'x')
  await api.tab('thread_01', 'new')
  await api.tab('thread_01', 'move', 2, 0)
  await api.tab('thread_01', 'move', 2, -3)
  assert.deepEqual(harness.invokeCalls.map((call) => call.payload), [
    { threadId: 'thread_01', action: 'switch', tabId: 3, index: 0 },
    { threadId: 'thread_01', action: 'close', tabId: 0, index: 0 },
    { threadId: 'thread_01', action: 'new', tabId: 0, index: 0 },
    { threadId: 'thread_01', action: 'move', tabId: 2, index: 0 },
    { threadId: 'thread_01', action: 'move', tabId: 2, index: 0 },
  ])
  assert.equal(harness.invokeCalls[0].channel, 'v1:browser-preview:tab')
})

test('preload sends file and screenshot requests with the project folder only', async () => {
  const harness = await createPreloadHarness()
  const api = harness.addom.browserPreview
  await api.openFile(' thread_01 ', 'C:/work/site')
  await api.openFile('thread_01', 'C:/work/site', ' C:/work/site/index.html ')
  await api.saveScreenshot('thread_01', { not: 'a path' })
  assert.deepEqual(harness.invokeCalls.map((call) => [call.channel, call.payload]), [
    ['v1:browser-preview:open-file', { threadId: 'thread_01', projectRoot: 'C:/work/site' }],
    ['v1:browser-preview:open-file', { threadId: 'thread_01', projectRoot: 'C:/work/site', filePath: 'C:/work/site/index.html' }],
    ['v1:browser-preview:save-screenshot', { threadId: 'thread_01', projectRoot: '' }],
  ])
})
