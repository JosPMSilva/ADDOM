const PREVIEW_EVENT_CHANNELS = [
  'browser-preview:frame',
  'browser-preview:state',
  'browser-preview:show',
  'browser-preview:snapshot',
  'browser-preview:focus-address',
  'browser-preview:stop-turn',
  'browser-preview:annotation',
]
const SURFACE_MODES = new Set(['live', 'capturing', 'covered', 'hidden'])
const INPUT_TYPES = new Set(['mouse-move', 'mouse-down', 'mouse-up', 'wheel', 'key-down', 'key-up', 'release-keys', 'text'])

function createBrowserPreviewApi(deps) {
  const { invokeVersioned, sendVersioned, subVersioned, asTrimmedString, asPlainObject } = deps

  // One bridge listener per channel fans out to every preview view, so many views never hit
  // the per-channel subscription limit.
  const listeners = new Map(PREVIEW_EVENT_CHANNELS.map((channel) => [channel, new Set()]))
  const cleanups = new Map()

  function subscribe(channel, cb) {
    if (typeof cb !== 'function') throw new TypeError('callback must be a function')
    const set = listeners.get(channel)
    set.add(cb)
    if (!cleanups.has(channel)) {
      cleanups.set(channel, subVersioned(channel, (payload) => {
        for (const listener of [...set]) listener(payload)
      }))
    }
    return () => {
      set.delete(cb)
      if (set.size > 0) return
      cleanups.get(channel)?.()
      cleanups.delete(channel)
    }
  }

  const finite = (value) => (Number.isFinite(Number(value)) ? Number(value) : 0)
  const display = (value) => {
    const source = asPlainObject(value)
    return { width: finite(source.width), height: finite(source.height), scale: finite(source.scale) || 1 }
  }

  return {
    attach: (threadId, size) => invokeVersioned('browser-preview:attach', {
      threadId: asTrimmedString(threadId),
      display: display(size),
    }),
    detach: (threadId) => invokeVersioned('browser-preview:detach', { threadId: asTrimmedString(threadId) }),
    clearData: () => invokeVersioned('browser-preview:clear-data', {}),
    editContext: threadId => invokeVersioned('browser-preview:edit-context', { threadId: asTrimmedString(threadId) }),
    edit: (threadId, contextId, action, text = '') => invokeVersioned('browser-preview:edit', {
      threadId: asTrimmedString(threadId), contextId: asTrimmedString(contextId), action: asTrimmedString(action),
      text: typeof text === 'string' ? text : '',
    }),
    open: (threadId, url) => invokeVersioned('browser-preview:open', {
      threadId: asTrimmedString(threadId),
      url: asTrimmedString(url).slice(0, 4096),
    }),
    history: (threadId, action) => invokeVersioned('browser-preview:history', {
      threadId: asTrimmedString(threadId),
      action: asTrimmedString(action),
    }),
    tab: (threadId, action, tabId = 0, index = 0) => invokeVersioned('browser-preview:tab', {
      threadId: asTrimmedString(threadId),
      action: asTrimmedString(action),
      tabId: Number.isSafeInteger(Number(tabId)) ? Math.max(0, Number(tabId)) : 0,
      index: Number.isSafeInteger(Number(index)) ? Math.max(0, Number(index)) : 0,
    }),
    answerRequest: (threadId, action, requestId, text) => invokeVersioned('browser-preview:request', {
      threadId: asTrimmedString(threadId),
      action: asTrimmedString(action),
      requestId: Number.isSafeInteger(requestId) ? Math.max(0, requestId) : 0,
      ...(typeof text === 'string' ? { text: text.slice(0, 10000) } : {}),
    }),
    openFile: (threadId, projectRoot = '', filePath = '') => invokeVersioned('browser-preview:open-file', {
      threadId: asTrimmedString(threadId),
      projectRoot: typeof projectRoot === 'string' ? projectRoot.trim().slice(0, 4096) : '',
      ...(typeof filePath === 'string' && filePath.trim() ? { filePath: filePath.trim().slice(0, 4096) } : {}),
    }),
    openMockup: (threadId, html = '') => invokeVersioned('browser-preview:open-mockup', {
      threadId: asTrimmedString(threadId),
      html: typeof html === 'string' ? html : '',
    }),
    capture: (threadId) => invokeVersioned('browser-preview:capture', { threadId: asTrimmedString(threadId) }),
    saveScreenshot: (threadId, projectRoot = '') => invokeVersioned('browser-preview:save-screenshot', {
      threadId: asTrimmedString(threadId),
      projectRoot: typeof projectRoot === 'string' ? projectRoot.trim().slice(0, 4096) : '',
    }),
    setViewport: (threadId, viewport = {}) => {
      const source = asPlainObject(viewport)
      return invokeVersioned('browser-preview:viewport', {
        threadId: asTrimmedString(threadId),
        preset: asTrimmedString(source.preset),
        width: finite(source.width),
        height: finite(source.height),
      })
    },
    setDisplay: (threadId, size) => sendVersioned('browser-preview:display', {
      threadId: asTrimmedString(threadId),
      ...display(size),
    }),
    input: (threadId, event = {}) => {
      const source = asPlainObject(event)
      const type = asTrimmedString(source.type)
      if (!INPUT_TYPES.has(type)) return
      sendVersioned('browser-preview:input', {
        threadId: asTrimmedString(threadId),
        event: {
          type,
          x: finite(source.x),
          y: finite(source.y),
          button: asTrimmedString(source.button),
          clickCount: finite(source.clickCount),
          deltaX: finite(source.deltaX),
          deltaY: finite(source.deltaY),
          key: typeof source.key === 'string' ? source.key.slice(0, 32) : '',
          text: typeof source.text === 'string' ? source.text.slice(0, 10000) : '',
        },
      })
    },
    ackFrame: (threadId) => sendVersioned('browser-preview:frame-ack', { threadId: asTrimmedString(threadId) }),
    setSurface: (threadId, surface = {}) => {
      const source = asPlainObject(surface)
      const mode = asTrimmedString(source.mode)
      sendVersioned('browser-preview:surface', {
        threadId: asTrimmedString(threadId),
        x: finite(source.x),
        y: finite(source.y),
        width: finite(source.width),
        height: finite(source.height),
        mode: SURFACE_MODES.has(mode) ? mode : 'hidden',
        generation: Math.max(0, Math.trunc(finite(source.generation))),
      })
    },
    setControl: (threadId, look = null) => {
      const source = asPlainObject(look)
      const colors = asPlainObject(source.colors)
      sendVersioned('browser-preview:control', {
        threadId: asTrimmedString(threadId),
        look: look ? {
          message: asTrimmedString(source.message),
          stop: asTrimmedString(source.stop),
          zoom: finite(source.zoom),
          beside: source.beside === true,
          colors: Object.fromEntries(['surface', 'text', 'border', 'hover'].map((name) => [name, asTrimmedString(colors[name])])),
        } : null,
      })
    },
    focusPage: (threadId) => sendVersioned('browser-preview:focus', { threadId: asTrimmedString(threadId) }),
    onFrame: (cb) => subscribe('browser-preview:frame', cb),
    onState: (cb) => subscribe('browser-preview:state', cb),
    onShow: (cb) => subscribe('browser-preview:show', cb),
    onSnapshot: (cb) => subscribe('browser-preview:snapshot', cb),
    onFocusAddress: (cb) => subscribe('browser-preview:focus-address', cb),
    annotate: (threadId, action, options = {}) => {
      const source = asPlainObject(options)
      return invokeVersioned('browser-preview:annotate', {
        threadId: asTrimmedString(threadId),
        action: asTrimmedString(action),
        ref: asTrimmedString(source.ref),
      })
    },
    onAnnotation: (cb) => subscribe('browser-preview:annotation', cb),
    onStopTurn: (cb) => subscribe('browser-preview:stop-turn', cb),
  }
}

module.exports = {
  createBrowserPreviewApi,
}
