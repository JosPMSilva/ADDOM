import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { EventEmitter } from 'node:events'

import { createBrowserActionHandlers } from '../../src/main/tools/browser-tool-actions.mjs'
import { recordingFileStem } from '../../src/main/tools/browser-tool-recording.mjs'
import { createBrowserDiagnostics } from '../../src/main/tools/browser-tool-diagnostics.mjs'
import { createBrowserPreviewManager } from '../../src/main/tools/browser-preview.mjs'
import { setBrowserToolViewport } from '../../src/main/tools/browser-tool.mjs'

// Recordings go to the system's temporary folder: these get one of their own, removed at the end.
const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-recording-test-'))
for (const key of ['TEMP', 'TMP', 'TMPDIR']) process.env[key] = tempRoot
test.after(() => fs.rmSync(tempRoot, { recursive: true, force: true }))

function buildHandlers(page, extra = {}) {
  return createBrowserActionHandlers({
    clipText: (text) => String(text || '').trim(),
    constants: {
      VIEWPORT_WIDTH: 1920,
      VIEWPORT_HEIGHT: 1080,
      NAVIGATION_TIMEOUT_MS: 100,
      JS_EXECUTION_TIMEOUT_MS: 1,
      ELEMENT_TIMEOUT_MS: 50,
      MAX_TEXT_CHARS: 12_000,
      SCREENSHOT_JPEG_QUALITY: 80,
    },
    closeBrowserTool: async () => '',
    getExistingSession: async () => null,
    getScreenshotDir: () => '',
    ensureDirectory: async (dir) => dir,
    ensureSession: async () => ({ page }),
    ensureSessionPage: async () => ({ page }),
    refreshSessionTarget: async () => {},
    assertBrowserRuntimeAllowed: async () => ({}),
    buildBrowserNavigationPolicy: () => ({}),
    evaluateBrowserNavigationRequestPolicy: async () => ({ allowed: true }),
    withSessionNavigationPolicy: async (_session, _policy, run) => run(),
    ...extra,
  })
}

function recordedPage() {
  const page = new EventEmitter()
  page.calls = []
  page.closed = false
  page.url = () => 'https://example.com/'
  page.isClosed = () => page.closed
  page.goto = async () => {}
  page.setViewportSize = async (size) => { page.calls.push(['size', size]) }
  page.screencast = {
    start: async (options) => { page.calls.push(['start', options]) },
    stop: async () => { page.calls.push(['stop']) },
  }
  return page
}

function recordingHandlers(session, { started = [], stopped = [], ...extra } = {}) {
  return buildHandlers({}, {
    getExistingSession: async () => session,
    ensureSessionPage: async () => session,
    prepareRecording: async () => {},
    onRecordingStarted: (value) => started.push(value),
    onRecordingStopped: (value) => stopped.push(value),
    ...extra,
  })
}

test('a recording films the open page at the size set for it, and a page that only follows the panel at the desktop size', async () => {
  for (const [viewportFit, size] of [[true, { width: 1920, height: 1080 }], [false, { width: 390, height: 844 }]]) {
    const page = recordedPage()
    const loads = []
    page.goto = async (url) => { loads.push(url) }
    const session = { key: 'test', page, viewport: { width: 390, height: 844 }, viewportFit }
    const started = []
    const handlers = recordingHandlers(session, { started })
    assert.match(await handlers.start_recording('', {}, {}), new RegExp(`at ${size.width}x${size.height}`))
    assert.equal(session.page, page)
    assert.deepEqual(loads, [], 'the page is not loaded again')
    assert.deepEqual(started, [session])
    assert.deepEqual(page.calls.find(([name]) => name === 'start')[1].size, size)
    await assert.rejects(() => handlers.start_recording('', {}, {}), /already running/)
    await handlers.stop_recording('', {}, {})
    assert.deepEqual(session.viewport, { width: 390, height: 844 }, 'the page gets the size it had back')
    assert.equal(session.viewportFit, viewportFit)
    assert.equal(session.isRecording, false)
  }
})

test('stopping a recording saves one video and keeps the page open', async () => {
  const stopped = []
  const page = recordedPage()
  const handlers = recordingHandlers({ key: 'test', page, viewport: { width: 1280, height: 800 } }, { stopped })
  await handlers.start_recording('', {}, {})
  const result = await handlers.stop_recording('', {}, {})
  assert.deepEqual(page.calls.map(([name]) => name), ['start', 'stop'])
  assert.ok(result.includes(`Video saved to: ${page.calls[0][1].path}`))
  assert.equal(page.isClosed(), false)
  assert.equal(stopped.length, 1)
})

test('a recording takes the name the agent gives it, and a second one with that name gets its own file', async () => {
  assert.equal(recordingFileStem('  ADDOM walkthrough: Início/Privacy.webm '), 'ADDOM-walkthrough-Início-Privacy')
  assert.equal(recordingFileStem('../../secret'), 'secret')
  for (const unusable of ['', undefined, '...', 'CON', 'lpt1.webm']) assert.equal(recordingFileStem(unusable), '', String(unusable))
  for (const expected of ['walkthrough.webm', 'walkthrough-2.webm']) {
    const page = recordedPage()
    const handlers = recordingHandlers({ key: 'test', page, viewport: { width: 1280, height: 800 } })
    await handlers.start_recording('', { name: 'walkthrough' }, {})
    assert.equal(path.basename(page.calls[0][1].path), expected)
  }
})

test('a recording that cannot start leaves the page as it was and says so', async () => {
  const page = recordedPage()
  const native = { calls: [], startRecording: async () => native.calls.push('start'), stopRecording: async () => native.calls.push('stop') }
  const cdp = { send: async () => ({ targetInfo: { targetId: 'one' } }), detach: async () => {} }
  const session = { key: 'test', page, native, context: { newCDPSession: async () => cdp }, viewport: { width: 600, height: 400 }, viewportFit: true }
  const stopped = []
  page.screencast.start = async () => { throw new Error('no encoder') }
  await assert.rejects(() => recordingHandlers(session, { stopped }).start_recording('', {}, {}), /no encoder/)
  assert.deepEqual(native.calls, ['start', 'stop'])
  assert.deepEqual([session.isRecording, session.recording, session.viewport, session.viewportFit], [false, null, { width: 600, height: 400 }, true])
  assert.equal(stopped.length, 1, 'the panel takes its page back')
  await assert.rejects(() => recordingHandlers(session, { prepareRecording: async () => { throw new Error('no ffmpeg') } }).start_recording('', {}, {}), /no ffmpeg/)
  assert.deepEqual(native.calls, ['start', 'stop'], 'the page stays in the panel when the runtime is missing')
  assert.equal(session.isRecording, false)
})

test('a full page is not captured while its tab is being recorded', async () => {
  const page = recordedPage()
  const handlers = recordingHandlers({ key: 'test', page, recording: { page }, isRecording: true, viewport: { width: 1280, height: 800 } })
  await assert.rejects(() => handlers.screenshot('', { full_page: true }, {}), /being recorded/)
})

test('the page keeps its size while recording; the panel gives it back its size after', async () => {
  const events = new EventEmitter()
  const page = recordedPage()
  page.title = async () => 'Preview'
  page.mainFrame = () => null
  const cdp = Object.assign(new EventEmitter(), { send: async () => ({}), detach: async () => {} })
  const session = { key: 'recording-thread', page, isRecording: true, viewport: { width: 1280, height: 800 }, context: { newCDPSession: async () => cdp } }
  const manager = createBrowserPreviewManager({ events, getSession: () => session, send: () => {}, setViewport: setBrowserToolViewport })
  await manager.attach({ threadId: session.key, sender: new EventEmitter(), display: { width: 600, height: 400 } })
  for (let index = 0; index < 10; index += 1) await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(page.calls, [])
  await assert.rejects(() => setBrowserToolViewport(session, { width: 390, height: 844 }), /while it is being recorded/)
  session.isRecording = false
  events.emit('recording-stopped', { key: session.key })
  for (let index = 0; index < 10; index += 1) await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(page.calls, [['size', { width: 600, height: 400 }]])
  await manager.detach({ threadId: session.key })
})

test('browser execute_js supports leading return without changing expression semantics', async () => {
  const page = {
    evaluate: async (fn, arg) => fn(arg),
  }
  const handlers = buildHandlers(page)

  assert.equal(await handlers.execute_js('', { code: 'return 2 + 3' }, {}), '5')
  assert.equal(await handlers.execute_js('', { code: 'function x() { return 1 } x()' }, {}), '1')
})

test('execute_js timeout reports an uncertain outcome and never retries dispatched code', async () => {
  let calls = 0
  let finish
  const page = { evaluate: async () => { calls += 1; return await new Promise(resolve => { finish = resolve }) } }
  const handlers = buildHandlers(page)
  await assert.rejects(() => handlers.execute_js('', { code: '1' }), error => {
    assert.equal(error.code, 'browser_execution_uncertain')
    assert.match(error.message, /outcome.*unknown/i)
    assert.match(error.message, /inspect.*before.*retry/i)
    return true
  })
  assert.equal(calls, 1)
  finish(1)
})

test('browser execute_js accepts awaited expressions and asynchronous script bodies', async () => {
  const handlers = buildHandlers({ evaluate: async (fn, arg) => fn(arg) })
  assert.equal(await handlers.execute_js('', { code: 'await Promise.resolve(5)' }), '5')
  assert.equal(await handlers.execute_js('', { code: 'const value = await Promise.resolve(7); return value' }), '7')
  assert.equal(await handlers.execute_js('', { code: 'return await Promise.resolve(9)' }), '9')
  await assert.rejects(() => handlers.execute_js('', { code: 'throw new Error("original error")' }), /original error/)
})

test('browser execute_js runs a script whose return comes after other statements, once', async () => {
  const handlers = buildHandlers({ evaluate: async (fn, arg) => fn(arg) })
  globalThis.__execJsRuns = 0
  try {
    assert.equal(await handlers.execute_js('', { code: 'globalThis.__execJsRuns += 1\nconst links = [1, 2]\nreturn links.join(", ")' }), '1, 2')
    assert.equal(globalThis.__execJsRuns, 1)
    // A SyntaxError the script itself throws is reported, not retried.
    await assert.rejects(() => handlers.execute_js('', { code: 'globalThis.__execJsRuns += 1; JSON.parse("{")' }), SyntaxError)
    assert.equal(globalThis.__execJsRuns, 2)
    // A nested eval can report the same error as a top-level return after making changes.
    await assert.rejects(() => handlers.execute_js('', { code: 'globalThis.__execJsRuns += 1; eval("return 1")' }), /illegal return/i)
    assert.equal(globalThis.__execJsRuns, 3)
  } finally {
    delete globalThis.__execJsRuns
  }
})

test('browser click points native option elements to select_option', async () => {
  let clicked = false
  const page = {
    $eval: async (_selector, fn) => fn({ tagName: 'OPTION' }),
    click: async () => {
      clicked = true
    },
  }
  const handlers = buildHandlers(page)

  await assert.rejects(
    () => handlers.click('', { selector: 'select option[value="x"]' }, {}),
    /select_option/,
  )
  assert.equal(clicked, false)
})

test('browser click that closes its own tab reports the click, and other click failures still fail', async () => {
  let closed = false
  const page = {
    $eval: async (_selector, fn) => fn({ tagName: 'BUTTON' }),
    click: async () => {
      closed = true
      throw new Error('Target page, context or browser has been closed')
    },
    isClosed: () => closed,
  }
  const handlers = buildHandlers(page)
  assert.equal(await handlers.click('', { selector: '#close' }, {}), 'Clicked element: #close. The page closed.')

  closed = false
  page.click = async () => { throw new Error('element is not visible') }
  await assert.rejects(() => handlers.click('', { selector: '#close' }, {}), /not visible/)
})

test('browser action handlers preserve unclassified interaction errors', async () => {
  const page = {
    fill: async () => {
      throw new Error('browser process disconnected')
    },
  }
  const handlers = buildHandlers(page)

  await assert.rejects(
    () => handlers.type('', { selector: '#name', text: 'ADDOM' }, {}),
    /^Error: browser process disconnected$/,
  )
})

test('browser click explains unsupported selectors and how to discover a CSS target', async () => {
  const handlers = buildHandlers({ click: async () => { throw new Error('SyntaxError: button:contains("Save") is not a valid selector') } })
  await assert.rejects(() => handlers.click('', { selector: 'button:contains("Save")' }), (error) => {
    assert.match(error.message, /CSS selector/)
    assert.match(error.message, /find_elements/)
    assert.match(error.message, /mode.*text/)
    return true
  })
})

test('browser select_option failure includes available option values', async () => {
  const page = {
    waitForSelector: async () => ({ ownerFrame: async () => null, dispose: async () => {} }),
    waitForFunction: async () => { throw Object.assign(new Error('Timeout 5ms exceeded'), { name: 'TimeoutError' }) },
    evaluate: async (_run, args) => Array.isArray(args) ? 'missing' : [
      { value: 'chat-compaction-events', label: 'Chat - Compaction Events' },
      { value: 'chat-plan-interaction', label: 'Chat - Plan Interaction' },
    ],
  }
  const handlers = buildHandlers(page)

  await assert.rejects(
    () => handlers.select_option('', { selector: 'select', value: 'chat-plan' }, {}),
    /Available options: "chat-compaction-events".*"chat-plan-interaction"/,
  )
})

test('browser inspect returns bounded element summaries with selector candidates', async () => {
  const page = {
    evaluate: async () => ({
      url: 'http://localhost:5173/form',
      title: 'Project Form',
      elements: [
        {
          index: 0,
          tag: 'button',
          role: 'button',
          name: 'Save',
          text: 'Save',
          attributes: { id: 'save' },
          nthOfTypeSelector: 'button:nth-of-type(1)',
        },
        {
          index: 1,
          tag: 'select',
          role: 'combobox',
          name: 'Mode',
          attributes: { 'data-testid': 'mode-select' },
        },
      ],
    }),
  }
  const handlers = buildHandlers(page)

  const result = await handlers.inspect('', { limit: 1 }, {})

  assert.match(result, /Browser inspection/)
  assert.match(result, /URL: http:\/\/localhost:5173\/form/)
  assert.match(result, /Elements returned: 1 of 2/)
  assert.match(result, /<button> role=button name="Save" selector=#save actions=click/)
})

test('browser find_elements asks the page for the matches and lists their facts', async () => {
  const page = {
    evaluate: async (_fn, options) => {
      assert.deepEqual(options.match, { mode: 'label', needle: 'project' })
      return {
      url: 'http://localhost:5173/form',
      title: 'Project Form',
      elements: [
        {
          index: 0,
          tag: 'input',
          role: 'textbox',
          name: 'Project name',
          placeholder: 'Name',
          attributes: { 'data-testid': 'project-name' },
        },
      ],
    } },
  }
  const handlers = buildHandlers(page)

  const result = await handlers.find_elements('', { query: 'project', mode: 'label' }, {})

  assert.match(result, /Browser element matches for "project"/)
  assert.match(result, /<input> role=textbox name="Project name" placeholder="Name" selector=\[data-testid="project-name"\] actions=type/)
})

test('browser list_options returns exact select values and labels', async () => {
  const page = {
    evaluate: async (_fn, arg) => {
      assert.equal(arg.sel, 'select[name="mode"]')
      assert.equal(arg.max, 2)
      return {
        found: true,
        tag: 'select',
        total: 3,
        multiple: false,
        options: [
          { index: 0, value: 'fast', label: 'Fast mode', disabled: false, selected: true },
          { index: 1, value: 'safe', label: 'Safe mode', disabled: true, selected: false },
        ],
      }
    },
  }
  const handlers = buildHandlers(page)

  const result = await handlers.list_options('', { selector: 'select[name="mode"]', limit: 2 }, {})

  assert.match(result, /Options for select\[name="mode"\]/)
  assert.match(result, /Options returned: 2 of 3/)
  assert.match(result, /value="fast" label="Fast mode" selected/)
  assert.match(result, /value="safe" label="Safe mode" disabled/)
})

test('browser console_messages returns recent filtered session diagnostics', async () => {
  const session = {
    page: {},
    diagnostics: createBrowserDiagnostics(),
  }
  session.diagnostics.consoleMessages.push(
    { level: 'warning', text: 'minor warning', url: 'https://example.test/app', line: 3, column: 1 },
    { level: 'pageerror', text: 'app crashed', url: '', line: 0, column: 0 },
  )
  const handlers = buildHandlers(session.page, {
    getExistingSession: async () => session,
  })

  const result = await handlers.console_messages('', { level: 'error' }, {})

  assert.match(result, /Recent console messages \(error\)/)
  assert.match(result, /Rows returned: 1 of 1/)
  assert.match(result, /app crashed/)
  assert.doesNotMatch(result, /minor warning/)
})

test('browser network_errors returns recent failed and error-status requests', async () => {
  const session = {
    page: {},
    diagnostics: createBrowserDiagnostics(),
  }
  session.diagnostics.networkErrors.push(
    { kind: 'failed', method: 'GET', url: 'https://example.test/image.png', type: 'image', status: 0, error: 'net::ERR_FAILED' },
    { kind: 'http_error', method: 'POST', url: 'https://example.test/api', type: 'fetch', status: 500, statusText: 'Server Error', error: '' },
  )
  const handlers = buildHandlers(session.page, {
    getExistingSession: async () => session,
  })

  const result = await handlers.network_errors('', { type: 'fetch' }, {})

  assert.match(result, /Recent network errors/)
  assert.match(result, /Rows returned: 1 of 1/)
  assert.match(result, /POST https:\/\/example.test\/api status=500 Server Error type=fetch/)
  assert.doesNotMatch(result, /image\.png/)
})

test('browser accessibility_tree falls back when Playwright snapshot is unavailable', async () => {
  const page = {
    evaluate: async () => ({
      role: 'document',
      name: 'Project screen',
      children: [
        { role: 'button', name: 'Execute' },
        { role: 'combobox', name: 'Model', value: 'gpt-5-mini' },
      ],
    }),
  }
  const handlers = buildHandlers(page)

  const result = await handlers.accessibility_tree('', {}, {})
  assert.match(result, /\[document\] Project screen/)
  assert.match(result, /\[button\] Execute/)
  assert.match(result, /\[combobox\] Model = gpt-5-mini/)
})

test('browser accessibility_tree surfaces Playwright snapshot failures', async () => {
  const page = {
    accessibility: {
      snapshot: async () => {
        throw new Error('snapshot failed')
      },
    },
    evaluate: async () => {
      throw new Error('fallback should not run')
    },
  }
  const handlers = buildHandlers(page)

  await assert.rejects(
    () => handlers.accessibility_tree('', {}, {}),
    /snapshot failed/,
  )
})

test('browser set_viewport applies a preset or a size and names the presets for an unknown one', async () => {
  const applied = []
  const session = { key: 'thread-1', page: {} }
  const handlers = buildHandlers({}, {
    ensureSessionPage: async () => session,
    setSessionViewport: async (_session, size) => {
      applied.push(size)
      return { width: Math.round(size.width), height: Math.round(size.height) }
    },
  })
  assert.equal(await handlers.set_viewport('', { preset: 'phone' }, {}), 'Viewport set to 390x844 (phone). The browser panel shows the page at this size.')
  assert.equal(await handlers.set_viewport('', { width: 1000, height: 700 }, {}), 'Viewport set to 1000x700. The browser panel shows the page at this size.')
  await assert.rejects(() => handlers.set_viewport('', { preset: 'watch' }, {}), /Unknown viewport preset "watch"\. Use fit, desktop, laptop, tablet, phone, or width and height\./)
  assert.deepEqual(applied.map(({ width, height }) => [width, height]), [[390, 844], [1000, 700]])
})

test('browser set_viewport fit hands the page back to the panel', async () => {
  const session = { key: 'thread-1', page: {}, viewport: { width: 390, height: 844 } }
  let shown = true
  const fitted = []
  const handlers = buildHandlers({}, {
    ensureSessionPage: async () => session,
    setSessionViewport: async () => assert.fail('fit is the panel\'s choice, not a fixed size'),
    fitSessionViewport: async (target) => { fitted.push(target.key); return shown },
  })
  assert.equal(await handlers.set_viewport('', { preset: 'Fit' }, {}), 'Viewport set to fit the browser panel: the page takes the panel\'s size and follows it as it resizes; each screenshot reports the size it was taken at.')
  shown = false
  assert.equal(await handlers.set_viewport('', { preset: 'fit' }, {}), 'Viewport set to fit the browser panel. The panel is not showing, so the page keeps 390x844 until it does.')
  assert.deepEqual(fitted, ['thread-1', 'thread-1'])
})

test('browser launch shows the page in the browser panel unless it is headless', async () => {
  const revealed = []
  const session = { key: 'thread-1', page: {}, viewport: { width: 1440, height: 900 } }
  const handlers = buildHandlers({}, {
    ensureSession: async () => session,
    revealSession: (key) => revealed.push(key),
  })
  assert.equal(await handlers.launch('', {}, {}), 'Browser launched (shown in the ADDOM browser panel, viewport: 1440x900).')
  assert.equal(await handlers.launch('', { headless: true }, {}), 'Browser launched (headless mode, viewport: 1440x900).')
  assert.deepEqual(revealed, ['thread-1'])
})

test('browser launch in the panel does not claim a size the panel will refit', async () => {
  const session = { key: 'thread-1', page: {}, viewport: { width: 1440, height: 900 }, native: {} }
  const handlers = buildHandlers({}, { ensureSession: async () => session, revealSession: () => {} })
  const shown = await handlers.launch('', {}, {})
  assert.doesNotMatch(shown, /1440x900/)
  assert.match(shown, /takes the panel's size unless set_viewport sets one/)
  assert.equal(await handlers.launch('', { headless: true }, {}), 'Browser launched (headless mode, viewport: 1440x900).')
})
