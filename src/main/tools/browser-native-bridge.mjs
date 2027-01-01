import crypto from 'node:crypto'
import { createRequire } from 'node:module'

// The browser tool drives the preview's native pages with Playwright. Playwright speaks the
// DevTools protocol to a browser; this bridge plays that browser for the pages ADDOM owns,
// routing each command to the page's own `webContents.debugger`. No remote-debugging port is
// opened: the socket listens on loopback behind a random path, and accepts one client.

const BROWSER_SESSION = 'browser-session'
const CONTEXT_ID = 'addom-preview'
const MAX_MESSAGE_BYTES = 32 * 1024 * 1024
// The usual GPU texture limit, in device pixels.
const CAPTURE_TEXTURE_LIMIT = 16384

// The tallest strip, in CSS pixels, that stays under the texture limit and covers a whole number
// of device rows, so the strips meet without a gap or an overlap. A ratio with no such height
// near the limit gets the tallest strip that fits.
function captureStripHeight(devicePerCss) {
  const tallest = Math.floor(CAPTURE_TEXTURE_LIMIT / devicePerCss)
  for (let height = tallest; height > 0 && height > tallest - 64; height--) {
    const rows = height * devicePerCss
    if (Math.abs(rows - Math.round(rows)) < 1e-6) return height
  }
  return tallest
}
const UNDRIVEN_WORKERS = new Set(['service_worker', 'shared_worker'])
const POINT_METHODS = new Set([
  'Input.dispatchMouseEvent',
  'Input.dispatchDragEvent',
  'Input.synthesizeTapGesture',
  'Input.synthesizeScrollGesture',
  'Input.synthesizePinchGesture',
  'Input.emulateTouchFromMouseEvent',
])

const SCREENCAST_METHODS = new Set(['Page.startScreencast', 'Page.stopScreencast', 'Page.screencastFrameAck'])

class BridgeError extends Error {}

function sizeOf(value = {}) {
  return { width: Math.round(Number(value.width) || 0), height: Math.round(Number(value.height) || 0) }
}

function scaledPoint(params, scale) {
  if (scale === 1 || !params) return params
  const next = { ...params }
  if (Number.isFinite(next.x)) next.x *= scale
  if (Number.isFinite(next.y)) next.y *= scale
  if (Array.isArray(next.touchPoints)) {
    next.touchPoints = next.touchPoints.map((point) => ({ ...point, x: point.x * scale, y: point.y * scale }))
  }
  return next
}

/**
 * Routes DevTools protocol traffic between one Playwright client and the host's pages.
 * Presets larger than the pane render scaled, like DevTools device mode; input coordinates are
 * scaled the same way so the page receives them where Playwright aimed.
 */
export function createNativeCdpBridge({
  version = {},
  createTarget = async () => { throw new BridgeError('New pages are not available.') },
  closeTarget = async () => false,
  mayLeave = () => false,
  // Joins PNG strips, top to bottom, into one image of the requested format; the host owns images.
  stitchImages = null,
} = {}) {
  const targets = new Map()
  const sessions = new Map()
  const children = new Map()
  const aliases = new Map()
  let client = null
  let autoAttach = false
  let bounds = { width: 0, height: 0 }
  let fit = false

  function emit(message) {
    try {
      client?.send(JSON.stringify(message))
    } catch {
      // A closing socket drops events; the client is gone.
    }
  }

  function infoOf(target) {
    const described = target.describe?.() || {}
    return {
      targetId: target.targetId,
      type: 'page',
      title: String(described.title || ''),
      url: String(described.url || '') || 'about:blank',
      attached: true,
      canAccessOpener: Boolean(target.openerId),
      browserContextId: CONTEXT_ID,
      ...(target.openerId ? { openerId: target.openerId } : {}),
    }
  }

  function announce(target) {
    if (!autoAttach || !client || target.announced) return
    target.announced = true
    emit({ method: 'Target.attachedToTarget', params: { sessionId: target.sessionId, targetInfo: infoOf(target), waitingForDebugger: false } })
  }

  function scaleOf(target) {
    const size = target.applied
    if (target.recording || !size || bounds.width <= 0 || bounds.height <= 0) return 1
    return Math.min(1, bounds.width / Math.max(1, size.width), bounds.height / Math.max(1, size.height))
  }

  // In fit mode the page has no emulated size at all: like a browser tab, it takes the size
  // of its view, and Chromium lays it out again as the pane is resized. Playwright's sizes are
  // kept for when a fixed size is chosen. A fixed size is laid out as asked and drawn scaled
  // into the box. A page being recorded is off screen in a view of its own size, so it is never scaled.
  async function applyMetrics(target) {
    const metrics = target.metrics
    if ((fit && !target.recording) || !metrics) {
      if (!target.applied) return {}
      target.applied = null
      return await target.debugger.sendCommand('Emulation.clearDeviceMetricsOverride', {})
    }
    target.applied = { width: metrics.width, height: metrics.height }
    return await target.debugger.sendCommand('Emulation.setDeviceMetricsOverride', {
      ...metrics,
      // The native view owns its visible bounds. CDP must not cache and later restore an
      // older view size when a preset is cleared after the pane has been resized.
      dontSetVisibleSize: true,
      // Chromium draws at the screen's pixel ratio; the preset's own ratio would blur it.
      deviceScaleFactor: 0,
      scale: scaleOf(target),
    })
  }

  async function applyAll() {
    await Promise.all([...targets.values()].map((target) => applyMetrics(target).catch(() => {})))
  }

  function addTarget({ targetId, debugger: debuggerApi, openerId = '', describe, whileCapturing = (run) => run() } = {}) {
    if (!targetId || targets.has(targetId)) throw new BridgeError('The page is already known.')
    const target = {
      targetId,
      sessionId: `S${crypto.randomUUID()}`,
      debugger: debuggerApi,
      openerId: String(openerId || ''),
      describe,
      whileCapturing,
      metrics: null,
      applied: null,
      announced: false,
      recording: false,
    }
    const undriven = new Set()
    target.onMessage = (_event, method, params, childSession) => {
      // The driver takes this for a page that stays; one the user or agent chose to leave goes on.
      if (method === 'Page.javascriptDialogOpening' && mayLeave(targetId)) return
      if (method === 'Target.attachedToTarget' && params?.sessionId) {
        // A new target waits to be started. The driver detaches from these instead, which leaves them
        // waiting for good, so they start here and the driver never hears of them.
        if (UNDRIVEN_WORKERS.has(params.targetInfo?.type)) {
          undriven.add(params.sessionId)
          void target.debugger.sendCommand('Runtime.runIfWaitingForDebugger', {}, params.sessionId).catch(() => {})
          return
        }
        children.set(params.sessionId, { target, info: params.targetInfo, parentSession: childSession || target.sessionId })
      }
      // The user's element picker shares this debugger; the driver has no use for its events.
      if (method.startsWith('Overlay.')) return
      if (undriven.has(childSession)) return
      if (method === 'Target.detachedFromTarget' && undriven.delete(params?.sessionId)) return
      if (method === 'Target.detachedFromTarget' && params?.sessionId) children.delete(params.sessionId)
      if (childSession) return emit({ method, params, sessionId: childSession })
      emit({ method, params, sessionId: target.sessionId })
      for (const [alias, entry] of aliases) if (entry.target === target) emit({ method, params, sessionId: alias })
    }
    debuggerApi.on('message', target.onMessage)
    targets.set(targetId, target)
    sessions.set(target.sessionId, target)
    announce(target)
    return target
  }

  function removeTarget(targetId) {
    const target = targets.get(targetId)
    if (!target) return false
    targets.delete(targetId)
    sessions.delete(target.sessionId)
    target.debugger.removeListener?.('message', target.onMessage)
    for (const [id, entry] of children) if (entry.target === target) children.delete(id)
    for (const [id, entry] of aliases) if (entry.target === target) detachAlias(id)
    if (target.announced) emit({ method: 'Target.detachedFromTarget', params: { sessionId: target.sessionId, targetId } })
    return true
  }

  async function resize(next) {
    const size = sizeOf(next)
    if (size.width === bounds.width && size.height === bounds.height) return
    bounds = size
    // Only a fixed size is drawn scaled; a fitted page follows its view by itself.
    if (!fit) await applyAll()
  }

  async function setFit(next) {
    if (fit === (next === true)) return
    fit = next === true
    await applyAll()
  }

  /** A page being recorded keeps the size Playwright gives it, whatever the pane does. */
  async function setRecording(targetId, recording) {
    const target = targets.get(targetId)
    if (!target || target.recording === (recording === true)) return
    target.recording = recording === true
    await applyMetrics(target)
  }

  function detachAlias(id) {
    const entry = aliases.get(id)
    if (!entry) return false
    for (const [nestedId, nested] of aliases) if (nested.parentSession === id) detachAlias(nestedId)
    aliases.delete(id)
    emit({
      method: 'Target.detachedFromTarget',
      params: { sessionId: id, targetId: entry.target.targetId },
      ...(entry.parentSession ? { sessionId: entry.parentSession } : {}),
    })
    return true
  }

  async function rootCommand(method, params, { parentSession = '', currentTarget = null, child = null } = {}) {
    switch (method) {
      case 'Browser.getVersion':
        return { protocolVersion: '1.3', product: String(version.product || ''), revision: '', userAgent: String(version.userAgent || ''), jsVersion: String(version.jsVersion || '') }
      case 'Target.setAutoAttach':
        // Like Chromium, existing pages are announced before the reply.
        autoAttach = params.autoAttach === true
        for (const target of targets.values()) announce(target)
        return {}
      case 'Target.getTargetInfo': {
        if (!params.targetId && child) return { targetInfo: { ...child.info, browserContextId: CONTEXT_ID } }
        if (!params.targetId && currentTarget) return { targetInfo: infoOf(currentTarget) }
        if (!params.targetId) return { targetInfo: { targetId: 'browser', type: 'browser', title: '', url: '', attached: true, canAccessOpener: false } }
        const target = targets.get(params.targetId)
        if (target) return { targetInfo: infoOf(target) }
        const related = [...children.values()].find((entry) => entry.info?.targetId === params.targetId)
        if (related) return { targetInfo: { ...related.info, browserContextId: CONTEXT_ID } }
        throw new BridgeError(`No page with id ${params.targetId}.`)
      }
      case 'Target.getTargets':
        return { targetInfos: [...targets.values()].map(infoOf) }
      case 'Target.attachToBrowserTarget':
        return { sessionId: BROWSER_SESSION }
      case 'Target.attachToTarget': {
        const target = targets.get(params.targetId)
        if (!target) throw new BridgeError(`No page with id ${params.targetId}.`)
        const alias = `A${crypto.randomUUID()}`
        aliases.set(alias, { target, parentSession })
        return { sessionId: alias }
      }
      case 'Target.detachFromTarget': {
        if (detachAlias(params.sessionId)) return {}
        const related = children.get(params.sessionId)
        if (!related) throw new BridgeError('Only extra sessions can be detached; close the page instead.')
        const ownerSession = related.parentSession === related.target.sessionId ? undefined : related.parentSession
        return await related.target.debugger.sendCommand(method, params, ownerSession)
      }
      case 'Target.createTarget': {
        if (params.url && params.url !== 'about:blank') throw new BridgeError('New pages open on about:blank.')
        const created = await createTarget()
        const target = targets.get(created?.targetId)
        if (!target) throw new BridgeError('The new page was not registered.')
        announce(target)
        return { targetId: target.targetId }
      }
      case 'Target.closeTarget':
        if (!targets.has(params.targetId)) throw new BridgeError(`No page with id ${params.targetId}.`)
        return { success: await closeTarget(params.targetId) === true }
      // Downloads never start: the host cancels them in the page's session.
      case 'Browser.setDownloadBehavior':
        return {}
      case 'Browser.resetPermissions':
        return {}
      case 'Browser.grantPermissions':
        throw new BridgeError('The preview denies every permission request.')
      default:
        throw new BridgeError(`${method} is not available in the ADDOM browser panel.`)
    }
  }

  // For a page off screen (parked, or in a minimized window), Chromium draws a capture beyond the
  // viewport as one texture, and a clip taller than the GPU's texture size fails with "Unable to
  // capture screenshot" (16,350 device pixels high worked, 16,395 failed). A failed clip is taken
  // in strips under the limit and joined, so the image is the same one, at full resolution.
  async function captureScreenshot(target, params) {
    try {
      return await target.debugger.sendCommand('Page.captureScreenshot', params)
    } catch (error) {
      const clip = params?.clip
      if (!clip || typeof stitchImages !== 'function' || !/Unable to capture screenshot/i.test(String(error?.message))) throw error
      // The page's own ratio is exact; one from the layout metrics divides a rounded width.
      const reply = await target.debugger.sendCommand('Runtime.evaluate', { expression: 'devicePixelRatio', returnByValue: true }).catch(() => null)
      const metrics = reply ? null : await target.debugger.sendCommand('Page.getLayoutMetrics').catch(() => null)
      const ratio = Number(reply?.result?.value) || Number(metrics?.visualViewport?.clientWidth) / Number(metrics?.cssVisualViewport?.clientWidth) || 1
      const strip = captureStripHeight(ratio * (Number(clip.scale) || 1))
      if (!strip || strip >= clip.height) throw error
      const { quality, ...pngParams } = params
      const parts = []
      for (let top = 0; top < clip.height; top += strip) {
        const part = { ...clip, y: clip.y + top, height: Math.min(strip, clip.height - top) }
        const { data } = await target.debugger.sendCommand('Page.captureScreenshot', { ...pngParams, format: 'png', clip: part })
        parts.push(Buffer.from(data, 'base64'))
      }
      const joined = await stitchImages(parts, { format: params.format, quality })
      return { data: Buffer.from(joined).toString('base64') }
    }
  }

  async function pageCommand(target, method, params, alias) {
    const windowBounds = { left: 0, top: 0, width: bounds.width, height: bounds.height, windowState: 'normal' }
    switch (method) {
      // The pane sets the window size; Playwright's own resize requests are answered, not applied.
      case 'Browser.getWindowForTarget':
        return { windowId: 1, bounds: windowBounds }
      case 'Browser.getWindowBounds':
        return { bounds: windowBounds }
      case 'Browser.setWindowBounds':
        return {}
      case 'Emulation.setDeviceMetricsOverride':
        target.metrics = { ...params, ...sizeOf(params) }
        return await applyMetrics(target)
      case 'Emulation.clearDeviceMetricsOverride':
        target.metrics = null
        target.applied = null
        return await target.debugger.sendCommand(method, params)
      case 'Page.captureScreenshot':
        return await target.whileCapturing(() => captureScreenshot(target, params))
      default:
    }
    // Extra sessions share the page's debugger: disabling a domain would disable it for all.
    if (alias && method.endsWith('.disable')) return {}
    // So would the pane's own stream end the recording; its pictures reach every session anyway.
    if (alias && target.recording && SCREENCAST_METHODS.has(method)) return {}
    if (method.startsWith('Input.') && (POINT_METHODS.has(method) || params.touchPoints)) {
      return await target.debugger.sendCommand(method, scaledPoint(params, scaleOf(target)))
    }
    return await target.debugger.sendCommand(method, params)
  }

  async function route(message) {
    const params = message.params && typeof message.params === 'object' ? message.params : {}
    const sessionId = String(message.sessionId || '')
    if (!sessionId || sessionId === BROWSER_SESSION) return await rootCommand(message.method, params, { parentSession: sessionId })
    const child = children.get(sessionId)
    const target = child?.target || sessions.get(sessionId) || aliases.get(sessionId)?.target
    if (!target) throw new BridgeError(`No session with id ${sessionId}.`)
    // Storage's omitted context is Electron's default session, not this page's partition.
    // Neither it nor browser-wide process information belongs to the preview surface.
    if (message.method.startsWith('Storage.') || message.method.startsWith('SystemInfo.')) {
      throw new BridgeError(`${message.method} is not available in the ADDOM browser panel.`)
    }
    // Target and Browser commands can reach the entire Electron process, even when sent on a
    // page/iframe session. Keep them on the owned surface; only related-child auto-attach goes
    // to Chromium. Ordinary page and worker protocol commands retain their native routing.
    if (message.method.startsWith('Target.') && message.method !== 'Target.setAutoAttach') {
      return await rootCommand(message.method, params, { parentSession: sessionId, currentTarget: target, child })
    }
    if (message.method.startsWith('Browser.')) {
      if (['Browser.getWindowForTarget', 'Browser.getWindowBounds', 'Browser.setWindowBounds'].includes(message.method)) {
        return await pageCommand(target, message.method, params, aliases.has(sessionId))
      }
      return await rootCommand(message.method, params, { parentSession: sessionId, currentTarget: target, child })
    }
    if (child) return await target.debugger.sendCommand(message.method, params, sessionId)
    return await pageCommand(target, message.method, params, aliases.has(sessionId))
  }

  /** Binds one client connection: `{ send(text), close(code, reason) }`. A second client is refused. */
  function connect(connection) {
    if (client) {
      connection.close(1008, 'The preview browser already has a client.')
      return null
    }
    client = connection
    const receive = async (raw) => {
      let message
      try {
        message = JSON.parse(String(raw))
      } catch {
        return
      }
      if (!message || !Number.isInteger(message.id) || typeof message.method !== 'string') return
      const reply = { id: message.id, ...(message.sessionId ? { sessionId: message.sessionId } : {}) }
      try {
        reply.result = (await route(message)) || {}
      } catch (error) {
        reply.error = { code: -32000, message: String(error?.message || error || 'Command failed.') }
      }
      try {
        connection.send(JSON.stringify(reply))
      } catch {
        // The client left before the reply.
      }
    }
    const disconnect = () => {
      if (client !== connection) return
      client = null
      autoAttach = false
      aliases.clear()
      for (const target of targets.values()) target.announced = false
    }
    return { receive, disconnect }
  }

  return { addTarget, removeTarget, resize, setFit, setRecording, connect, scaleOf: (targetId) => (targets.has(targetId) ? scaleOf(targets.get(targetId)) : 1) }
}

/** Serves the bridge on loopback behind an unguessable path; resolves to the endpoint and a closer. */
/** `onLost` runs when the client's connection ends, whoever ended it. */
export async function listenNativeCdpBridge(bridge, { onLost = () => {} } = {}) {
  const { wsServer: WebSocketServer } = createRequire(import.meta.url)('playwright-core/lib/utilsBundle')
  const token = crypto.randomBytes(24).toString('hex')
  const server = new WebSocketServer({
    host: '127.0.0.1',
    port: 0,
    path: `/devtools/browser/${token}`,
    maxPayload: MAX_MESSAGE_BYTES,
    // Web pages always send an Origin; Playwright does not.
    verifyClient: ({ req }) => !req.headers.origin,
  })
  await new Promise((resolve, reject) => {
    server.once('listening', resolve)
    server.once('error', reject)
  })
  server.on('connection', (socket) => {
    const binding = bridge.connect({ send: (text) => socket.send(text), close: (code, reason) => socket.close(code, reason) })
    if (!binding) return
    socket.on('message', (raw) => { void binding.receive(raw) })
    socket.on('close', () => {
      binding.disconnect()
      onLost()
    })
    socket.on('error', () => socket.terminate())
  })
  const { port } = server.address()
  return {
    endpoint: `ws://127.0.0.1:${port}/devtools/browser/${token}`,
    close: () => new Promise((resolve) => {
      for (const socket of server.clients) socket.terminate()
      server.close(() => resolve())
    }),
  }
}
