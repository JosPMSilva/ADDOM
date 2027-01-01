import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { BROWSER_VIEWPORT_FIT, resolveBrowserPreviewScale } from '../../../common/browser-viewports.mjs'
import { normalizeUiZoomFactor } from '../../../common/ui/application-zoom.mjs'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import useAppStore from '../../store/useAppStore.js'
import { confirmDeleteBrowsingData } from './browser-data.mjs'
import useBrowserPreviewStore from '../../store/useBrowserPreviewStore.js'
import useChatStore from '../../store/useChatStore.js'
import { threadSessionHasLiveState } from '../../store/chat/thread-session-store-utils.mjs'
import useSettingsStore from '../../store/useSettingsStore.js'
import Icon from '../ui/Icon.jsx'
import PointerMenu from '../ui/PointerMenu.jsx'
import {
  BROWSER_PREVIEW_TOOLBAR_HEIGHT,
  EMPTY_BROWSER_PREVIEW_STATE,
  browserPreviewErrorMessage,
  browserPreviewPageMenuItems,
  browserPreviewPresetIcon,
  browserPreviewPresetItems,
  browserPreviewPresetLabel,
  browserPreviewScalePercent,
  classifyPreviewKey,
  createPreviewClickCounter,
  isBrowserPreviewFrameCurrent,
  isBrowserPreviewFrameAlreadyDrawn,
  acknowledgeBrowserPreviewFrame,
  mapPreviewPointToPage,
  previewCommittedText,
  previewMouseButton,
} from './browser-preview-view-model.mjs'
import { hasRoomBesideNativePage, resolveNativePreviewBox } from './browser-preview-native-surface.mjs'
import useNativePreviewSurface from './use-native-preview-surface.js'
import useBrowserAnnotation from './use-browser-annotation.js'
import BrowserPageNote from './BrowserPageNote.jsx'
import useBrowserAgentControl from './use-browser-agent-control.js'
import { takeBrowserPendingAddress, takeBrowserPendingFile, takeBrowserPendingMockup } from './browser-pending-address.mjs'
import BrowserDownloadsMenu from './BrowserDownloadsMenu.jsx'
import BrowserPageDownloads, { BrowserPageQuestion } from './BrowserPageRequests.jsx'
import BrowserPreviewTextMenu from './BrowserPreviewTextMenu.jsx'
import { offerFilesToComposer } from './composer-file-offers.mjs'

const BUTTON_CLASS = 'flex size-7 shrink-0 items-center justify-center rounded-md text-text-tertiary outline-none transition-colors hover:bg-surface-panel hover:text-text-primary disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-text-tertiary'
// Back, forward and reload sit close together, leaving the width to the address.
const NAV_BUTTON_CLASS = BUTTON_CLASS.replace('size-7', 'h-7 w-6')
// The workspace header band (chat, rail, panel headers) the toolbar takes when it stands in for one.
// Past this the address field stops growing; the page actions keep to the right edge.
const ADDRESS_MAX_WIDTH = 720
// Wheel deltas in lines or pages become pixels, as a browser would scroll them.
const WHEEL_LINE_PX = 40

function previewApi() {
  return typeof window !== 'undefined' ? window.addom?.browserPreview || null : null
}

function shownAddress(url = '') {
  return url === 'about:blank' ? '' : url
}

/**
 * The website preview: the page of the thread's browser, scaled to fit the pane. The agent's
 * browser actions show here, and the user can click, scroll and type on the same page.
 * A native page is drawn by the app over the page box and takes input itself; a recorded
 * session streams its page into the box instead.
 */
/** `shown` is false while the pane stays attached behind another tab. */
export default function BrowserPreviewView({ view, shown = true }) {
  const { t } = useRendererTranslation(['core'])
  const threadId = String(view?.threadId || '')
  const state = useBrowserPreviewStore((s) => s.statesByThreadId[threadId]) || EMPTY_BROWSER_PREVIEW_STATE
  const receivePreviewState = useBrowserPreviewStore((s) => s.receivePreviewState)
  // Read only while something waits for the agent's turn to end, so streaming stays off this path.
  const threadRunning = useChatStore((s) => (state.agentSized === true || state.agentControl === true) && threadSessionHasLiveState(
    s.activeThreadId === threadId ? s : s.threadStateById?.[threadId],
  ))
  const projectFolder = useAppStore((s) => s.projectFolder)
  const zoom = useSettingsStore((s) => normalizeUiZoomFactor(s.coreSettings?.uiZoomFactor))
  const hintId = useId()
  const sectionRef = useRef(null)
  const stageRef = useRef(null)
  const pageRef = useRef(null)
  const inputRef = useRef(null)
  const textMenuRef = useRef(null)
  const addressRef = useRef(null)
  const presetButtonRef = useRef(null)
  const pageMenuButtonRef = useRef(null)
  const displayRef = useRef({ width: -1, height: -1, scale: 0 })
  const frameRef = useRef(null)
  const drawnFrameSrcRef = useRef('')
  const clickCounterRef = useRef(null)
  const pressRef = useRef({ button: '', clickCount: 1 })
  const moveRef = useRef({ frame: 0, point: null })
  const menuClosedAtRef = useRef(0)
  const [stage, setStage] = useState({ width: 0, height: 0 })
  const [frame, setFrame] = useState(null)
  const [address, setAddress] = useState('')
  const [addressDirty, setAddressDirty] = useState(false)
  const [presetMenu, setPresetMenu] = useState(null)
  const [pageMenu, setPageMenu] = useState(null)
  const [requestError, setRequestError] = useState('')
  // The input field sits where the user last pressed, so an IME opens its candidates there.
  const [inputAt, setInputAt] = useState({ left: 0, top: 0 })

  const sendInput = (event) => previewApi()?.input(threadId, event)
  const applyResult = (result) => {
    if (result?.ok && result.state) {
      setRequestError('')
      receivePreviewState(result.state)
    } else if (result && result.ok === false) {
      setRequestError(String(result.error || ''))
    }
  }

  useEffect(() => {
    if (!addressDirty) setAddress(shownAddress(state.url))
  }, [addressDirty, state.url])

  useEffect(() => {
    // Once the real page is back, a recording's last picture must not open the next recording.
    if (!state.open || state.native) {
      frameRef.current = null
      drawnFrameSrcRef.current = ''
      setFrame(null)
    }
  }, [state.native, state.open])

  useEffect(() => {
    const api = previewApi()
    if (!api || !threadId) return undefined
    let disposed = false
    const offFocusAddress = api.onFocusAddress?.((payload) => {
      if (disposed || payload?.threadId !== threadId) return
      addressRef.current?.focus()
      addressRef.current?.select()
    }) || (() => {})
    const offFrame = api.onFrame((payload) => {
      if (disposed || payload?.threadId !== threadId || !payload.data) return
      const next = { src: `data:image/jpeg;base64,${payload.data}`, width: Number(payload.width) || 0, height: Number(payload.height) || 0 }
      const alreadyDrawn = isBrowserPreviewFrameAlreadyDrawn(frameRef.current, next, drawnFrameSrcRef.current)
      frameRef.current = next
      setFrame(next)
      if (alreadyDrawn) acknowledgeBrowserPreviewFrame(next, next.src, () => api.ackFrame(threadId))
    })
    const node = stageRef.current
    void api.attach(threadId, {
      width: node?.clientWidth || 0,
      height: node?.clientHeight || 0,
      scale: window.devicePixelRatio || 1,
    }).then((result) => {
      if (disposed || !result?.ok) return
      if (result.state) receivePreviewState(result.state)
      // An address typed in the panel before the browser was open loads now.
      const typed = takeBrowserPendingAddress(threadId)
      if (typed) void api.open(threadId, typed).then((opened) => { if (!disposed && opened?.state) receivePreviewState(opened.state) }).catch(() => {})
      // So does a project page opened from a file row or link.
      const mockup = takeBrowserPendingMockup(threadId)
      if (mockup) void api.openMockup(threadId, mockup).then((opened) => { if (!disposed && opened?.state) receivePreviewState(opened.state) }).catch(() => {})
      const page = takeBrowserPendingFile(threadId)
      if (page) void api.openFile(threadId, page.projectRoot, page.filePath).then((opened) => { if (!disposed && opened?.state) receivePreviewState(opened.state) }).catch(() => {})
    }).catch(() => {})
    return () => {
      disposed = true
      offFocusAddress()
      offFrame()
      // The picture belongs to this thread's page; the next thread's page has its own.
      frameRef.current = null
      drawnFrameSrcRef.current = ''
      setFrame(null)
      void api.detach(threadId)?.catch?.(() => {})
    }
  }, [receivePreviewState, threadId])

  // The page follows the pane size; a hidden pane reports 0 and the stream pauses.
  useLayoutEffect(() => {
    const node = stageRef.current
    if (!node) return undefined
    const report = () => {
      const next = { width: Math.round(node.clientWidth), height: Math.round(node.clientHeight), scale: window.devicePixelRatio || 1 }
      setStage((current) => (current.width === next.width && current.height === next.height ? current : { width: next.width, height: next.height }))
      const last = displayRef.current
      if (last.width === next.width && last.height === next.height && last.scale === next.scale) return
      displayRef.current = next
      previewApi()?.setDisplay(threadId, next)
    }
    report()
    if (typeof ResizeObserver !== 'function') return undefined
    const observer = new ResizeObserver(report)
    observer.observe(node)
    return () => observer.disconnect()
  }, [threadId])

  useEffect(() => () => {
    if (moveRef.current.frame) window.cancelAnimationFrame(moveRef.current.frame)
  }, [])

  // A size the agent set serves its turn; afterwards the page fills the pane again.
  // A size the user picked is theirs and stays.
  useEffect(() => {
    if (!state.agentSized || threadRunning || !threadId) return
    void previewApi()?.setViewport(threadId, { preset: BROWSER_VIEWPORT_FIT })
      .then((result) => { if (result?.ok && result.state) receivePreviewState(result.state) })
      .catch(() => {})
  }, [receivePreviewState, state.agentSized, threadId, threadRunning])

  const viewport = state.viewport || (frame?.width > 0 && frame?.height > 0 ? { width: frame.width, height: frame.height } : null)
  const frameCurrent = isBrowserPreviewFrameCurrent(frame, viewport)
  useEffect(() => {
    // A discarded old-size frame has no image load event to acknowledge it.
    if (!frameCurrent) {
      if (frameRef.current !== frame) return
      drawnFrameSrcRef.current = ''
      acknowledgeBrowserPreviewFrame(frame, frame?.src, () => previewApi()?.ackFrame(threadId))
    }
  }, [frame, frameCurrent, threadId])
  const pageShown = Boolean(state.open && viewport)
  const native = state.native === true
  const { still, placement: stillPlacement } = useNativePreviewSurface({ threadId, enabled: native && pageShown, boxRef: pageRef })
  useEffect(() => {
    const node = inputRef.current
    if (!node) return undefined
    // Native beforeinput (React's onBeforeInput is a different, older event).
    const onBeforeInput = (event) => {
      const text = previewCommittedText(event)
      if (!text) return
      event.preventDefault()
      previewApi()?.input(threadId, { type: 'text', text })
    }
    node.addEventListener('beforeinput', onBeforeInput)
    return () => node.removeEventListener('beforeinput', onBeforeInput)
  }, [pageShown, threadId])
  const fitted = state.preset === BROWSER_VIEWPORT_FIT
  const nativeBox = native ? resolveNativePreviewBox(viewport, stage, { zoom, fit: fitted }) : null
  useBrowserAgentControl({
    threadId,
    touched: native && state.agentControl === true,
    running: threadRunning,
    message: t('core:browserPreview.agentControl.message', { defaultValue: 'ADDOM is controlling this page' }),
    stop: t('core:browserPreview.agentControl.stop', { defaultValue: 'Stop' }),
    zoom,
    beside: hasRoomBesideNativePage(nativeBox, stage),
  })
  const scale = nativeBox ? nativeBox.scale : viewport ? resolveBrowserPreviewScale(viewport, stage) : 1
  const percent = nativeBox ? Math.round(nativeBox.scale * 100) : viewport ? browserPreviewScalePercent(viewport, stage) : 100
  const presetLabel = browserPreviewPresetLabel(t, state)
  const errorMessage = browserPreviewErrorMessage(t, requestError || state.error)
  const pageLabel = state.title
    ? t('core:browserPreview.pageTitled', { title: state.title, defaultValue: 'Web page: {{title}}' })
    : t('core:browserPreview.page', { defaultValue: 'Web page' })

  // A blank page shows the pane's own empty state, not a white page, until something loads.
  // The browser's own error page is a white sheet in every theme, so the pane says what happened instead.
  const failedPage = state.open && state.failed && Boolean(errorMessage)
  const blankPage = failedPage || (!state.loading && (!state.url || state.url === 'about:blank'))
  const canAnnotate = native && pageShown && shown && !blankPage && state.pdf !== true && state.agentControl !== true && !state.question
  const annotation = useBrowserAnnotation({ threadId, enabled: canAnnotate, shown, loading: state.loading, sectionRef })
  const annotateLabel = t('core:browserPreview.annotate.button', { defaultValue: 'Annotate the page' })
  const navigate = async (target) => {
    const result = await previewApi()?.open(threadId, target).catch(() => null)
    applyResult(result)
  }
  const answerRequest = async (action, requestId, text) => {
    applyResult(await previewApi()?.answerRequest?.(threadId, action, requestId, text).catch(() => null))
  }
  const runHistory = async (action) => {
    const result = await previewApi()?.history(threadId, action).catch(() => null)
    applyResult(result)
  }
  // Showing a page's panel tab puts that page in use, for the agent too.
  const pageTabId = Number(view?.tabId) || 0
  useEffect(() => {
    if (!shown) return
    const current = useBrowserPreviewStore.getState().statesByThreadId[threadId]
    const active = (current?.tabs || []).find((tab) => tab.active)?.id || 0
    if (pageTabId && active && active !== pageTabId) void previewApi()?.tab?.(threadId, 'switch', pageTabId, 0).catch(() => null)
    // A new, blank page waits for an address.
    const page = (current?.tabs || []).find((tab) => tab.id === pageTabId)
    if (page && (!page.url || page.url === 'about:blank')) addressRef.current?.focus()
  }, [pageTabId, shown, threadId])
  const choosePageAction = async (id) => {
    setPageMenu(null)
    pageMenuButtonRef.current?.focus()
    if (id === 'external') void window.addom?.shell?.openExternal?.(state.url)
    else if (id === 'copy') void window.addom?.clipboard?.writeText?.(state.url)
    else if (id === 'attach-screenshot') {
      const shot = (await previewApi()?.capture?.(threadId).catch(() => null))?.state
      if (shot?.data) offerFilesToComposer(threadId, [new File([shot.data], shot.name, { type: 'image/png' })])
    } else if (id === 'screenshot') applyResult(await previewApi()?.saveScreenshot?.(threadId, projectFolder).catch(() => null))
    else if (id === 'open-file') applyResult(await previewApi()?.openFile?.(threadId, projectFolder).catch(() => null))
    else if (id === 'settings') useAppStore.getState().openSettingsTarget({ categoryId: 'browser', sectionId: 'browser' })
    else if (id === 'delete-data') await confirmDeleteBrowsingData(t)
  }
  const choosePreset = async (preset) => {
    setPresetMenu(null)
    presetButtonRef.current?.focus()
    const result = await previewApi()?.setViewport(threadId, { preset }).catch(() => null)
    applyResult(result)
  }

  const handleAddressSubmit = (event) => {
    event.preventDefault()
    const target = address.trim()
    if (!target) return
    setAddressDirty(false)
    inputRef.current?.focus({ preventScroll: true })
    void navigate(target)
  }
  const handleAddressKeyDown = (event) => {
    if (event.key === 'Escape' && addressDirty) {
      event.preventDefault()
      event.stopPropagation()
      setAddressDirty(false)
      setAddress(shownAddress(state.url))
    } else if (event.key === 'F6' && native && pageShown) {
      event.preventDefault()
      previewApi()?.focusPage?.(threadId)
    } else if (event.key === 'F6' && inputRef.current) {
      event.preventDefault()
      inputRef.current.focus({ preventScroll: true })
    }
  }

  const pagePoint = (event) => mapPreviewPointToPage(event, pageRef.current?.getBoundingClientRect?.(), viewport)
  const dropPendingMove = () => {
    if (moveRef.current.frame) window.cancelAnimationFrame(moveRef.current.frame)
    moveRef.current = { frame: 0, point: null }
  }
  const handlePointerDown = (event) => {
    if (!frameCurrent) return
    const button = previewMouseButton(event.button)
    if (!button) return
    event.preventDefault()
    const box = pageRef.current?.getBoundingClientRect?.()
    if (box) setInputAt({ left: Math.max(0, event.clientX - box.left), top: Math.max(0, event.clientY - box.top) })
    inputRef.current?.focus({ preventScroll: true })
    event.currentTarget.setPointerCapture?.(event.pointerId)
    dropPendingMove()
    if (!clickCounterRef.current) clickCounterRef.current = createPreviewClickCounter()
    const point = pagePoint(event)
    const clickCount = clickCounterRef.current(point.x, point.y, button)
    pressRef.current = { button, clickCount }
    sendInput({ type: 'mouse-down', ...point, button, clickCount })
  }
  const handlePointerMove = (event) => {
    if (!frameCurrent) return
    moveRef.current.point = pagePoint(event)
    if (moveRef.current.frame) return
    moveRef.current.frame = window.requestAnimationFrame(() => {
      const point = moveRef.current.point
      moveRef.current = { frame: 0, point: null }
      if (point) sendInput({ type: 'mouse-move', ...point })
    })
  }
  const handlePointerUp = (event) => {
    const press = pressRef.current
    if (!press.button) return
    pressRef.current = { button: '', clickCount: 1 }
    dropPendingMove()
    sendInput({ type: 'mouse-up', ...pagePoint(event), button: press.button, clickCount: press.clickCount })
  }
  const handleWheel = (event) => {
    if (!frameCurrent) return
    const unit = event.deltaMode === 1 ? WHEEL_LINE_PX : event.deltaMode === 2 ? (viewport?.height || 0) : 1
    // The page is shown smaller than its size, so a scroll moves it as far on screen as the wheel did.
    const factor = unit / Math.max(0.05, scale)
    sendInput({ type: 'wheel', ...pagePoint(event), deltaX: event.deltaX * factor, deltaY: event.deltaY * factor })
  }
  const handleKeyDown = (event) => {
    if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
      void textMenuRef.current?.open(event, true)
      return
    }
    const kind = classifyPreviewKey(event)
    if (kind === 'address') {
      event.preventDefault()
      addressRef.current?.focus()
      addressRef.current?.select()
      return
    }
    if (kind !== 'forward') return
    event.preventDefault()
    event.stopPropagation()
    if (!frameCurrent) return
    sendInput({ type: 'key-down', key: event.key })
  }
  const handleKeyUp = (event) => {
    if (classifyPreviewKey(event) !== 'forward') return
    event.preventDefault()
    event.stopPropagation()
    sendInput({ type: 'key-up', key: event.key })
  }
  const handleCompositionEnd = (event) => {
    const text = previewCommittedText({ type: 'compositionend', data: event.data })
    event.currentTarget.value = ''
    if (text) sendInput({ type: 'text', text })
  }
  const handlePaste = (event) => {
    const text = event.clipboardData?.getData('text/plain') || ''
    if (!text) return
    event.preventDefault()
    if (!frameCurrent) return
    sendInput({ type: 'text', text })
  }
  const ackFrame = (event) => {
    const src = event.currentTarget.currentSrc || event.currentTarget.src
    const current = frameRef.current
    if (current?.src !== src) return
    drawnFrameSrcRef.current = src
    acknowledgeBrowserPreviewFrame(current, src, () => previewApi()?.ackFrame(threadId))
  }

  const openPresetMenu = () => {
    const rect = presetButtonRef.current?.getBoundingClientRect?.()
    setPresetMenu(rect ? { point: { x: rect.right, y: rect.bottom + 4 }, alignEnd: true } : null)
  }
  const shownWidth = nativeBox ? nativeBox.width : viewport ? Math.max(1, Math.floor(viewport.width * scale)) : 0
  const shownHeight = nativeBox ? nativeBox.height : viewport ? Math.max(1, Math.floor(viewport.height * scale)) : 0
  const errorBanner = errorMessage && !failedPage ? (
    <p role="status" data-ui="browser-preview-error"
      className={native
        ? 'shrink-0 border-b border-surface-border bg-surface-panel px-3 py-1.5 text-[11px] text-danger-soft'
        : 'absolute inset-x-2 top-2 rounded-md border border-surface-border bg-surface-panel px-3 py-1.5 text-[11px] text-danger-soft shadow-sm'}>
      {errorMessage}
    </p>
  ) : null
  const sizeLabel = t('core:browserPreview.pageSize', {
    size: presetLabel,
    percent,
    defaultValue: 'Page size: {{size}}, shown at {{percent}}%',
  })

  return (
    <section
      ref={sectionRef}
      className="@container/browser flex h-full min-h-0 flex-col bg-surface"
      data-ui="browser-preview-view"
      aria-label={t('core:browserPreview.title', { defaultValue: 'Browser' })}
    >
      <div
        // A narrow pane gives the address a row of its own, so the controls beside it never leave the pane;
        // the two rows then get even space above, between and below.
        className="relative flex shrink-0 items-center gap-1 border-b border-divider px-2"
        style={{ minHeight: BROWSER_PREVIEW_TOOLBAR_HEIGHT }}
        data-ui="browser-preview-toolbar"
      >
        <span className="flex shrink-0 items-center">
        <button type="button" className={NAV_BUTTON_CLASS} disabled={!state.canGoBack} onClick={() => void runHistory('back')}
          aria-label={t('core:browserPreview.back', { defaultValue: 'Back' })} title={t('core:browserPreview.back', { defaultValue: 'Back' })}>
          <Icon name="arrow-left" size={15} />
        </button>
        <button type="button" className={NAV_BUTTON_CLASS} disabled={!state.canGoForward} onClick={() => void runHistory('forward')}
          aria-label={t('core:browserPreview.forward', { defaultValue: 'Forward' })} title={t('core:browserPreview.forward', { defaultValue: 'Forward' })}>
          <Icon name="arrow-right" size={15} />
        </button>
        {state.loading ? (
          <button type="button" className={NAV_BUTTON_CLASS} onClick={() => void runHistory('stop')}
            aria-label={t('core:browserPreview.stop', { defaultValue: 'Stop loading' })} title={t('core:browserPreview.stop', { defaultValue: 'Stop loading' })}>
            <Icon name="x" size={15} />
          </button>
        ) : (
          <button type="button" className={NAV_BUTTON_CLASS} disabled={!state.open} onClick={() => void runHistory('reload')}
            aria-label={t('core:browserPreview.reload', { defaultValue: 'Reload' })} title={t('core:browserPreview.reload', { defaultValue: 'Reload' })}>
            <Icon name="addom:reload" size={15} />
          </button>
        )}
        </span>
        <form className="mx-1 min-w-0 flex-1" style={{ maxWidth: ADDRESS_MAX_WIDTH }} onSubmit={handleAddressSubmit}>
          <input
            ref={addressRef}
            type="text"
            inputMode="url"
            spellCheck={false}
            autoComplete="off"
            value={address}
            onChange={(event) => {
              setAddress(event.target.value)
              setAddressDirty(true)
            }}
            onFocus={(event) => event.target.select()}
            onKeyDown={handleAddressKeyDown}
            aria-label={t('core:browserPreview.address', { defaultValue: 'Page address' })}
            placeholder={t('core:browserPreview.addressPlaceholder', { defaultValue: 'Enter an address, like localhost:5173' })}
            className="h-7 w-full rounded-md border border-surface-border bg-surface px-2 font-mono text-[11px] text-text-primary outline-none placeholder:font-sans placeholder:text-text-muted focus:border-border-strong"
            data-ui="browser-preview-address"
          />
        </form>
        <button
          type="button"
          className={`-mr-1 ml-auto flex h-7 min-w-7 shrink-0 items-center justify-center gap-1 rounded-md px-1.5 text-[11px] outline-none transition-colors disabled:opacity-40 ${annotation.on
            ? 'bg-surface-selected text-text-primary'
            : 'text-text-tertiary enabled:hover:bg-surface-panel enabled:hover:text-text-primary'}`}
          disabled={!canAnnotate}
          aria-pressed={annotation.on}
          aria-label={annotation.count ? `${annotateLabel}, ${t('core:browserPreview.annotate.waiting', { count: annotation.count, defaultValue: '{count, plural, one {# note} other {# notes}}' })}` : annotateLabel}
          title={annotateLabel}
          onClick={annotation.toggle}
          data-ui="browser-preview-annotate"
        >
          <Icon name="annotate" size={15} />
          {annotation.count ? <span className="tabular-nums">{annotation.count}</span> : null}
        </button>
        <button
          ref={presetButtonRef}
          type="button"
          // No gap before the page menu: like maximize and close above them, the two buttons touch and line up.
          className="-mr-1 flex h-7 min-w-7 shrink-0 items-center justify-center gap-1 rounded-md px-1.5 text-[11px] text-text-tertiary outline-none transition-colors hover:bg-surface-panel hover:text-text-primary"
          aria-haspopup="menu"
          aria-expanded={presetMenu ? true : false}
          aria-label={sizeLabel}
          title={sizeLabel}
          onClick={() => {
            // The menu closes on this button's own press, so a press that just closed it stays closed.
            if (!presetMenu && Date.now() - menuClosedAtRef.current > 250) openPresetMenu()
          }}
          data-ui="browser-preview-size"
        >
          <Icon name={browserPreviewPresetIcon(state.preset)} size={14} />
          {/* The scale shows only when the page is not at its own size. */}
          {percent !== 100 ? <span className="tabular-nums" data-ui="browser-preview-scale">{percent}%</span> : null}
        </button>
        <BrowserDownloadsMenu downloads={state.downloads} className={BUTTON_CLASS} onAnswer={(...answer) => void answerRequest(...answer)} />
        <button ref={pageMenuButtonRef} type="button" className={BUTTON_CLASS}
          aria-haspopup="menu" aria-expanded={pageMenu ? true : false}
          onClick={() => {
            const rect = pageMenuButtonRef.current?.getBoundingClientRect?.()
            if (!pageMenu && rect && Date.now() - menuClosedAtRef.current > 250) setPageMenu({ point: { x: rect.right, y: rect.bottom + 4 }, alignEnd: true })
          }}
          aria-label={t('core:browserPreview.pageMenu', { defaultValue: 'Page actions' })}
          title={t('core:browserPreview.pageMenu', { defaultValue: 'Page actions' })}
          data-ui="browser-preview-page-menu-button">
          <Icon name="dots-three-vertical" size={15} />
        </button>
        {state.loading ? (
          <span aria-hidden="true" className="absolute inset-x-0 -bottom-px h-0.5 animate-pulse bg-accent" />
        ) : null}
      </div>
      {/* Nothing may overlap a native page, so its notices take a row of their own. */}
      {native ? errorBanner : null}
      <BrowserPageDownloads downloads={state.downloads} onAnswer={(...answer) => void answerRequest(...answer)} />
      <div
        ref={stageRef}
        className="relative min-h-0 flex-1 overflow-hidden bg-surface"
        aria-busy={state.loading ? true : undefined}
        data-ui="browser-preview-stage"
      >
        {state.open && viewport && native && !blankPage ? (
          <div className="absolute inset-0 flex items-start justify-center">
            {/* The app draws the page over this box; while app content covers it, a still is shown. */}
            <div
              ref={pageRef}
              role="application"
              tabIndex={0}
              aria-label={pageLabel}
              aria-describedby={hintId}
              className="relative shrink-0 overflow-hidden bg-surface outline-none"
              // A fitted page fills the stage in the same layout pass, so it never lags the pane.
              style={fitted ? { width: '100%', height: '100%' } : { width: shownWidth, height: shownHeight }}
              // Tabbing here moves into the page; focus returning to the window stays put.
              onFocus={(event) => { if (event.relatedTarget) previewApi()?.focusPage?.(threadId) }}
              data-ui="browser-preview-page"
              data-native="true"
            >
              {still ? (
                <img
                  src={still}
                  alt=""
                  draggable={false}
                  // Drawn where the live page was, so covering it does not move the page.
                  className="pointer-events-none absolute block select-none"
                  style={stillPlacement || { left: 0, top: 0, width: '100%', height: '100%' }}
                />
              ) : null}
            </div>
          </div>
        ) : state.open && viewport && !blankPage ? (
          <div className="absolute inset-0 flex items-start justify-center">
            <div
              ref={pageRef}
              role="application"
              aria-label={pageLabel}
              className="relative shrink-0 cursor-default overflow-hidden bg-surface outline-none focus-within:ring-2 focus-within:ring-accent"
              style={{ width: shownWidth, height: shownHeight }}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              onWheel={handleWheel}
              onKeyDown={handleKeyDown}
              onKeyUp={handleKeyUp}
              onPaste={handlePaste}
              onBlur={() => sendInput({ type: 'release-keys' })}
              onContextMenu={event => void textMenuRef.current?.open(event)}
              data-ui="browser-preview-page"
            >
              {frameCurrent ? (
                <img src={frame.src} alt="" draggable={false} onLoad={ackFrame} onError={ackFrame}
                  className="pointer-events-none block h-full w-full select-none" />
              ) : null}
              {/* Keys, paste and IME text enter here and go to the page; the field itself stays empty. */}
              <textarea
                ref={inputRef}
                aria-label={pageLabel}
                aria-describedby={hintId}
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
                rows={1}
                onCompositionEnd={handleCompositionEnd}
                className="pointer-events-none absolute h-5 w-px resize-none overflow-hidden border-0 bg-transparent p-0 text-[13px] text-transparent caret-transparent opacity-0 outline-none"
                style={{ left: inputAt.left, top: inputAt.top }}
                data-ui="browser-preview-input"
              />
            </div>
          </div>
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-2 px-6 text-center" data-ui="browser-preview-empty">
            <Icon name="globe" size={22} className="text-text-muted" />
            <p className="text-[12px] font-medium text-text-secondary">
              {failedPage ? errorMessage : state.open ? t('core:browserPreview.blankTitle', { defaultValue: 'New page' }) : t('core:browserPreview.emptyTitle', { defaultValue: 'No page open' })}
            </p>
            {failedPage ? (
              <button type="button" className="btn btn-secondary mt-1 px-2.5 py-1 text-[12px]" onClick={() => void runHistory('reload')}>
                {t('core:browserPreview.reload', { defaultValue: 'Reload' })}
              </button>
            ) : (
              <p className="max-w-[18rem] text-[11px] leading-relaxed text-text-tertiary">
                {t('core:browserPreview.emptyBody', {
                  defaultValue: 'Enter an address above, or ask the agent to open a page. You and the agent see and use the same page.',
                })}
              </p>
            )}
          </div>
        )}
        <span id={hintId} className="sr-only">
          {t('core:browserPreview.keyboardHint', { defaultValue: 'Keys go to the page. Press F6 to move to the address bar.' })}
        </span>
        {annotation.draft ? (
          <BrowserPageNote key={annotation.draft.note.ref} draft={annotation.draft} pageRef={pageRef} viewport={viewport} stage={stage}
            onText={annotation.setText} onClose={annotation.close} />
        ) : null}
        {state.question ? <BrowserPageQuestion key={state.question.id} question={state.question} onAnswer={(...answer) => void answerRequest(...answer)} /> : null}
        {native ? null : errorBanner}
      </div>
      <BrowserPreviewTextMenu ref={textMenuRef} threadId={threadId} enabled={!native && frameCurrent && pageShown}
        pageRef={pageRef} inputRef={inputRef} url={state.url} />
      <PointerMenu
        menu={presetMenu}
        items={browserPreviewPresetItems(t, state.preset)}
        label={t('core:browserPreview.pageSizeMenu', { defaultValue: 'Page size' })}
        dataUi="browser-preview-size-menu"
        size={{ width: 240, height: 200 }}
        onClose={(returnFocus) => {
          menuClosedAtRef.current = Date.now()
          setPresetMenu(null)
          if (returnFocus) presetButtonRef.current?.focus()
        }}
        onSelect={(id) => void choosePreset(id)}
      />
      <PointerMenu
        menu={pageMenu}
        items={browserPreviewPageMenuItems(t, state)}
        label={t('core:browserPreview.pageMenu', { defaultValue: 'Page actions' })}
        dataUi="browser-preview-page-menu"
        size={{ width: 220, height: 240 }}
        onClose={(returnFocus) => {
          menuClosedAtRef.current = Date.now()
          setPageMenu(null)
          if (returnFocus) pageMenuButtonRef.current?.focus()
        }}
        onSelect={(id) => void choosePageAction(id)}
      />
    </section>
  )
}
