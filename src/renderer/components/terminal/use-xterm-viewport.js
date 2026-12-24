import { Terminal } from '@xterm/xterm/lib/xterm.mjs'
import { localizeTerminalAccessibility } from './terminal-accessibility-labels.mjs'
import { FitAddon } from '@xterm/addon-fit/lib/addon-fit.mjs'
import { extractTerminalBufferText, getBufferLineText } from './terminal-screen-text.mjs'
import { SearchAddon } from '@xterm/addon-search/lib/addon-search.mjs'
import { WebLinksAddon } from '@xterm/addon-web-links/lib/addon-web-links.mjs'
import { buildTerminalSearchDecorations, buildTerminalTheme } from '../../theme/specialized-theme-adapters.mjs'
import { getResolvedAppearanceMode } from '../../theme/appearance-runtime.mjs'
import {
  TERMINAL_KEY_ACTIONS,
  isTerminalGeneratedReply,
  normalizeTerminalPlatform,
  resolveTerminalKeyAction,
} from './terminal-keymap.mjs'
import { createTerminalWorkspaceLinkProvider } from './terminal-output-links.mjs'
import { followHostTheme } from './terminal-theme-host.mjs'
import { observeTerminalViewport } from './terminal-viewport-observers.mjs'
import { createAnimationFrameScheduler } from './terminal-frame-scheduler.mjs'
import {
  createTerminalWriteState,
  readParsedWriteReplyTarget,
  resetTerminalOutput,
  syncTerminalOutputSafely,
  writeTerminalOutput,
} from './terminal-output-sync.mjs'
import {
  DEFAULT_TERMINAL_SETTINGS,
  TERMINAL_FONT_SIZE_DEFAULT,
  TERMINAL_FONT_SIZE_MAX,
  TERMINAL_FONT_SIZE_MIN,
  clampTerminalFontSize,
  normalizeTerminalSettings,
  resolveTerminalFontFamily,
} from '../../../common/terminal/terminal-settings.mjs'

export {
  TERMINAL_FONT_SIZE_DEFAULT,
  TERMINAL_FONT_SIZE_MAX,
  TERMINAL_FONT_SIZE_MIN,
  clampTerminalFontSize,
  isTerminalGeneratedReply,
}

const RESIZE_SETTLE_MS = 120

const BASE_TERMINAL_OPTIONS = Object.freeze({
  allowTransparency: false,
  bellStyle: 'none',
  convertEol: false,
  cursorBlink: true,
  cursorInactiveStyle: 'outline',
  cursorStyle: 'block',
  drawBoldTextInBrightColors: true,
  fontFamily: resolveTerminalFontFamily(DEFAULT_TERMINAL_SETTINGS.fontFamily),
  fontSize: TERMINAL_FONT_SIZE_DEFAULT,
  lineHeight: 1.45,
  letterSpacing: 0,
  // xterm draws its own scrollbar at this width (14 px when unset); the thumb is inset in globals-runtime.css.
  overviewRuler: { width: 10 },
  scrollback: DEFAULT_TERMINAL_SETTINGS.scrollback,
  theme: buildTerminalTheme('dark'),
})

function asTrimmedString(value = '') {
  return String(value || '').trim()
}

function toPositiveInteger(value = 0) {
  const numeric = Number(value)
  return Number.isFinite(numeric) && numeric > 0 ? Math.round(numeric) : 0
}

export function isTerminalInteractive(runtimeHealth = null, session = null) {
  return asTrimmedString(runtimeHealth?.status).toLowerCase() === 'supported'
    && asTrimmedString(session?.status || 'running').toLowerCase() === 'running'
    && !!asTrimmedString(session?.id)
}

export function resolveRendererPlatform() {
  if (typeof navigator === 'undefined') return ''
  return normalizeTerminalPlatform(
    navigator.userAgentData?.platform
    || navigator.platform
    || navigator.userAgent,
  )
}

export function buildTerminalOptions({
  platform = resolveRendererPlatform(),
  windowsPtyBuildNumber = 0,
  fontSize,
  terminalSettings = DEFAULT_TERMINAL_SETTINGS,
} = {}) {
  const normalizedPlatform = normalizeTerminalPlatform(platform)
  const normalizedTerminalSettings = normalizeTerminalSettings(terminalSettings)
  return {
    ...BASE_TERMINAL_OPTIONS,
    // Search highlights its matches with xterm's decorations, an API that throws without this.
    allowProposedApi: true,
    fontFamily: resolveTerminalFontFamily(normalizedTerminalSettings.fontFamily),
    fontSize: clampTerminalFontSize(fontSize ?? normalizedTerminalSettings.fontSize),
    scrollback: normalizedTerminalSettings.scrollback,
    theme: { ...buildTerminalTheme(getResolvedAppearanceMode()) },
    // Keep native Option/dead-key composition on macOS instead of forcing Meta.
    macOptionIsMeta: normalizedPlatform === 'darwin' ? false : undefined,
    windowsPty: normalizedPlatform === 'win32'
      ? {
          backend: 'conpty',
          ...(Number(windowsPtyBuildNumber) > 0 ? { buildNumber: Math.trunc(Number(windowsPtyBuildNumber)) } : {}),
        }
      : undefined,
  }
}

function stopEventPropagation(event) {
  event.stopPropagation()
}

function createDomEventDisposable(target, eventName, handler) {
  if (!target?.addEventListener || !target?.removeEventListener || typeof handler !== 'function') {
    return { dispose() {} }
  }
  target.addEventListener(eventName, handler)
  return {
    dispose() {
      target.removeEventListener(eventName, handler)
    },
  }
}

function createDisposableGroup(...entries) {
  return () => {
    for (const entry of entries) {
      try {
        entry?.dispose?.()
      } catch {
        // Best-effort renderer cleanup only.
      }
    }
  }
}

function extractTerminalSelectionText(terminal = null, startPosition = null, endPosition = null) {
  const buffer = terminal?.buffer?.active
  if (!buffer || typeof buffer.getLine !== 'function') return ''
  const start = createSelectionKeyPosition(startPosition)
  const end = createSelectionKeyPosition(endPosition)
  const cols = Math.max(1, Number(terminal?.cols || 0))
  const startIndex = getSelectionLinearIndex(start, cols)
  const endIndex = getSelectionLinearIndex(end, cols)
  const from = startIndex <= endIndex ? start : end
  const to = startIndex <= endIndex ? end : start
  if (areSelectionPositionsEqual(from, to)) return ''

  const lines = []
  for (let row = from.row; row <= to.row; row += 1) {
    const lineText = getBufferLineText(buffer, row)
    const sliceStart = row === from.row ? from.column : 0
    const sliceEnd = row === to.row ? to.column : lineText.length
    lines.push(lineText.slice(sliceStart, sliceEnd))
  }
  return lines.join('\n')
}

function createSearchOptions({ incremental = false } = {}) {
  return {
    incremental: incremental === true,
    decorations: { ...buildTerminalSearchDecorations(getResolvedAppearanceMode()) },
  }
}

function getTerminalBufferCursorPosition(terminal) {
  const buffer = terminal?.buffer?.active
  const row = Math.max(0, Number(buffer?.baseY || 0) + Number(buffer?.cursorY || 0))
  const column = Math.max(0, Number(buffer?.cursorX || 0))
  return { row, column }
}

function createSelectionKeyPosition({ row = 0, column = 0 } = {}) {
  return {
    row: Math.max(0, Number(row || 0)),
    column: Math.max(0, Number(column || 0)),
  }
}

function areSelectionPositionsEqual(left = null, right = null) {
  return Number(left?.row || 0) === Number(right?.row || 0)
    && Number(left?.column || 0) === Number(right?.column || 0)
}

function getSelectionLinearIndex(position = null, cols = 0) {
  const normalizedCols = Math.max(1, Number(cols || 0))
  return (Math.max(0, Number(position?.row || 0)) * normalizedCols)
    + Math.max(0, Math.min(normalizedCols, Number(position?.column || 0)))
}

function getSelectionPositionFromLinearIndex(index = 0, cols = 0, maxRow = 0) {
  const normalizedCols = Math.max(1, Number(cols || 0))
  const normalizedMaxRow = Math.max(0, Number(maxRow || 0))
  const normalizedIndex = Math.max(0, Number(index || 0))
  return {
    row: Math.min(normalizedMaxRow, Math.floor(normalizedIndex / normalizedCols)),
    column: Math.max(0, Math.min(normalizedCols, normalizedIndex % normalizedCols)),
  }
}

function resolveKeyboardSelectionTargetPosition(terminal, event, startPosition) {
  const key = asTrimmedString(event?.key)
  const cols = Math.max(1, Number(terminal?.cols || 0))
  const bufferLength = Math.max(1, Number(terminal?.buffer?.active?.length || 1))
  const maxRow = Math.max(0, bufferLength - 1)
  const current = createSelectionKeyPosition(startPosition)

  if (key === 'ArrowLeft') {
    const currentIndex = getSelectionLinearIndex(current, cols)
    return getSelectionPositionFromLinearIndex(currentIndex - 1, cols, maxRow)
  }
  if (key === 'ArrowRight') {
    const currentIndex = getSelectionLinearIndex(current, cols)
    return getSelectionPositionFromLinearIndex(currentIndex + 1, cols, maxRow)
  }
  if (key === 'ArrowUp') {
    return {
      row: Math.max(0, current.row - 1),
      column: current.column,
    }
  }
  if (key === 'ArrowDown') {
    return {
      row: Math.min(maxRow, current.row + 1),
      column: current.column,
    }
  }
  if (key === 'Home') {
    return {
      row: current.row,
      column: 0,
    }
  }
  if (key === 'End') {
    return {
      row: current.row,
      column: cols,
    }
  }
  return null
}

function isKeyboardSelectionShortcut(event = null) {
  if (!event || typeof event !== 'object') return false
  if (asTrimmedString(event.type || 'keydown').toLowerCase() !== 'keydown') return false
  if (event.defaultPrevented === true) return false
  if (event.shiftKey !== true) return false
  if (event.ctrlKey === true || event.altKey === true || event.metaKey === true) return false
  return ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(asTrimmedString(event.key))
}

function resolveKeyboardSelectionInputSequence(event = null) {
  const key = asTrimmedString(event?.key)
  if (key === 'ArrowLeft') return '\u001b[D'
  if (key === 'ArrowRight') return '\u001b[C'
  if (key === 'ArrowUp') return '\u001b[A'
  if (key === 'ArrowDown') return '\u001b[B'
  if (key === 'Home') return '\u001b[H'
  if (key === 'End') return '\u001b[F'
  return ''
}

function isPrintableTerminalInput(event = null) {
  if (!event || typeof event !== 'object') return false
  if (asTrimmedString(event.type || 'keydown').toLowerCase() !== 'keydown') return false
  if (event.defaultPrevented === true) return false
  if (event.ctrlKey === true || event.altKey === true || event.metaKey === true) return false
  return asTrimmedString(event.key).length === 1
}

function isSelectionDeleteShortcut(event = null) {
  if (!event || typeof event !== 'object') return false
  if (asTrimmedString(event.type || 'keydown').toLowerCase() !== 'keydown') return false
  if (event.defaultPrevented === true) return false
  if (event.ctrlKey === true || event.altKey === true || event.metaKey === true) return false
  return ['Backspace', 'Delete'].includes(asTrimmedString(event.key))
}

export function createXtermViewportController({
  hostElement = null,
  createTerminal = null,
  createFitAddon = null,
  createSearchAddon = null,
  createWebLinksAddon = null,
  platform = resolveRendererPlatform(),
  windowsPtyBuildNumber = 0,
  projectFolder = '',
  fontSize = TERMINAL_FONT_SIZE_DEFAULT,
  terminalSettings = DEFAULT_TERMINAL_SETTINGS,
  onInput = null,
  onResize = null,
  onMetricsChange = null,
  onVisibleTextChange = null,
  onFocusChange = null,
  onSearchResultsChange = null,
  onOpenUrlLink = null,
  onOpenWorkspaceFileLink = null,
  onCutSelection = null,
  onCopySelection = null,
  onPasteRequest = null,
  onFindRequest = null,
  onClearRequest = null,
  onNewTerminalRequest = null,
  onCloseTerminalRequest = null,
  onSwitchPreviousSessionRequest = null,
  onSwitchNextSessionRequest = null,
  onSelectionChange = null,
  resizeSettleMs = RESIZE_SETTLE_MS,
} = {}) {
  if (!hostElement || typeof createTerminal !== 'function' || typeof createFitAddon !== 'function') {
    return null
  }

  const terminal = createTerminal(buildTerminalOptions({ platform, windowsPtyBuildNumber, fontSize, terminalSettings }))
  const fitAddon = createFitAddon()
  const searchAddon = typeof createSearchAddon === 'function'
    ? createSearchAddon()
    : null
  const webLinksAddon = typeof createWebLinksAddon === 'function'
    ? createWebLinksAddon((event, uri) => {
        onOpenUrlLink?.(uri, event)
      })
    : null
  terminal.loadAddon(fitAddon)
  if (searchAddon) {
    terminal.loadAddon(searchAddon)
  }
  if (webLinksAddon) {
    terminal.loadAddon(webLinksAddon)
  }
  terminal.open(hostElement)
  const unsubscribeAppearance = followHostTheme(terminal, hostElement)
  const rendererPlatform = normalizeTerminalPlatform(platform)

  let disposed = false
  let sessionId = ''
  let rawOutput = ''
  let outputPosition = null
  let canInteract = false
  let currentProjectFolder = asTrimmedString(projectFolder)
  let disposeViewportObservers = null
  let lastMeasured = { cols: 0, rows: 0 }
  let lastPublished = { sessionId: '', cols: 0, rows: 0 }
  let lastVisibleTextSignature = ''
  let keyboardSelectionAnchor = null
  let keyboardSelectionFocus = null
  let keyboardSelectionInputInFlight = false
  const keyboardSelectionInputQueue = []
  let deferredKeyboardSelectionAction = null
  let currentTerminalSettings = normalizeTerminalSettings(terminalSettings)
  let currentFontSize = clampTerminalFontSize(fontSize ?? currentTerminalSettings.fontSize)
  let currentWindowsPtyBuildNumber = Math.max(0, Math.trunc(Number(windowsPtyBuildNumber) || 0))
  const inputReplayState = createTerminalWriteState()
  const clearKeyboardSelectionState = () => {
    keyboardSelectionAnchor = null
    keyboardSelectionFocus = null
    keyboardSelectionInputInFlight = false
    keyboardSelectionInputQueue.length = 0
    deferredKeyboardSelectionAction = null
    terminal.clearSelection?.()
    onSelectionChange?.('')
  }

  const renderKeyboardSelection = () => {
    if (!keyboardSelectionAnchor || !keyboardSelectionFocus) {
      terminal.clearSelection?.()
      onSelectionChange?.('')
      return
    }
    if (areSelectionPositionsEqual(keyboardSelectionAnchor, keyboardSelectionFocus)) {
      terminal.clearSelection?.()
      onSelectionChange?.('')
      return
    }
    const cols = Math.max(1, Number(terminal.cols || 0))
    const anchorIndex = getSelectionLinearIndex(keyboardSelectionAnchor, cols)
    const focusIndex = getSelectionLinearIndex(keyboardSelectionFocus, cols)
    const selectionStart = anchorIndex <= focusIndex ? keyboardSelectionAnchor : keyboardSelectionFocus
    const selectionLength = Math.abs(focusIndex - anchorIndex)
    terminal.select?.(
      Math.max(0, Number(selectionStart.column || 0)),
      Math.max(0, Number(selectionStart.row || 0)),
      selectionLength,
    )
    onSelectionChange?.(extractTerminalSelectionText(terminal, keyboardSelectionAnchor, keyboardSelectionFocus))
  }

  const getActiveKeyboardSelection = () => {
    if (!keyboardSelectionAnchor || !keyboardSelectionFocus) return null
    if (areSelectionPositionsEqual(keyboardSelectionAnchor, keyboardSelectionFocus)) return null
    const cols = Math.max(1, Number(terminal.cols || 0))
    const anchorIndex = getSelectionLinearIndex(keyboardSelectionAnchor, cols)
    const focusIndex = getSelectionLinearIndex(keyboardSelectionFocus, cols)
    return {
      anchorIndex,
      focusIndex,
      length: Math.abs(focusIndex - anchorIndex),
      focusBeforeAnchor: focusIndex < anchorIndex,
    }
  }

  const forwardSyntheticInput = (data = '') => {
    const text = String(data || '')
    if (!text || !canInteract || !sessionId) return false
    onInput?.(sessionId, text)
    return true
  }

  const hasPendingKeyboardSelectionInput = () => (
    keyboardSelectionInputInFlight
    || keyboardSelectionInputQueue.length > 0
  )

  const flushDeferredKeyboardSelectionAction = () => {
    if (hasPendingKeyboardSelectionInput()) return false
    const action = deferredKeyboardSelectionAction
    if (typeof action !== 'function') return false
    deferredKeyboardSelectionAction = null
    action()
    return true
  }

  const deferKeyboardSelectionAction = (action) => {
    if (typeof action !== 'function') return false
    deferredKeyboardSelectionAction = action
    return true
  }

  const flushQueuedKeyboardSelectionInput = () => {
    if (keyboardSelectionInputInFlight || keyboardSelectionInputQueue.length <= 0) return
    const nextSequence = String(keyboardSelectionInputQueue.shift() || '')
    if (!nextSequence) return
    keyboardSelectionInputInFlight = true
    if (!forwardSyntheticInput(nextSequence)) {
      keyboardSelectionInputInFlight = false
      flushDeferredKeyboardSelectionAction()
    }
  }

  const deleteActiveKeyboardSelection = () => {
    const activeSelection = getActiveKeyboardSelection()
    if (!activeSelection?.length) return false
    const deleteSequence = activeSelection.focusBeforeAnchor ? '\u001b[3~' : '\u007f'
    forwardSyntheticInput(deleteSequence.repeat(activeSelection.length))
    clearKeyboardSelectionState()
    return true
  }

  const syncKeyboardSelectionToCursor = () => {
    if (!keyboardSelectionAnchor) return
    keyboardSelectionInputInFlight = false
    keyboardSelectionFocus = createSelectionKeyPosition(getTerminalBufferCursorPosition(terminal))
    renderKeyboardSelection()
    flushQueuedKeyboardSelectionInput()
    flushDeferredKeyboardSelectionAction()
  }

  const getResolvedSelectionText = () => {
    const directSelectionText = String(terminal.getSelection?.() || '')
    if (directSelectionText) return directSelectionText
    if (!keyboardSelectionAnchor || !keyboardSelectionFocus) return ''
    return extractTerminalSelectionText(terminal, keyboardSelectionAnchor, keyboardSelectionFocus)
  }

  const fitTerminalToViewport = () => {
    if (!hostElement.isConnected || hostElement.clientWidth <= 0 || hostElement.clientHeight <= 0) return false
    const proposed = fitAddon.proposeDimensions?.()
    const cols = toPositiveInteger(proposed?.cols)
    const rows = toPositiveInteger(proposed?.rows)
    if (!cols || !rows) return false
    fitAddon.fit()
    return true
  }

  const publishDimensions = () => {
    if (disposed || !hostElement.isConnected || hostElement.clientWidth <= 0 || hostElement.clientHeight <= 0) return
    const proposed = fitAddon.proposeDimensions?.()
    const cols = toPositiveInteger(proposed?.cols || terminal.cols)
    const rows = toPositiveInteger(proposed?.rows || terminal.rows)
    if (!cols || !rows) return

    const metricsChanged = (
      lastMeasured.cols !== cols
      || lastMeasured.rows !== rows
    )
    if (metricsChanged) {
      lastMeasured = { cols, rows }
      onMetricsChange?.({ cols, rows })
    }

    if (!sessionId || !canInteract) return

    const resizeUnchanged = (
      lastPublished.sessionId === sessionId
      && lastPublished.cols === cols
      && lastPublished.rows === rows
    )
    if (resizeUnchanged) return
    lastPublished = { sessionId, cols, rows }
    onResize?.(sessionId, { cols, rows })
  }

  const publishVisibleText = () => {
    if (disposed || !sessionId || !canInteract) return
    const proposed = fitAddon.proposeDimensions?.()
    const cols = toPositiveInteger(proposed?.cols || terminal.cols)
    const rows = toPositiveInteger(proposed?.rows || terminal.rows)
    const text = extractTerminalBufferText(terminal, 'visible')
    const capturedAt = Date.now()
    const signature = JSON.stringify([sessionId, cols, rows, text])
    if (signature === lastVisibleTextSignature) return
    lastVisibleTextSignature = signature
    onVisibleTextChange?.(sessionId, {
      text,
      cols,
      rows,
      capturedAt,
    })
  }

  // The terminal refits every frame, but a drag tells the shell and the app only at its start and once
  // it settles: each size sent makes the shell redraw and the panel render again.
  let settleTimer = null
  const publishViewport = () => {
    publishDimensions()
    publishVisibleText()
  }
  const publishWhenSettled = () => {
    if (settleTimer === null) publishViewport()
    else clearTimeout(settleTimer)
    settleTimer = setTimeout(() => {
      settleTimer = null
      publishViewport()
    }, resizeSettleMs)
  }
  const scheduler = createAnimationFrameScheduler(() => {
    fitTerminalToViewport()
    publishWhenSettled()
  })

  const keyboardEvents = ['keydown', 'keypress', 'keyup']
  for (const eventName of keyboardEvents) {
    hostElement.addEventListener(eventName, stopEventPropagation)
  }

  // Rows the DOM renderer drew while the terminal was hidden measured every glyph as 0 px wide
  // and gave each letter a whole extra cell of spacing. xterm redraws on return only if something
  // asked for a redraw while it was hidden, so redraw every row whenever the terminal is shown again.
  disposeViewportObservers = observeTerminalViewport(hostElement, () => scheduler.schedule(),
    () => { if (!disposed) terminal.refresh(0, terminal.rows - 1) })

  const dataDisposable = terminal.onData((data) => {
    if (!data) return
    // What the terminal answers by itself while parsing a write goes to the session that write
    // came from, or nowhere for a replay. Keys typed meanwhile still go to the shown session.
    const replyTo = readParsedWriteReplyTarget(inputReplayState)
    if (replyTo !== null && isTerminalGeneratedReply(data)) {
      if (replyTo) onInput?.(replyTo, data)
      return
    }
    if (!canInteract || !sessionId) return
    onInput?.(sessionId, data)
  })
  const focusDisposable = typeof terminal.onFocus === 'function'
    ? terminal.onFocus(() => {
      onFocusChange?.(true)
    })
    : createDomEventDisposable(terminal.textarea || hostElement, 'focus', () => {
      onFocusChange?.(true)
    })
  const blurDisposable = typeof terminal.onBlur === 'function'
    ? terminal.onBlur(() => {
      onFocusChange?.(false)
    })
    : createDomEventDisposable(terminal.textarea || hostElement, 'blur', () => {
      onFocusChange?.(false)
    })
  const searchResultsDisposable = typeof searchAddon?.onDidChangeResults === 'function'
    ? searchAddon.onDidChangeResults((event) => {
      onSearchResultsChange?.({
        resultIndex: Number(event?.resultIndex ?? -1),
        resultCount: Number(event?.resultCount ?? 0),
      })
    })
    : null
  const scrollDisposable = typeof terminal.onScroll === 'function'
    ? terminal.onScroll(() => {
      scheduler.schedule()
    })
    : null
  const cursorMoveDisposable = typeof terminal.onCursorMove === 'function'
    ? terminal.onCursorMove(() => {
      syncKeyboardSelectionToCursor()
    })
    : null
  const selectionDisposable = typeof terminal.onSelectionChange === 'function'
    ? terminal.onSelectionChange(() => {
      onSelectionChange?.(String(terminal.getSelection?.() || ''))
    })
    : null
  const workspaceLinkDisposable = typeof terminal.registerLinkProvider === 'function'
    ? terminal.registerLinkProvider(createTerminalWorkspaceLinkProvider({
        terminal,
        getProjectFolder: () => currentProjectFolder,
        onOpenWorkspaceFileLink,
      }))
    : null
  const disposeTerminalEvents = createDisposableGroup(
    dataDisposable,
    focusDisposable,
    blurDisposable,
    searchResultsDisposable,
    scrollDisposable,
    cursorMoveDisposable,
    selectionDisposable,
    workspaceLinkDisposable,
  )
  const shortcutHandlers = {
    [TERMINAL_KEY_ACTIONS.find]: onFindRequest,
    [TERMINAL_KEY_ACTIONS.clear]: onClearRequest,
    [TERMINAL_KEY_ACTIONS.newTerminal]: onNewTerminalRequest,
    [TERMINAL_KEY_ACTIONS.closeTerminal]: onCloseTerminalRequest,
    [TERMINAL_KEY_ACTIONS.switchPreviousSession]: onSwitchPreviousSessionRequest,
    [TERMINAL_KEY_ACTIONS.switchNextSession]: onSwitchNextSessionRequest,
  }

  const consumeTerminalShortcut = (event) => {
    event.preventDefault()
    event.stopPropagation()
  }

  terminal.attachCustomKeyEventHandler?.((event) => {
    if ((getActiveKeyboardSelection() || keyboardSelectionAnchor) && isPrintableTerminalInput(event)) {
      consumeTerminalShortcut(event)
      if (hasPendingKeyboardSelectionInput()) {
        deferKeyboardSelectionAction(() => {
          deleteActiveKeyboardSelection()
          forwardSyntheticInput(event.key)
        })
        return false
      }
      deleteActiveKeyboardSelection()
      forwardSyntheticInput(event.key)
      return false
    }

    if ((getActiveKeyboardSelection() || keyboardSelectionAnchor) && isSelectionDeleteShortcut(event)) {
      consumeTerminalShortcut(event)
      if (hasPendingKeyboardSelectionInput()) {
        deferKeyboardSelectionAction(() => {
          deleteActiveKeyboardSelection()
        })
        return false
      }
      deleteActiveKeyboardSelection()
      return false
    }

    if (isKeyboardSelectionShortcut(event)) {
      const currentCursorPosition = getTerminalBufferCursorPosition(terminal)
      const activeAnchor = keyboardSelectionAnchor || currentCursorPosition
      consumeTerminalShortcut(event)
      keyboardSelectionAnchor = createSelectionKeyPosition(activeAnchor)
      keyboardSelectionFocus = createSelectionKeyPosition(currentCursorPosition)
      keyboardSelectionInputQueue.push(resolveKeyboardSelectionInputSequence(event))
      flushQueuedKeyboardSelectionInput()
      if (typeof terminal.onCursorMove !== 'function') {
        const nextFocus = resolveKeyboardSelectionTargetPosition(terminal, event, currentCursorPosition)
        if (!nextFocus) return false
        keyboardSelectionFocus = createSelectionKeyPosition(nextFocus)
        keyboardSelectionInputInFlight = false
        renderKeyboardSelection()
        flushQueuedKeyboardSelectionInput()
      }
      return false
    }

    const keyAction = resolveTerminalKeyAction(event, rendererPlatform)
    if (!keyAction) return true

    if (keyAction.id === TERMINAL_KEY_ACTIONS.cutSelection) {
      if (!getActiveKeyboardSelection() && !keyboardSelectionAnchor) return true
      consumeTerminalShortcut(event)
      if (hasPendingKeyboardSelectionInput()) {
        deferKeyboardSelectionAction(() => {
          const selectionText = getResolvedSelectionText()
          if (!selectionText) return
          onCutSelection?.(selectionText)
        })
        return false
      }
      onCutSelection?.(getResolvedSelectionText())
      return false
    }
    if (keyAction.id === TERMINAL_KEY_ACTIONS.copySelection) {
      if (!getResolvedSelectionText() && !keyboardSelectionAnchor) return true
      consumeTerminalShortcut(event)
      if (hasPendingKeyboardSelectionInput()) {
        deferKeyboardSelectionAction(() => {
          const selectionText = getResolvedSelectionText()
          if (!selectionText) return
          onCopySelection?.(selectionText)
        })
        return false
      }
      const selectionText = getResolvedSelectionText()
      if (!selectionText) return false
      onCopySelection?.(selectionText)
      return false
    }
    if (keyAction.id === TERMINAL_KEY_ACTIONS.pasteClipboard) {
      consumeTerminalShortcut(event)
      onPasteRequest?.()
      return false
    }
    consumeTerminalShortcut(event)
    shortcutHandlers[keyAction.id]?.()
    return false
  })

  const controller = {
    focus() {
      if (disposed) return
      terminal.focus()
    },
    blur() {
      if (disposed) return
      terminal.textarea?.blur?.()
    },
    hasSelection() {
      if (disposed) return false
      return terminal.hasSelection?.() === true
    },
    getSelectionText() {
      if (disposed) return ''
      return getResolvedSelectionText()
    },
    pasteText(data = '') {
      if (disposed) return
      const text = String(data || '')
      if (!text) return
      if (typeof terminal.paste === 'function') {
        terminal.paste(text)
        return
      }
      if (typeof terminal.input === 'function') {
        terminal.input(text, true)
      }
    },
    clearSelection() {
      if (disposed) return
      clearKeyboardSelectionState()
    },
    selectAll() {
      if (disposed) return
      keyboardSelectionAnchor = null
      keyboardSelectionFocus = null
      terminal.selectAll?.()
    },
    canDeleteSelection() {
      if (disposed) return false
      return !!getActiveKeyboardSelection()
    },
    deleteSelection() {
      if (disposed) return false
      return deleteActiveKeyboardSelection()
    },
    getVisibleText() {
      if (disposed) return ''
      return extractTerminalBufferText(terminal, 'visible')
    },
    getFullScrollbackText() {
      if (disposed) return ''
      return extractTerminalBufferText(terminal, 'full') || rawOutput
    },
    clearBuffer() {
      if (disposed || typeof terminal.clear !== 'function') return false
      terminal.clear()
      clearKeyboardSelectionState()
      searchAddon?.clearDecorations?.()
      onSearchResultsChange?.({ resultIndex: -1, resultCount: 0 })
      return true
    },
    findNext(query = '', options = {}) {
      if (disposed || !searchAddon) return false
      const term = String(query || '')
      if (!term) {
        searchAddon.clearDecorations?.()
        clearKeyboardSelectionState()
        onSearchResultsChange?.({ resultIndex: -1, resultCount: 0 })
        return false
      }
      return searchAddon.findNext(term, createSearchOptions(options)) === true
    },
    findPrevious(query = '', options = {}) {
      if (disposed || !searchAddon) return false
      const term = String(query || '')
      if (!term) {
        searchAddon.clearDecorations?.()
        clearKeyboardSelectionState()
        onSearchResultsChange?.({ resultIndex: -1, resultCount: 0 })
        return false
      }
      return searchAddon.findPrevious(term, createSearchOptions(options)) === true
    },
    clearSearch() {
      if (disposed) return
      searchAddon?.clearDecorations?.()
      clearKeyboardSelectionState()
      onSearchResultsChange?.({ resultIndex: -1, resultCount: 0 })
    },
    setFontSize(nextFontSize = TERMINAL_FONT_SIZE_DEFAULT) {
      if (disposed) return
      const normalizedFontSize = clampTerminalFontSize(nextFontSize)
      if (normalizedFontSize === currentFontSize) return
      currentFontSize = normalizedFontSize
      terminal.options.fontSize = normalizedFontSize
      scheduler.schedule()
    },
    setTerminalSettings(nextTerminalSettings = DEFAULT_TERMINAL_SETTINGS) {
      if (disposed) return
      currentTerminalSettings = normalizeTerminalSettings(nextTerminalSettings)
      terminal.options.fontFamily = resolveTerminalFontFamily(currentTerminalSettings.fontFamily)
      terminal.options.scrollback = currentTerminalSettings.scrollback
      scheduler.schedule()
    },
    setWindowsPtyBuildNumber(nextBuildNumber = 0) {
      if (disposed || rendererPlatform !== 'win32') return
      const normalizedBuildNumber = Math.max(0, Math.trunc(Number(nextBuildNumber) || 0))
      if (normalizedBuildNumber === currentWindowsPtyBuildNumber) return
      currentWindowsPtyBuildNumber = normalizedBuildNumber
      terminal.options.windowsPty = buildTerminalOptions({
        platform: rendererPlatform,
        windowsPtyBuildNumber: normalizedBuildNumber,
      }).windowsPty
    },
    update({
      nextSessionId = '',
      nextRawOutput = '',
      nextOutputPosition = null,
      nextCanInteract = false,
      nextProjectFolder = currentProjectFolder,
      nextFontSize = currentFontSize,
      nextTerminalSettings = currentTerminalSettings,
      nextWindowsPtyBuildNumber = currentWindowsPtyBuildNumber,
      nextAccessibilityLabels = null,
    } = {}) {
      if (disposed) return
      localizeTerminalAccessibility(Terminal, terminal, nextAccessibilityLabels)
      controller.setTerminalSettings(nextTerminalSettings)
      controller.setWindowsPtyBuildNumber(nextWindowsPtyBuildNumber)
      controller.setFontSize(nextFontSize)
      currentProjectFolder = asTrimmedString(nextProjectFolder)
      fitTerminalToViewport()
      const normalizedSessionId = asTrimmedString(nextSessionId)
      const sessionChanged = normalizedSessionId !== sessionId
      const forceReplay = sessionChanged
      if (forceReplay) {
        resetTerminalOutput(terminal, inputReplayState)
        searchAddon?.clearDecorations?.()
        rawOutput = ''
        lastPublished = { sessionId: '', cols: 0, rows: 0 }
        lastVisibleTextSignature = ''
      }
      sessionId = normalizedSessionId
      canInteract = nextCanInteract === true
      if (forceReplay) {
        const nextOutput = String(nextRawOutput || '')
        if (nextOutput) writeTerminalOutput(terminal, nextOutput, inputReplayState)
        rawOutput = nextOutput
        keyboardSelectionAnchor = null
        keyboardSelectionFocus = null
      } else {
        rawOutput = syncTerminalOutputSafely(terminal, {
          prior: rawOutput,
          next: nextRawOutput,
          priorPosition: outputPosition,
          nextPosition: nextOutputPosition,
          inputReplayState,
          replyTo: canInteract ? sessionId : '',
        })
      }
      outputPosition = nextOutputPosition ? { endOffset: nextOutputPosition.endOffset, epoch: nextOutputPosition.epoch } : null
      if (sessionChanged || settleTimer === null) publishDimensions()
      scheduler.schedule()
    },
    dispose() {
      if (disposed) return
      disposed = true
      unsubscribeAppearance()
      scheduler.cancel()
      clearTimeout(settleTimer)
      disposeTerminalEvents()
      disposeViewportObservers?.()
      for (const eventName of keyboardEvents) {
        hostElement.removeEventListener(eventName, stopEventPropagation)
      }
      searchAddon?.dispose?.()
      webLinksAddon?.dispose?.()
      terminal.dispose()
    },
  }

  scheduler.schedule()
  return controller
}

export function createDefaultXtermViewportController({
  hostElement = null,
  onInput = null,
  onResize = null,
    onMetricsChange = null,
    onVisibleTextChange = null,
    onFocusChange = null,
  onSearchResultsChange = null,
  onOpenUrlLink = null,
  onOpenWorkspaceFileLink = null,
  onCopySelection = null,
  onPasteRequest = null,
  onFindRequest = null,
  onClearRequest = null,
  onNewTerminalRequest = null,
  onCloseTerminalRequest = null,
  onSwitchPreviousSessionRequest = null,
  onSwitchNextSessionRequest = null,
  projectFolder = '',
  windowsPtyBuildNumber = 0,
  fontSize = TERMINAL_FONT_SIZE_DEFAULT,
  terminalSettings = DEFAULT_TERMINAL_SETTINGS,
  onSelectionChange = null,
} = {}) {
  return createXtermViewportController({
    hostElement,
    createTerminal: (options) => new Terminal(options),
    createFitAddon: () => new FitAddon(),
    createSearchAddon: () => new SearchAddon(),
    createWebLinksAddon: (handler) => new WebLinksAddon(handler),
    projectFolder,
    windowsPtyBuildNumber,
    fontSize,
    terminalSettings,
    onInput,
    onResize,
    onMetricsChange,
    onVisibleTextChange,
    onFocusChange,
    onSearchResultsChange,
    onOpenUrlLink,
    onOpenWorkspaceFileLink,
    onCopySelection,
    onPasteRequest,
    onFindRequest,
    onClearRequest,
    onNewTerminalRequest,
    onCloseTerminalRequest,
    onSwitchPreviousSessionRequest,
    onSwitchNextSessionRequest,
    onSelectionChange,
  })
}
