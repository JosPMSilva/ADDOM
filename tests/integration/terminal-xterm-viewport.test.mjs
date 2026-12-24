import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

import {
  buildTerminalOptions,
  clampTerminalFontSize,
  createXtermViewportController,
} from '../../src/renderer/components/terminal/use-xterm-viewport.js'
import {
  TERMINAL_KEY_ACTIONS,
  getTerminalShortcutLabels,
  resolveTerminalKeyAction,
} from '../../src/renderer/components/terminal/terminal-keymap.mjs'
import { appendOutputState, mergeAttachOutput } from '../../src/renderer/store/terminal-store-shared.js'
import {
  findTerminalWorkspaceFileLinks,
  resolveTerminalWorkspaceFileReference,
} from '../../src/renderer/components/terminal/terminal-output-links.mjs'

function flushAsync() {
  return new Promise((resolve) => setTimeout(resolve, 0))
}

test('returning a hidden terminal to view refits unchanged host bounds and disposes observers', async () => {
  const previous = globalThis.IntersectionObserver
  let notify, disconnected = false
  globalThis.IntersectionObserver = class {
    constructor(callback) { notify = callback }
    observe() {}
    disconnect() { disconnected = true }
  }
  let controller
  try {
    const rig = createFakeTerminalRig()
    const resized = []
    controller = createXtermViewportController({
      hostElement: createFakeHost(), createTerminal: rig.createTerminal,
      createFitAddon: rig.createFitAddon, resizeSettleMs: 0, onResize: (_id, size) => resized.push(size),
    })
    controller.update({nextSessionId:'visible-terminal',nextRawOutput:'prompt> ',nextCanInteract:true})
    await flushAsync()
    assert.equal(typeof notify, 'function', 'visibility changes are observed independently of size')
    const before = rig.fitCalls
    notify([{isIntersecting:false}])
    await flushAsync()
    assert.equal(rig.fitCalls, before)
    assert.equal(rig.terminal.refreshes.length, 0)
    rig.cols = 72
    notify([{isIntersecting:true}])
    await flushAsync()
    assert.ok(rig.fitCalls > before)
    assert.equal(rig.terminal.cols, 72)
    assert.deepEqual(resized.at(-1), {cols:72,rows:40})
    // Rows drawn while hidden are redrawn once the terminal is back in view.
    assert.deepEqual(rig.terminal.refreshes, [[0, rig.terminal.rows - 1]])
    controller.dispose()
    assert.equal(disconnected, true)
  } finally {
    controller?.dispose()
    if (previous === undefined) delete globalThis.IntersectionObserver
    else globalThis.IntersectionObserver = previous
  }
})

function createTerminalKeyEvent({
  key,
  code = /^[a-z]$/i.test(key || '') ? `Key${key.toUpperCase()}` : '',
  ctrlKey = false,
  shiftKey = false,
  metaKey = false,
  altKey = false,
  repeat = false,
} = {}) {
  return {
    type: 'keydown',
    key,
    code,
    ctrlKey,
    shiftKey,
    metaKey,
    altKey,
    repeat,
    defaultPrevented: false,
    prevented: false,
    stopped: false,
    preventDefault() {
      this.prevented = true
      this.defaultPrevented = true
    },
    stopPropagation() {
      this.stopped = true
    },
  }
}

function createFakeHost() {
  const listeners = new Map()
  return {
    isConnected: true,
    clientWidth: 800,
    clientHeight: 240,
    listeners,
    addEventListener(eventName, handler) {
      const nextHandlers = listeners.get(eventName) || []
      nextHandlers.push(handler)
      listeners.set(eventName, nextHandlers)
    },
    removeEventListener(eventName, handler) {
      const nextHandlers = (listeners.get(eventName) || []).filter((entry) => entry !== handler)
      listeners.set(eventName, nextHandlers)
    },
  }
}

test('a zero-size or disconnected terminal never fits or publishes a PTY resize', async () => {
  const host = createFakeHost()
  const rig = createFakeTerminalRig()
  const resizes = []
  const controller = createXtermViewportController({
    hostElement: host, createTerminal: rig.createTerminal, createFitAddon: rig.createFitAddon,
    resizeSettleMs: 0, onResize: (_id, size) => resizes.push(size),
  })
  try {
    controller.update({ nextSessionId: 'visible', nextRawOutput: 'prompt> ', nextCanInteract: true })
    await flushAsync()
    const fitCount = rig.fitCalls
    const resizeCount = resizes.length
    rig.cols = 11
    rig.rows = 4
    for (const bounds of [
      { clientWidth: 0, clientHeight: 0 },
      { clientWidth: 800, clientHeight: 0 },
      { clientWidth: 0, clientHeight: 240 },
      { clientWidth: 800, clientHeight: 240, isConnected: false },
    ]) {
      Object.assign(host, bounds)
      controller.setFontSize(18)
      controller.update({ nextSessionId: 'visible', nextRawOutput: 'prompt> hidden output', nextCanInteract: true })
      await flushAsync()
      assert.equal(rig.fitCalls, fitCount)
      assert.equal(resizes.length, resizeCount)
      assert.equal(rig.terminal.cols, 120)
    }
    Object.assign(host, { isConnected: true, clientWidth: 800, clientHeight: 240 })
    rig.cols = 80
    rig.rows = 24
    controller.setFontSize(14)
    await flushAsync()
    assert.deepEqual(resizes.at(-1), { cols: 80, rows: 24 })
  } finally { controller.dispose() }
})

function createFakeTerminalRig({
  initialTerminalCols = 120,
  initialTerminalRows = 40,
  fittedCols = 120,
  fittedRows = 40,
  bufferLines = ['prompt> '],
  viewportY = 0,
  autoEmitCursorMoveOnSelectionKey = true,
} = {}) {
  const subscriptions = {
    data: new Set(),
    focus: new Set(),
    blur: new Set(),
    cursorMove: new Set(),
  }
  let customKeyEventHandler = null
  const rig = {
    writes: [],
    resets: 0,
    focusCalls: 0,
    disposed: false,
    fitCalls: 0,
    pastedTexts: [],
    selectionText: '',
    selectionPosition: undefined,
    selectAllCalls: 0,
    selectCalls: [],
    clears: 0,
    cols: fittedCols,
    rows: fittedRows,
    terminal: null,
    fitAddon: null,
    loadedAddons: [],
    linkProviders: [],
    disposedLinkProviders: 0,
    writeCols: [],
    writeRows: [],
  }

  rig.fitAddon = {
    fit() {
      rig.fitCalls += 1
      rig.terminal.cols = rig.cols
      rig.terminal.rows = rig.rows
    },
    proposeDimensions() {
      return { cols: rig.cols, rows: rig.rows }
    },
  }

  rig.terminal = {
    cols: initialTerminalCols,
    rows: initialTerminalRows,
    options: {
      fontSize: 12,
    },
    refreshes: [],
    refresh(start, end) { rig.terminal.refreshes.push([start, end]) },
    buffer: {
      active: {
        viewportY,
        baseY: Math.max(0, bufferLines.length - fittedRows),
        length: bufferLines.length,
        getLine(lineIndex) {
          const text = bufferLines[lineIndex]
          if (typeof text !== 'string') return null
          return {
            translateToString() {
              return text
            },
          }
        },
      },
    },
    loadAddon(addon) {
      rig.loadedAddons.push(addon)
    },
    open() {},
    write(data, callback) {
      rig.writeCols.push(rig.terminal.cols)
      rig.writeRows.push(rig.terminal.rows)
      rig.writes.push(data)
      callback?.()
    },
    reset() {
      rig.resets += 1
    },
    clear() {
      rig.clears += 1
    },
    focus() {
      rig.focusCalls += 1
    },
    hasSelection() {
      return rig.selectionText.length > 0
    },
    getSelection() {
      return rig.selectionText
    },
    getSelectionPosition() {
      return rig.selectionPosition
    },
    paste(data) {
      rig.pastedTexts.push(data)
    },
    select(column, row, length) {
      rig.selectCalls.push({ column, row, length })
      rig.selectionText = `[selection:${column},${row},${length}]`
      rig.selectionPosition = {
        start: { x: column + 1, y: row + 1 },
        end: { x: column + length + 1, y: row + 1 },
      }
    },
    selectAll() {
      rig.selectAllCalls += 1
      rig.selectionText = 'ALL_BUFFER'
    },
    clearSelection() {
      rig.selectionText = ''
    },
    attachCustomKeyEventHandler(handler) {
      customKeyEventHandler = handler
    },
    registerLinkProvider(provider) {
      rig.linkProviders.push(provider)
      return {
        dispose() {
          rig.disposedLinkProviders += 1
        },
      }
    },
    dispose() {
      rig.disposed = true
    },
    onData(handler) {
      subscriptions.data.add(handler)
      return { dispose: () => subscriptions.data.delete(handler) }
    },
    onFocus(handler) {
      subscriptions.focus.add(handler)
      return { dispose: () => subscriptions.focus.delete(handler) }
    },
    onBlur(handler) {
      subscriptions.blur.add(handler)
      return { dispose: () => subscriptions.blur.delete(handler) }
    },
    onCursorMove(handler) {
      subscriptions.cursorMove.add(handler)
      return { dispose: () => subscriptions.cursorMove.delete(handler) }
    },
  }

  rig.emitData = (data) => {
    subscriptions.data.forEach((handler) => handler(data))
  }
  rig.emitFocus = () => {
    subscriptions.focus.forEach((handler) => handler())
  }
  rig.emitBlur = () => {
    subscriptions.blur.forEach((handler) => handler())
  }
  rig.emitCursorMove = () => {
    subscriptions.cursorMove.forEach((handler) => handler())
  }
  rig.triggerKey = (event) => {
    const result = customKeyEventHandler?.(event)
    if (result === false && event.shiftKey === true && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) {
      if (event.key === 'ArrowLeft') {
        rig.terminal.buffer.active.cursorX = Math.max(0, Number(rig.terminal.buffer.active.cursorX || 0) - 1)
      } else if (event.key === 'ArrowRight') {
        rig.terminal.buffer.active.cursorX = Number(rig.terminal.buffer.active.cursorX || 0) + 1
      } else if (event.key === 'Home') {
        rig.terminal.buffer.active.cursorX = 0
      } else if (event.key === 'End') {
        rig.terminal.buffer.active.cursorX = Number(rig.terminal.cols || 0)
      }
      if (autoEmitCursorMoveOnSelectionKey) {
        rig.emitCursorMove()
      }
    }
    return result
  }
  rig.collectLinks = async (bufferLineNumber = 0) => new Promise((resolve) => {
    rig.linkProviders[0]?.provideLinks(bufferLineNumber, (links) => resolve(links || []))
  })
  rig.createTerminal = () => rig.terminal
  rig.createFitAddon = () => rig.fitAddon
  return rig
}

function createFakeSearchAddon({ findNextResult = true, findPreviousResult = true } = {}) {
  const listeners = new Set()
  return {
    findNextCalls: [],
    findPreviousCalls: [],
    clearDecorationsCalls: 0,
    disposed: false,
    onDidChangeResults(handler) {
      listeners.add(handler)
      return { dispose: () => listeners.delete(handler) }
    },
    findNext(term, options) {
      this.findNextCalls.push({ term, options })
      listeners.forEach((handler) => handler({ resultIndex: 0, resultCount: 2 }))
      return findNextResult
    },
    findPrevious(term, options) {
      this.findPreviousCalls.push({ term, options })
      listeners.forEach((handler) => handler({ resultIndex: 1, resultCount: 2 }))
      return findPreviousResult
    },
    clearDecorations() {
      this.clearDecorationsCalls += 1
    },
    dispose() {
      this.disposed = true
    },
  }
}

function createFakeWebLinksAddon() {
  return {
    disposed: false,
    dispose() {
      this.disposed = true
    },
  }
}

test('terminal keymap exposes deterministic platform labels', () => {
  const windowsLabels = getTerminalShortcutLabels('win32')
  const macLabels = getTerminalShortcutLabels('darwin')

  assert.equal(windowsLabels.cutSelection, 'Ctrl+Shift+X')
  assert.equal(windowsLabels.copySelection, 'Ctrl+Shift+C')
  assert.equal(windowsLabels.pasteClipboard, 'Ctrl+V')
  assert.equal(getTerminalShortcutLabels('linux').pasteClipboard, 'Ctrl+Shift+V')
  assert.equal(windowsLabels.find, 'Ctrl+Shift+F')
  assert.equal(windowsLabels.clear, 'Ctrl+Shift+K')
  assert.equal(windowsLabels.newTerminal, 'Ctrl+Shift+`')
  assert.equal(windowsLabels.closeTerminal, 'Ctrl+Shift+W')
  assert.equal(windowsLabels.switchPreviousSession, 'Ctrl+Shift+[')
  assert.equal(windowsLabels.switchNextSession, 'Ctrl+Shift+]')

  assert.equal(macLabels.cutSelection, 'Cmd+X')
  assert.equal(macLabels.copySelection, 'Cmd+C')
  assert.equal(macLabels.pasteClipboard, 'Cmd+V')
  assert.equal(macLabels.find, 'Cmd+Shift+F')
})

test('terminal keymap pastes on Ctrl+V on Windows and leaves it to the shell on Linux', () => {
  const plain = () => createTerminalKeyEvent({ key: 'v', ctrlKey: true })
  const shifted = () => createTerminalKeyEvent({ key: 'v', ctrlKey: true, shiftKey: true })

  assert.equal(resolveTerminalKeyAction(plain(), 'win32')?.id, TERMINAL_KEY_ACTIONS.pasteClipboard)
  assert.equal(resolveTerminalKeyAction(shifted(), 'win32')?.id, TERMINAL_KEY_ACTIONS.pasteClipboard)
  assert.equal(resolveTerminalKeyAction(plain(), 'linux'), null)
  assert.equal(resolveTerminalKeyAction(shifted(), 'linux')?.id, TERMINAL_KEY_ACTIONS.pasteClipboard)
})

test('terminal keymap preserves Windows/Linux Ctrl+C for terminal interrupt', () => {
  const interruptEvent = createTerminalKeyEvent({
    key: 'c',
    ctrlKey: true,
  })
  const copyEvent = createTerminalKeyEvent({
    key: 'c',
    ctrlKey: true,
    shiftKey: true,
  })

  assert.equal(resolveTerminalKeyAction(interruptEvent, 'linux'), null)
  assert.equal(resolveTerminalKeyAction(copyEvent, 'linux')?.id, TERMINAL_KEY_ACTIONS.copySelection)
})

// What a US keyboard sends: with Shift held, the key value is the shifted character.
test('terminal keymap resolves reserved terminal actions from one registry', () => {
  const shortcutCases = [
    [TERMINAL_KEY_ACTIONS.find, createTerminalKeyEvent({ key: 'f', ctrlKey: true, shiftKey: true })],
    [TERMINAL_KEY_ACTIONS.clear, createTerminalKeyEvent({ key: 'k', ctrlKey: true, shiftKey: true })],
    [TERMINAL_KEY_ACTIONS.newTerminal, createTerminalKeyEvent({ key: '~', code: 'Backquote', ctrlKey: true, shiftKey: true })],
    [TERMINAL_KEY_ACTIONS.closeTerminal, createTerminalKeyEvent({ key: 'w', ctrlKey: true, shiftKey: true })],
    [TERMINAL_KEY_ACTIONS.switchPreviousSession, createTerminalKeyEvent({ key: '{', code: 'BracketLeft', ctrlKey: true, shiftKey: true })],
    [TERMINAL_KEY_ACTIONS.switchNextSession, createTerminalKeyEvent({ key: '}', code: 'BracketRight', ctrlKey: true, shiftKey: true })],
  ]

  for (const [expectedAction, event] of shortcutCases) {
    assert.equal(resolveTerminalKeyAction(event, 'win32')?.id, expectedAction)
  }
})

test('xterm viewport controller writes raw PTY output deltas and replays full output on session switch', async () => {
  const host = createFakeHost()
  const rig = createFakeTerminalRig()
  const resizes = []
  const metrics = []

  const controller = createXtermViewportController({
    hostElement: host,
    createTerminal: rig.createTerminal,
    createFitAddon: rig.createFitAddon,
    resizeSettleMs: 0, onResize: (sessionId, nextMetrics) => {
      resizes.push({ sessionId, metrics: nextMetrics })
    },
    onMetricsChange: (nextMetrics) => {
      metrics.push(nextMetrics)
    },
  })

  controller.update({
    nextSessionId: 'term_one',
    nextRawOutput: 'prompt> ',
    nextCanInteract: true,
  })
  await flushAsync()

  controller.update({
    nextSessionId: 'term_one',
    nextRawOutput: 'prompt> dir\r\nfile.txt\r\nprompt> ',
    nextCanInteract: true,
  })
  await flushAsync()

  controller.update({
    nextSessionId: 'term_two',
    nextRawOutput: 'other> ',
    nextCanInteract: true,
  })
  await flushAsync()

  assert.deepEqual(rig.writes, [
    'prompt> ',
    'dir\r\nfile.txt\r\nprompt> ',
    'other> ',
  ])
  assert.equal(rig.resets, 2)
  assert.deepEqual(metrics.at(-1), { cols: 120, rows: 40 })
  assert.deepEqual(resizes.at(-1), {
    sessionId: 'term_two',
    metrics: { cols: 120, rows: 40 },
  })

  controller.dispose()
})

test('xterm viewport controller pipes terminal input directly into session writes and suppresses host keyboard bubbling', async () => {
  const host = createFakeHost()
  const rig = createFakeTerminalRig()
  const inputs = []
  const focusStates = []

  const controller = createXtermViewportController({
    hostElement: host,
    createTerminal: rig.createTerminal,
    createFitAddon: rig.createFitAddon,
    onInput: (sessionId, data) => {
      inputs.push({ sessionId, data })
    },
    onFocusChange: (focused) => {
      focusStates.push(focused)
    },
  })

  controller.update({
    nextSessionId: 'term_input',
    nextRawOutput: 'prompt> ',
    nextCanInteract: true,
  })
  await flushAsync()

  rig.emitFocus()
  rig.emitData('echo test\r')
  rig.emitBlur()

  const keyboardEvent = {
    stopped: false,
    stopPropagation() {
      this.stopped = true
    },
  }
  host.listeners.get('keydown')?.[0]?.(keyboardEvent)

  assert.deepEqual(inputs, [{
    sessionId: 'term_input',
    data: 'echo test\r',
  }])
  assert.deepEqual(focusStates, [true, false])
  assert.equal(keyboardEvent.stopped, true)

  controller.dispose()
  assert.equal(rig.disposed, true)
})

test('xterm viewport controller ignores terminal input when the session is not interactive', async () => {
  const host = createFakeHost()
  const rig = createFakeTerminalRig()
  const inputs = []

  const controller = createXtermViewportController({
    hostElement: host,
    createTerminal: rig.createTerminal,
    createFitAddon: rig.createFitAddon,
    onInput: (sessionId, data) => {
      inputs.push({ sessionId, data })
    },
  })

  controller.update({
    nextSessionId: 'term_idle',
    nextRawOutput: 'prompt> ',
    nextCanInteract: false,
  })
  await flushAsync()

  rig.emitData('should-not-write')

  assert.deepEqual(inputs, [])

  controller.dispose()
})

test('xterm viewport controller keeps local metrics fresh but only publishes PTY resize from the interactive surface', async () => {
  const host = createFakeHost()
  const rig = createFakeTerminalRig()
  const metrics = []
  const resizes = []

  const controller = createXtermViewportController({
    hostElement: host,
    createTerminal: rig.createTerminal,
    createFitAddon: rig.createFitAddon,
    onMetricsChange: (nextMetrics) => {
      metrics.push(nextMetrics)
    },
    resizeSettleMs: 0, onResize: (sessionId, nextMetrics) => {
      resizes.push({ sessionId, metrics: nextMetrics })
    },
  })

  controller.update({
    nextSessionId: 'term_surface',
    nextRawOutput: 'prompt> ',
    nextCanInteract: false,
  })
  await flushAsync()

  rig.cols = 140
  rig.rows = 42
  controller.update({
    nextSessionId: 'term_surface',
    nextRawOutput: 'prompt> ',
    nextCanInteract: false,
  })
  await flushAsync()

  controller.update({
    nextSessionId: 'term_surface',
    nextRawOutput: 'prompt> ',
    nextCanInteract: true,
  })
  await flushAsync()

  assert.deepEqual(metrics, [
    { cols: 120, rows: 40 },
    { cols: 140, rows: 42 },
  ])
  assert.deepEqual(resizes, [{
    sessionId: 'term_surface',
    metrics: { cols: 140, rows: 42 },
  }])

  controller.dispose()
})

test('xterm viewport controller does not reset and replay the full buffer when only interactivity changes', async () => {
  const host = createFakeHost()
  const rig = createFakeTerminalRig()

  const controller = createXtermViewportController({
    hostElement: host,
    createTerminal: rig.createTerminal,
    createFitAddon: rig.createFitAddon,
  })

  controller.update({
    nextSessionId: 'term_focus_flip',
    nextRawOutput: 'prompt> ',
    nextCanInteract: false,
  })
  await flushAsync()

  controller.update({
    nextSessionId: 'term_focus_flip',
    nextRawOutput: 'prompt> ',
    nextCanInteract: true,
  })
  await flushAsync()

  assert.deepEqual(rig.writes, ['prompt> '])
  assert.equal(rig.resets, 1)

  controller.dispose()
})

test('xterm viewport controller suppresses terminal-generated replay responses while session output is rehydrated', async () => {
  const host = createFakeHost()
  const rig = createFakeTerminalRig()
  const inputs = []

  rig.terminal.write = (data, callback) => {
    rig.writes.push(data)
    if (String(data).includes('\u001b[c')) {
      rig.emitData('\u001b[?1;2c')
    }
    callback?.()
  }

  const controller = createXtermViewportController({
    hostElement: host,
    createTerminal: rig.createTerminal,
    createFitAddon: rig.createFitAddon,
    onInput: (sessionId, data) => {
      inputs.push({ sessionId, data })
    },
  })

  controller.update({
    nextSessionId: 'term_probe',
    nextRawOutput: 'prompt> \u001b[c',
    nextCanInteract: true,
  })
  await flushAsync()

  rig.emitData('dir\r')

  assert.deepEqual(inputs, [{
    sessionId: 'term_probe',
    data: 'dir\r',
  }])

  controller.dispose()
})

test('xterm viewport controller keeps keys typed while output is still being written', async () => {
  const host = createFakeHost()
  const rig = createFakeTerminalRig()
  const inputs = []
  const pendingWriteCallbacks = []

  rig.terminal.write = (data, callback) => {
    rig.writes.push(data)
    pendingWriteCallbacks.push(callback)
  }

  const controller = createXtermViewportController({
    hostElement: host,
    createTerminal: rig.createTerminal,
    createFitAddon: rig.createFitAddon,
    onInput: (sessionId, data) => {
      inputs.push(data)
    },
  })

  controller.update({
    nextSessionId: 'term_typing',
    nextRawOutput: 'prompt> e',
    nextCanInteract: true,
  })
  await flushAsync()
  assert.ok(pendingWriteCallbacks.length > 0)

  // The echo of the first key is still being drawn when the next keys arrive.
  rig.emitData('c')
  rig.emitData('h')
  rig.emitData('\u001b[A')
  rig.emitData('\r')
  // The terminal's own answers during that write stay suppressed.
  rig.emitData('\u001b[12;40R')
  rig.emitData('\u001b[?1;2c')
  rig.emitData('\u001b[0n')

  assert.deepEqual(inputs, ['c', 'h', '\u001b[A', '\r'])

  for (const callback of pendingWriteCallbacks) callback?.()
  controller.dispose()
})

test('xterm viewport controller answers queries in live output so the shell is not held', async () => {
  const host = createFakeHost()
  const rig = createFakeTerminalRig()
  const inputs = []

  // xterm answers a cursor position query while it parses the output that carries it.
  rig.terminal.write = (data, callback) => {
    rig.writes.push(data)
    if (String(data).includes('\u001b[6n')) rig.emitData('\u001b[1;9R')
    callback?.()
  }

  const controller = createXtermViewportController({
    hostElement: host,
    createTerminal: rig.createTerminal,
    createFitAddon: rig.createFitAddon,
    onInput: (sessionId, data) => {
      inputs.push(data)
    },
  })

  // A query in the replayed history is stale and stays unanswered.
  controller.update({ nextSessionId: 'term_live', nextRawOutput: 'PS> \u001b[6n', nextCanInteract: true })
  await flushAsync()
  assert.deepEqual(inputs, [])

  // After a resize the Windows ConPTY asks again and waits for the answer.
  controller.update({ nextSessionId: 'term_live', nextRawOutput: 'PS> \u001b[6n\u001b[6n', nextCanInteract: true })
  await flushAsync()
  assert.deepEqual(inputs, ['\u001b[1;9R'])

  controller.dispose()
})

// xterm answers a cursor position query while it parses the output that carries it. With
// `queued`, writes are parsed later and in order, as xterm's write buffer does. With
// `reportColumn`, the reply carries the cursor column of the screen parsed so far, and
// `parseQueued.screen` is that screen's text.
function answerCursorQueries(rig, { queued = false, reportColumn = false } = {}) {
  const pending = []
  const screen = { text: '' }
  const parse = (data, callback) => {
    const parts = String(data).split('\u001b[6n')
    parts.forEach((part, index) => {
      screen.text += part
      if (index === parts.length - 1) return
      rig.emitData(reportColumn ? `\u001b[1;${screen.text.split('\n').at(-1).length + 1}R` : '\u001b[1;9R')
    })
    callback?.()
  }
  const reset = rig.terminal.reset
  rig.terminal.reset = () => {
    screen.text = ''
    reset()
  }
  rig.terminal.write = (data, callback) => {
    rig.writes.push(data)
    if (queued) pending.push([data, callback])
    else parse(data, callback)
  }
  const parseQueued = () => { for (const [data, callback] of pending.splice(0)) parse(data, callback) }
  parseQueued.screen = screen
  return parseQueued
}

function createQueryViewport(rig, inputs) {
  return createXtermViewportController({
    hostElement: createFakeHost(),
    createTerminal: rig.createTerminal,
    createFitAddon: rig.createFitAddon,
    onInput: (sessionId, data) => { inputs.push(data) },
  })
}

test('xterm viewport controller answers a query after the kept output starts rolling', async () => {
  const rig = createFakeTerminalRig()
  const inputs = []
  answerCursorQueries(rig)
  const controller = createQueryViewport(rig, inputs)
  const first = 'PS> old line\r\nPS> retained line\r\n'
  controller.update({ nextSessionId: 'term_live', nextRawOutput: first, nextOutputPosition: { endOffset: first.length, epoch: 0 }, nextCanInteract: true })
  await flushAsync()
  const resets = rig.resets

  // The kept tail dropped its oldest line while the query arrived: not a prefix any more, but
  // the store's position says only the query is new.
  controller.update({
    nextSessionId: 'term_live',
    nextRawOutput: 'PS> retained line\r\n\u001b[6n',
    nextOutputPosition: { endOffset: first.length + 4, epoch: 0 },
    nextCanInteract: true,
  })
  await flushAsync()

  assert.deepEqual(inputs, ['\u001b[1;9R'])
  assert.equal(rig.resets, resets)
  assert.equal(rig.writes.at(-1), '\u001b[6n')
  controller.dispose()
})

test('xterm viewport controller writes each chunk once past the store limit and keeps answering', async () => {
  const rig = createFakeTerminalRig()
  const inputs = []
  answerCursorQueries(rig)
  const controller = createQueryViewport(rig, inputs)
  let state = appendOutputState(null, 'PS> ', 1)
  const show = () => controller.update({ nextSessionId: 'term_long', nextRawOutput: state.rawOutput, nextOutputPosition: state, nextCanInteract: true })
  show()
  await flushAsync()
  const resets = rig.resets
  const writes = rig.writes.length
  const chunks = Array.from({ length: 30 }, (_, index) => `${String(index).padStart(2, '0')}${'x'.repeat(9_998)}\r\n`)
  chunks.forEach((chunk, index) => {
    state = appendOutputState(state, chunk, index + 2)
    show()
  })
  state = appendOutputState(state, '\u001b[6n', 40)
  show()
  await flushAsync()

  assert.equal(state.truncated, true)
  assert.equal(rig.resets, resets)
  assert.deepEqual(rig.writes.slice(writes), [...chunks, '\u001b[6n'])
  assert.deepEqual(inputs, ['\u001b[1;9R'])
  controller.dispose()
})

test('xterm viewport controller drops a replayed query but answers live output queued behind it', async () => {
  const rig = createFakeTerminalRig()
  const inputs = []
  const parseQueued = answerCursorQueries(rig, { queued: true })
  const controller = createQueryViewport(rig, inputs)
  let state = appendOutputState(null, 'PS> \u001b[6n', 1)
  controller.update({ nextSessionId: 'term_queued', nextRawOutput: state.rawOutput, nextOutputPosition: state, nextCanInteract: true })
  // A reattach replaces the stored text, so it is replayed again before anything is parsed.
  state = mergeAttachOutput(state, { chunks: [{ sequence: 9, data: 'PS> again \u001b[6n' }], nextSequence: 9, truncated: true })
  controller.update({ nextSessionId: 'term_queued', nextRawOutput: state.rawOutput, nextOutputPosition: state, nextCanInteract: true })
  state = appendOutputState(state, '\u001b[6n', 10)
  controller.update({ nextSessionId: 'term_queued', nextRawOutput: state.rawOutput, nextOutputPosition: state, nextCanInteract: true })

  parseQueued()
  await flushAsync()

  // The empty write is the reset, queued behind the write still waiting to be parsed.
  assert.deepEqual(rig.writes, ['PS> \u001b[6n', '', 'PS> again \u001b[6n', '\u001b[6n'])
  assert.deepEqual(inputs, ['\u001b[1;9R'])
  controller.dispose()
})

test('a queued later replay does not suppress the live reply queued before it', async () => {
  const rig = createFakeTerminalRig()
  const inputs = []
  const parseQueued = answerCursorQueries(rig, { queued: true })
  const controller = createQueryViewport(rig, inputs)
  try {
    let state = appendOutputState(null, 'PS> ', 1)
    const show = () => controller.update({ nextSessionId: 'term_queued', nextRawOutput: state.rawOutput, nextOutputPosition: state, nextCanInteract: true })
    show()
    state = appendOutputState(state, '\u001b[6n', 2)
    show()
    state = mergeAttachOutput(state, { chunks: [{ sequence: 9, data: 'PS> replayed' }], nextSequence: 9, truncated: true })
    show()
    parseQueued()
    await flushAsync()
    assert.deepEqual(rig.writes, ['PS> ', '\u001b[6n', '', 'PS> replayed'])
    assert.deepEqual(inputs, ['\u001b[1;9R'])
  } finally { controller.dispose() }
})

test('replies follow the write being parsed when live and replayed writes alternate', async () => {
  const rig = createFakeTerminalRig()
  const inputs = []
  const parseQueued = answerCursorQueries(rig, { queued: true })
  const controller = createQueryViewport(rig, inputs)
  try {
    // The first view of a session is history, so it starts from a plain prompt. Then: live query,
    // replayed query, live query, replayed query; only the two live ones are answered.
    let state = appendOutputState(null, 'PS> ', 1)
    const show = () => controller.update({ nextSessionId: 'term_mixed', nextRawOutput: state.rawOutput, nextOutputPosition: state, nextCanInteract: true })
    show()
    state = appendOutputState(state, '\u001b[6n', 2)
    show()
    state = mergeAttachOutput(state, { chunks: [{ sequence: 5, data: 'PS> old \u001b[6n' }], nextSequence: 5, truncated: true })
    show()
    state = appendOutputState(state, ' live \u001b[6n', 6)
    show()
    state = mergeAttachOutput(state, { chunks: [{ sequence: 9, data: 'PS> old again \u001b[6n' }], nextSequence: 9, truncated: true })
    show()
    assert.equal(rig.writes.filter(Boolean).length, 5)
    parseQueued()
    await flushAsync()
    assert.deepEqual(inputs, ['\u001b[1;9R', '\u001b[1;9R'])
  } finally { controller.dispose() }
})

function createSessionQueryViewport(rig, inputs) {
  return createXtermViewportController({
    hostElement: createFakeHost(),
    createTerminal: rig.createTerminal,
    createFitAddon: rig.createFitAddon,
    onInput: (sessionId, data) => { inputs.push({ sessionId, data }) },
  })
}

test('switching sessions with writes pending answers each live query in its own session', async () => {
  const rig = createFakeTerminalRig()
  const inputs = []
  const parseQueued = answerCursorQueries(rig, { queued: true })
  const controller = createSessionQueryViewport(rig, inputs)
  try {
    let first = appendOutputState(null, 'A> ', 1)
    controller.update({ nextSessionId: 'term_a', nextRawOutput: first.rawOutput, nextOutputPosition: first, nextCanInteract: true })
    first = appendOutputState(first, '\u001b[6n', 2)
    controller.update({ nextSessionId: 'term_a', nextRawOutput: first.rawOutput, nextOutputPosition: first, nextCanInteract: true })
    // Switching replays the other session's history, including an old query, then a live query arrives.
    let second = appendOutputState(null, 'B> old \u001b[6n', 1)
    controller.update({ nextSessionId: 'term_b', nextRawOutput: second.rawOutput, nextOutputPosition: second, nextCanInteract: true })
    second = appendOutputState(second, '\u001b[6n', 2)
    controller.update({ nextSessionId: 'term_b', nextRawOutput: second.rawOutput, nextOutputPosition: second, nextCanInteract: true })
    parseQueued()
    await flushAsync()
    // Each live query is answered in the session it came from; the replay is not answered.
    assert.deepEqual(inputs, [
      { sessionId: 'term_a', data: '\u001b[1;9R' },
      { sessionId: 'term_b', data: '\u001b[1;9R' },
    ])
  } finally { controller.dispose() }
})

test('a live query queued before a switch is answered from its own screen, never in the next session', async () => {
  const rig = createFakeTerminalRig()
  const inputs = []
  const parseQueued = answerCursorQueries(rig, { queued: true, reportColumn: true })
  const controller = createSessionQueryViewport(rig, inputs)
  try {
    let first = appendOutputState(null, 'A> ', 1)
    controller.update({ nextSessionId: 'term_a', nextRawOutput: first.rawOutput, nextOutputPosition: first, nextCanInteract: true })
    first = appendOutputState(first, '\u001b[6n', 2)
    controller.update({ nextSessionId: 'term_a', nextRawOutput: first.rawOutput, nextOutputPosition: first, nextCanInteract: true })
    const second = appendOutputState(null, 'B> ', 1)
    controller.update({ nextSessionId: 'term_b', nextRawOutput: second.rawOutput, nextOutputPosition: second, nextCanInteract: true })
    parseQueued()
    await flushAsync()
    // The cursor stood after "A> " (column 4) when the query was parsed, and the switch's reset
    // comes after it, so nothing of the first session is left on the second one's screen.
    assert.deepEqual(inputs, [{ sessionId: 'term_a', data: '\u001b[1;4R' }])
    assert.equal(parseQueued.screen.text, 'B> ')
  } finally { controller.dispose() }
})

test('switching away and back with a live query pending answers it once, in that session', async () => {
  const rig = createFakeTerminalRig()
  const inputs = []
  const parseQueued = answerCursorQueries(rig, { queued: true, reportColumn: true })
  const controller = createSessionQueryViewport(rig, inputs)
  try {
    let first = appendOutputState(null, 'A> ', 1)
    const showFirst = () => controller.update({ nextSessionId: 'term_a', nextRawOutput: first.rawOutput, nextOutputPosition: first, nextCanInteract: true })
    showFirst()
    first = appendOutputState(first, '\u001b[6n', 2)
    showFirst()
    const second = appendOutputState(null, 'B> wide prompt ', 1)
    controller.update({ nextSessionId: 'term_b', nextRawOutput: second.rawOutput, nextOutputPosition: second, nextCanInteract: true })
    // Coming back replays the first session, its already-sent query included.
    showFirst()
    parseQueued()
    await flushAsync()
    assert.deepEqual(inputs, [{ sessionId: 'term_a', data: '\u001b[1;4R' }])
    assert.equal(parseQueued.screen.text, 'A> ')
  } finally { controller.dispose() }
})

test('disposing the viewport with writes pending sends nothing afterwards', async () => {
  const rig = createFakeTerminalRig()
  const inputs = []
  const parseQueued = answerCursorQueries(rig, { queued: true })
  const controller = createQueryViewport(rig, inputs)
  let state = appendOutputState(null, 'PS> ', 1)
  controller.update({ nextSessionId: 'term_gone', nextRawOutput: state.rawOutput, nextOutputPosition: state, nextCanInteract: true })
  state = appendOutputState(state, '\u001b[6n', 2)
  controller.update({ nextSessionId: 'term_gone', nextRawOutput: state.rawOutput, nextOutputPosition: state, nextCanInteract: true })
  controller.dispose()
  assert.doesNotThrow(() => parseQueued())
  await flushAsync()
  assert.deepEqual(inputs, [])
})

test('xterm viewport controller fits the host before replaying session output', async () => {
  const host = createFakeHost()
  const rig = createFakeTerminalRig({
    initialTerminalCols: 80,
    initialTerminalRows: 24,
    fittedCols: 300,
    fittedRows: 56,
  })

  const controller = createXtermViewportController({
    hostElement: host,
    createTerminal: rig.createTerminal,
    createFitAddon: rig.createFitAddon,
  })

  controller.update({
    nextSessionId: 'term_fit_first',
    nextRawOutput: '\u001b[1;36Hprompt> ',
    nextCanInteract: true,
  })
  await flushAsync()

  assert.equal(rig.writeCols[0], 300)
  assert.equal(rig.writeRows[0], 56)

  controller.dispose()
})

test('xterm viewport controller routes Windows/Linux terminal clipboard shortcuts through explicit callbacks', async () => {
  const host = createFakeHost()
  const rig = createFakeTerminalRig()
  const copied = []
  let pasteRequests = 0

  rig.selectionText = 'copied text'

  createXtermViewportController({
    hostElement: host,
    createTerminal: rig.createTerminal,
    createFitAddon: rig.createFitAddon,
    platform: 'win32',
    onCopySelection: (value) => copied.push(value),
    onPasteRequest: () => {
      pasteRequests += 1
    },
  })

  const copyEvent = createTerminalKeyEvent({
    key: 'c',
    ctrlKey: true,
    shiftKey: true,
  })
  const pasteEvent = createTerminalKeyEvent({
    key: 'v',
    ctrlKey: true,
    shiftKey: true,
  })

  const copyAllowed = rig.triggerKey(copyEvent)
  const pasteAllowed = rig.triggerKey(pasteEvent)

  assert.equal(copyAllowed, false)
  assert.equal(pasteAllowed, false)
  assert.equal(copyEvent.prevented, true)
  assert.equal(copyEvent.stopped, true)
  assert.equal(pasteEvent.prevented, true)
  assert.equal(pasteEvent.stopped, true)
  assert.deepEqual(copied, ['copied text'])
  assert.equal(pasteRequests, 1)
})

test('xterm viewport controller routes keyboard cut through the explicit callback when the shell selection is active', async () => {
  const host = createFakeHost()
  const rig = createFakeTerminalRig()
  const cutSelections = []

  rig.terminal.buffer.active.cursorX = 6
  rig.terminal.buffer.active.cursorY = 0
  rig.terminal.buffer.active.baseY = 0
  rig.terminal.cols = 120

  const controller = createXtermViewportController({
    hostElement: host,
    createTerminal: rig.createTerminal,
    createFitAddon: rig.createFitAddon,
    platform: 'win32',
    onCutSelection: (value) => cutSelections.push(value),
    onInput: () => {},
  })
  controller.update({
    nextSessionId: 'term_cut_shortcut',
    nextRawOutput: 'prompt> ABCDEF',
    nextCanInteract: true,
  })
  await flushAsync()

  rig.triggerKey(createTerminalKeyEvent({
    key: 'ArrowLeft',
    shiftKey: true,
  }))
  rig.triggerKey(createTerminalKeyEvent({
    key: 'ArrowLeft',
    shiftKey: true,
  }))

  const cutEvent = createTerminalKeyEvent({
    key: 'x',
    ctrlKey: true,
    shiftKey: true,
  })

  const allowed = rig.triggerKey(cutEvent)

  assert.equal(allowed, false)
  assert.equal(cutEvent.prevented, true)
  assert.equal(cutEvent.stopped, true)
  assert.deepEqual(cutSelections, ['[selection:4,0,2]'])
})

test('xterm viewport controller leaves plain Ctrl+C available for terminal interrupt on Windows/Linux', async () => {
  const host = createFakeHost()
  const rig = createFakeTerminalRig()
  const copied = []

  rig.selectionText = 'selected text'

  createXtermViewportController({
    hostElement: host,
    createTerminal: rig.createTerminal,
    createFitAddon: rig.createFitAddon,
    platform: 'win32',
    onCopySelection: (value) => copied.push(value),
  })

  const interruptEvent = createTerminalKeyEvent({
    key: 'c',
    ctrlKey: true,
  })

  const allowed = rig.triggerKey(interruptEvent)

  assert.equal(allowed, true)
  assert.equal(interruptEvent.prevented, false)
  assert.equal(interruptEvent.stopped, false)
  assert.deepEqual(copied, [])
})

test('xterm viewport controller routes reserved terminal shortcuts through named callbacks', async () => {
  const host = createFakeHost()
  const rig = createFakeTerminalRig()
  const requestedActions = []

  createXtermViewportController({
    hostElement: host,
    createTerminal: rig.createTerminal,
    createFitAddon: rig.createFitAddon,
    platform: 'linux',
    onFindRequest: () => requestedActions.push(TERMINAL_KEY_ACTIONS.find),
  })

  const findEvent = createTerminalKeyEvent({
    key: 'f',
    ctrlKey: true,
    shiftKey: true,
  })

  const allowed = rig.triggerKey(findEvent)

  assert.equal(allowed, false)
  assert.equal(findEvent.prevented, true)
  assert.equal(findEvent.stopped, true)
  assert.deepEqual(requestedActions, [TERMINAL_KEY_ACTIONS.find])
})

test('xterm viewport controller supports keyboard range selection with Shift+Arrow keys', async () => {
  const host = createFakeHost()
  const rig = createFakeTerminalRig()
  const inputs = []
  rig.terminal.buffer.active.cursorX = 6
  rig.terminal.buffer.active.cursorY = 0
  rig.terminal.buffer.active.baseY = 0
  rig.terminal.cols = 120

  const controller = createXtermViewportController({
    hostElement: host,
    createTerminal: rig.createTerminal,
    createFitAddon: rig.createFitAddon,
    onInput: (sessionId, data) => {
      inputs.push({ sessionId, data })
    },
  })
  controller.update({
    nextSessionId: 'term_select',
    nextRawOutput: 'prompt> ABCDEF',
    nextCanInteract: true,
  })
  await flushAsync()

  const shiftLeftEvent = createTerminalKeyEvent({
    key: 'ArrowLeft',
    shiftKey: true,
  })
  const allowed = rig.triggerKey(shiftLeftEvent)

  assert.equal(allowed, false)
  assert.equal(shiftLeftEvent.prevented, true)
  assert.equal(shiftLeftEvent.stopped, true)
  assert.deepEqual(inputs, [{
    sessionId: 'term_select',
    data: '\u001b[D',
  }])
  assert.deepEqual(rig.selectCalls, [{
    column: 5,
    row: 0,
    length: 1,
  }])
  assert.equal(controller.canDeleteSelection(), true)
})

test('xterm viewport controller keeps keyboard selection aligned to cursor moves during repeat', async () => {
  const host = createFakeHost()
  const rig = createFakeTerminalRig()
  const inputs = []
  rig.terminal.buffer.active.cursorX = 10
  rig.terminal.buffer.active.cursorY = 0
  rig.terminal.buffer.active.baseY = 0
  rig.terminal.cols = 120

  createXtermViewportController({
    hostElement: host,
    createTerminal: rig.createTerminal,
    createFitAddon: rig.createFitAddon,
    onInput: (sessionId, data) => {
      inputs.push({ sessionId, data })
    },
  }).update({
    nextSessionId: 'term_repeat',
    nextRawOutput: 'prompt> ABCDEFGHIJ',
    nextCanInteract: true,
  })
  await flushAsync()

  const repeatLeftEvent = createTerminalKeyEvent({
    key: 'ArrowLeft',
    shiftKey: true,
    repeat: true,
  })
  const allowed = rig.triggerKey(repeatLeftEvent)

  assert.equal(allowed, false)
  assert.equal(repeatLeftEvent.prevented, true)
  assert.equal(repeatLeftEvent.stopped, true)
  assert.deepEqual(inputs, [{
    sessionId: 'term_repeat',
    data: '\u001b[D',
  }])
  assert.deepEqual(rig.selectCalls.at(-1), {
    column: 9,
    row: 0,
    length: 1,
  })
})

test('xterm viewport controller deletes keyboard-selected text from the shell line', async () => {
  const host = createFakeHost()
  const rig = createFakeTerminalRig()
  const inputs = []
  rig.terminal.buffer.active.cursorX = 6
  rig.terminal.buffer.active.cursorY = 0
  rig.terminal.buffer.active.baseY = 0
  rig.terminal.cols = 120

  const controller = createXtermViewportController({
    hostElement: host,
    createTerminal: rig.createTerminal,
    createFitAddon: rig.createFitAddon,
    onInput: (sessionId, data) => {
      inputs.push({ sessionId, data })
    },
  })
  controller.update({
    nextSessionId: 'term_cut',
    nextRawOutput: 'prompt> ABCDEF',
    nextCanInteract: true,
  })
  await flushAsync()

  rig.triggerKey(createTerminalKeyEvent({
    key: 'ArrowLeft',
    shiftKey: true,
  }))
  rig.triggerKey(createTerminalKeyEvent({
    key: 'ArrowLeft',
    shiftKey: true,
  }))

  assert.equal(controller.canDeleteSelection(), true)
  assert.equal(controller.deleteSelection(), true)
  assert.equal(controller.canDeleteSelection(), false)
  assert.deepEqual(inputs, [
    { sessionId: 'term_cut', data: '\u001b[D' },
    { sessionId: 'term_cut', data: '\u001b[D' },
    { sessionId: 'term_cut', data: '\u001b[3~\u001b[3~' },
  ])
})

test('xterm viewport controller defers replacement input until queued keyboard-selection cursor moves settle', async () => {
  const host = createFakeHost()
  const rig = createFakeTerminalRig({
    autoEmitCursorMoveOnSelectionKey: false,
  })
  const inputs = []
  rig.terminal.buffer.active.cursorX = 8
  rig.terminal.buffer.active.cursorY = 0
  rig.terminal.buffer.active.baseY = 0
  rig.terminal.cols = 120

  createXtermViewportController({
    hostElement: host,
    createTerminal: rig.createTerminal,
    createFitAddon: rig.createFitAddon,
    onInput: (sessionId, data) => {
      inputs.push({ sessionId, data })
    },
  }).update({
    nextSessionId: 'term_deferred_replace',
    nextRawOutput: 'prompt> ABCDEFGH',
    nextCanInteract: true,
  })
  await flushAsync()

  rig.triggerKey(createTerminalKeyEvent({
    key: 'ArrowLeft',
    shiftKey: true,
  }))
  rig.triggerKey(createTerminalKeyEvent({
    key: 'ArrowLeft',
    shiftKey: true,
  }))
  const replacementEvent = createTerminalKeyEvent({
    key: 'Q',
  })
  const replacementAllowed = rig.triggerKey(replacementEvent)

  assert.equal(replacementAllowed, false)
  assert.deepEqual(inputs, [
    { sessionId: 'term_deferred_replace', data: '\u001b[D' },
  ])

  rig.emitCursorMove()
  assert.deepEqual(inputs, [
    { sessionId: 'term_deferred_replace', data: '\u001b[D' },
    { sessionId: 'term_deferred_replace', data: '\u001b[D' },
  ])

  rig.emitCursorMove()
  assert.deepEqual(inputs, [
    { sessionId: 'term_deferred_replace', data: '\u001b[D' },
    { sessionId: 'term_deferred_replace', data: '\u001b[D' },
    { sessionId: 'term_deferred_replace', data: '\u001b[3~\u001b[3~' },
    { sessionId: 'term_deferred_replace', data: 'Q' },
  ])
})

test('xterm viewport controller defers keyboard cut until queued selection cursor moves settle', async () => {
  const host = createFakeHost()
  const rig = createFakeTerminalRig({
    autoEmitCursorMoveOnSelectionKey: false,
  })
  const cutSelections = []
  rig.terminal.buffer.active.cursorX = 6
  rig.terminal.buffer.active.cursorY = 0
  rig.terminal.buffer.active.baseY = 0
  rig.terminal.cols = 120

  createXtermViewportController({
    hostElement: host,
    createTerminal: rig.createTerminal,
    createFitAddon: rig.createFitAddon,
    platform: 'win32',
    onCutSelection: (value) => cutSelections.push(value),
  }).update({
    nextSessionId: 'term_deferred_cut',
    nextRawOutput: 'prompt> ABCDEF',
    nextCanInteract: true,
  })
  await flushAsync()

  rig.triggerKey(createTerminalKeyEvent({
    key: 'ArrowLeft',
    shiftKey: true,
  }))
  rig.triggerKey(createTerminalKeyEvent({
    key: 'ArrowLeft',
    shiftKey: true,
  }))
  const cutEvent = createTerminalKeyEvent({
    key: 'x',
    ctrlKey: true,
    shiftKey: true,
  })
  const cutAllowed = rig.triggerKey(cutEvent)

  assert.equal(cutAllowed, false)
  assert.deepEqual(cutSelections, [])

  rig.emitCursorMove()
  assert.deepEqual(cutSelections, [])

  rig.emitCursorMove()
  assert.deepEqual(cutSelections, ['[selection:4,0,2]'])
})

test('xterm viewport controller supports search addon navigation and result events', async () => {
  const host = createFakeHost()
  const rig = createFakeTerminalRig()
  const searchAddon = createFakeSearchAddon()
  const results = []

  const controller = createXtermViewportController({
    hostElement: host,
    createTerminal: rig.createTerminal,
    createFitAddon: rig.createFitAddon,
    createSearchAddon: () => searchAddon,
    onSearchResultsChange: (result) => results.push(result),
  })

  assert.equal(rig.loadedAddons.includes(searchAddon), true)
  assert.equal(controller.findNext('prompt', { incremental: true }), true)
  assert.equal(controller.findPrevious('prompt'), true)

  assert.equal(searchAddon.findNextCalls[0].term, 'prompt')
  assert.equal(searchAddon.findNextCalls[0].options.incremental, true)
  assert.equal(searchAddon.findNextCalls[0].options.decorations.matchOverviewRuler, '#f2c5b8')
  assert.equal(searchAddon.findPreviousCalls[0].term, 'prompt')
  assert.deepEqual(results, [
    { resultIndex: 0, resultCount: 2 },
    { resultIndex: 1, resultCount: 2 },
  ])

  controller.clearSearch()
  assert.equal(searchAddon.clearDecorationsCalls, 1)

  controller.dispose()
  assert.equal(searchAddon.disposed, true)
})

test('terminal output link helper resolves workspace file references and rejects outside absolute paths', () => {
  const projectFolder = 'C:/Users/example/Documents/ADDOM'

  assert.deepEqual(
    resolveTerminalWorkspaceFileReference('src/renderer/App.jsx:42:7', projectFolder),
    { filePath: 'src/renderer/App.jsx', line: 42, column: 7 },
  )
  assert.deepEqual(
    resolveTerminalWorkspaceFileReference('C:\\Users\\example\\Documents\\ADDOM\\package.json:12', projectFolder),
    { filePath: 'package.json', line: 12, column: 1 },
  )
  assert.equal(
    resolveTerminalWorkspaceFileReference('C:\\Users\\example\\Desktop\\outside.js:1', projectFolder),
    null,
  )

  assert.deepEqual(
    findTerminalWorkspaceFileLinks('Error at src/main/index.mjs:810 and package.json:12.', projectFolder)
      .map(({ filePath, line, column, text }) => ({ filePath, line, column, text })),
    [
      { filePath: 'src/main/index.mjs', line: 810, column: 1, text: 'src/main/index.mjs:810' },
      { filePath: 'package.json', line: 12, column: 1, text: 'package.json:12' },
    ],
  )
})

test('xterm viewport controller loads URL and workspace file link providers', async () => {
  const host = createFakeHost()
  const rig = createFakeTerminalRig({
    bufferLines: ['Open https://example.com and src/main/index.mjs:25:3'],
  })
  const openedFiles = []
  let webLinkHandler = null
  const webLinksAddon = createFakeWebLinksAddon()

  const controller = createXtermViewportController({
    hostElement: host,
    createTerminal: rig.createTerminal,
    createFitAddon: rig.createFitAddon,
    createWebLinksAddon: (handler) => {
      webLinkHandler = handler
      return webLinksAddon
    },
    projectFolder: 'C:/Users/example/Documents/ADDOM',
    onOpenUrlLink: (uri) => openedFiles.push({ url: uri }),
    onOpenWorkspaceFileLink: (reference) => openedFiles.push(reference),
  })

  assert.equal(rig.loadedAddons.includes(webLinksAddon), true)
  webLinkHandler?.({}, 'https://example.com/')
  const links = await rig.collectLinks(0)
  assert.equal(links.length, 1)
  links[0].activate()

  assert.deepEqual(openedFiles, [
    { url: 'https://example.com/' },
    {
      filePath: 'src/main/index.mjs',
      line: 25,
      column: 3,
      text: 'src/main/index.mjs:25:3',
    },
  ])

  controller.dispose()
  assert.equal(rig.disposedLinkProviders, 1)
  assert.equal(webLinksAddon.disposed, true)
})

test('xterm viewport controller extracts visible and full scrollback text from the xterm buffer', () => {
  const host = createFakeHost()
  const rig = createFakeTerminalRig({
    bufferLines: [
      'line one',
      'line two',
      'line three',
      '',
    ],
    viewportY: 1,
    fittedRows: 2,
  })

  const controller = createXtermViewportController({
    hostElement: host,
    createTerminal: rig.createTerminal,
    createFitAddon: rig.createFitAddon,
  })

  assert.equal(controller.getVisibleText(), 'line two\nline three')
  assert.equal(controller.getFullScrollbackText(), 'line one\nline two\nline three')

  controller.dispose()
})

test('xterm viewport controller clears scrollback and zooms terminal font without resetting PTY output state', async () => {
  const host = createFakeHost()
  const rig = createFakeTerminalRig()

  const controller = createXtermViewportController({
    hostElement: host,
    createTerminal: rig.createTerminal,
    createFitAddon: rig.createFitAddon,
    fontSize: 12,
  })

  controller.update({
    nextSessionId: 'term_clear_zoom',
    nextRawOutput: 'prompt> ',
    nextCanInteract: true,
  })
  await flushAsync()

  assert.equal(controller.clearBuffer(), true)
  controller.setFontSize(16)
  await flushAsync()

  assert.equal(rig.clears, 1)
  assert.equal(rig.resets, 1)
  assert.equal(rig.terminal.options.fontSize, 16)
  assert.equal(rig.fitCalls >= 1, true)

  controller.dispose()
})

test('xterm viewport controller keeps macOS Cmd+C/V clipboard shortcuts', async () => {
  const host = createFakeHost()
  const rig = createFakeTerminalRig()
  const copied = []
  let pasteRequests = 0

  rig.selectionText = 'mac copied text'

  createXtermViewportController({
    hostElement: host,
    createTerminal: rig.createTerminal,
    createFitAddon: rig.createFitAddon,
    platform: 'darwin',
    onCopySelection: (value) => copied.push(value),
    onPasteRequest: () => {
      pasteRequests += 1
    },
  })

  const copyEvent = createTerminalKeyEvent({
    key: 'c',
    metaKey: true,
  })
  const pasteEvent = createTerminalKeyEvent({
    key: 'v',
    metaKey: true,
  })

  const copyAllowed = rig.triggerKey(copyEvent)
  const pasteAllowed = rig.triggerKey(pasteEvent)

  assert.equal(copyAllowed, false)
  assert.equal(pasteAllowed, false)
  assert.deepEqual(copied, ['mac copied text'])
  assert.equal(pasteRequests, 1)
})

test('the terminal is allowed to highlight search matches', async () => {
  // The library itself, not a stand-in: it refuses decorations unless the options allow them.
  const { default: xterm } = await import('@xterm/xterm')
  const terminal = new xterm.Terminal(buildTerminalOptions({ platform: 'win32' }))
  try {
    assert.doesNotThrow(() => terminal.registerDecoration({ marker: terminal.registerMarker(0) }))
  } finally {
    terminal.dispose()
  }
})

test('xterm terminal options keep native macOS Option and dead-key composition enabled', () => {
  const macOptions = buildTerminalOptions({ platform: 'MacIntel' })
  const winOptions = buildTerminalOptions({ platform: 'Win32' })

  assert.equal(macOptions.macOptionIsMeta, false)
  assert.equal('macOptionIsMeta' in winOptions, true)
  assert.equal(winOptions.macOptionIsMeta, undefined)
})

test('xterm terminal options match the Windows ConPTY backend and OS build on resize', () => {
  const windowsOptions = buildTerminalOptions({ platform: 'win32', windowsPtyBuildNumber: 22631 })
  const unknownBuildOptions = buildTerminalOptions({ platform: 'win32' })
  const linuxOptions = buildTerminalOptions({ platform: 'linux', windowsPtyBuildNumber: 22631 })

  assert.deepEqual(windowsOptions.windowsPty, { backend: 'conpty', buildNumber: 22631 })
  assert.deepEqual(unknownBuildOptions.windowsPty, { backend: 'conpty' })
  assert.equal(linuxOptions.windowsPty, undefined)
})

test('chat terminal dock passes PTY output through without trimming control whitespace', () => {
  const source = fs.readFileSync(path.resolve('src/renderer/components/chat/ChatTerminalDock.jsx'), 'utf8')
  assert.doesNotMatch(source, /asTrimmedString\((?:rawOutputBySessionId|outputState)\?/)
  assert.match(source, /const rawOutput = String\(outputState\?\.rawOutput \|\| ''\)/)
})

test('xterm terminal font size is locally clamped', () => {
  assert.equal(clampTerminalFontSize(4), 9)
  assert.equal(clampTerminalFontSize(17.6), 18)
  assert.equal(clampTerminalFontSize(40), 22)
  assert.equal(buildTerminalOptions({ fontSize: 40 }).fontSize, 22)
})

test('xterm terminal options apply persisted terminal preference overrides', () => {
  const options = buildTerminalOptions({
    platform: 'win32',
    terminalSettings: {
      fontSize: 15,
      fontFamily: 'jetbrains_mono',
      scrollback: 12000,
    },
  })

  assert.equal(options.fontSize, 15)
  assert.equal(options.scrollback, 12000)
  assert.match(options.fontFamily, /JetBrains Mono/)
})

test('terminal viewport baseline keeps clipboard context menu actions focus-preserving', () => {
  const source = fs.readFileSync(path.resolve('src/renderer/components/terminal/TerminalViewport.jsx'), 'utf8')
  const menuSource = fs.readFileSync(path.resolve('src/renderer/components/terminal/TerminalContextMenu.jsx'), 'utf8')

  assert.match(source, /TerminalSearchBar/)
  assert.match(source, /TerminalContextMenu/)
  assert.match(source, /copySelectionToClipboard/)
  assert.match(source, /copyVisibleOutputToClipboard/)
  assert.match(source, /copyFullScrollbackToClipboard/)
  assert.match(source, /pasteClipboardIntoTerminal/)
  assert.match(source, /pasteClipboardIntoTerminalAsSingleLine/)
  assert.match(source, /handleClearShortcut/)
  assert.match(source, /handleZoomIn\b/)
  assert.match(menuSource, /onSelectAll/)
  assert.match(source, /getTerminalShortcutLabels/)
  assert.match(menuSource, /onMouseDown=\{onKeepFocusPointer\}/)
  assert.match(source, /this\.focusTerminal\(\)/)
})

test('terminal viewport keeps the settings store selector snapshot stable', () => {
  const source = fs.readFileSync(path.resolve('src/renderer/components/terminal/TerminalViewport.jsx'), 'utf8')

  assert.match(source, /const rawTerminalSettings = useSettingsStore\(\(state\) => state\.coreSettings\?\.terminal\)/)
  assert.match(source, /const terminalSettings = React\.useMemo\(\(\) => normalizeTerminalSettings\(/)
  assert.doesNotMatch(source, /useSettingsStore\(\(state\) => normalizeTerminalSettings\(/)
})

test('a terminal resized continuously tells the shell its size once it settles', async () => {
  const previous = globalThis.IntersectionObserver
  let notify = null
  globalThis.IntersectionObserver = class {
    constructor(callback) { notify = callback }
    observe() {}
    disconnect() {}
  }
  let controller
  try {
    const rig = createFakeTerminalRig()
    const resized = []
    controller = createXtermViewportController({
      hostElement: createFakeHost(), createTerminal: rig.createTerminal, createFitAddon: rig.createFitAddon,
      resizeSettleMs: 40, onResize: (_id, size) => resized.push(size),
    })
    controller.update({ nextSessionId: 'settling-terminal', nextRawOutput: 'prompt> ', nextCanInteract: true })
    await flushAsync()
    resized.length = 0
    for (const cols of [90, 95, 100]) {
      rig.cols = cols
      notify([{ isIntersecting: true }])
      await flushAsync()
      assert.equal(rig.terminal.cols, cols, 'the terminal itself refits on every step')
    }
    assert.deepEqual(resized, [])
    await new Promise((resolve) => setTimeout(resolve, 70))
    assert.deepEqual(resized, [{ cols: 100, rows: 40 }])
  } finally {
    controller?.dispose()
    if (previous === undefined) delete globalThis.IntersectionObserver
    else globalThis.IntersectionObserver = previous
  }
})
