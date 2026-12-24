import { nativePreviewStillPlacement } from './browser-preview-native-surface.mjs'

// After a move, the box is followed every frame for a while, so it keeps up with animations.
export const FOLLOW_FRAMES = 12
// A covered page's still is refreshed this often.
const STILL_REFRESH_MS = 1000
// A menu's still is taken while the page is still on screen; the page leaves once the still is
// drawn, or after this long if no still comes.
const CAPTURE_WAIT_MS = 300

function sameSurface(a, b) {
  return Boolean(a && b) && a.mode === b.mode && a.light === b.light && a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height
}

function sameGeometry(a, b) {
  return a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height
}

function surfaceGeometry(surface) {
  return { mode: surface.mode, x: surface.x, y: surface.y, width: surface.width, height: surface.height }
}

/**
 * Follows the pane's page box and tells the main process where the native page goes. `measure`
 * returns the box as { mode: 'live' | 'covered' | 'hidden', light, x, y, width, height }. A hidden
 * window gets no animation frames, so there a check runs at once and the box is not followed
 * frame by frame: a moved box is recorded before anything else is scheduled.
 */
export function createNativePreviewSurfaceTracker({
  threadId,
  api,
  measure,
  boxRect = () => null,
  isHidden = () => false,
  onCovered = () => {},
  onPlacement = () => {},
  now = () => Date.now(),
  requestFrame,
  cancelFrame,
  setTimer,
  clearTimer,
}) {
  let disposed = false
  let last = null
  let generation = 0
  let frame = 0
  let follow = 0
  let refreshedAt = 0
  // The generation whose still is being taken while the page stays on screen.
  let capturing = 0
  let captureTimer = 0

  function check() {
    frame = 0
    if (disposed) return
    const next = measure()
    const time = now()
    const refresh = next.mode === 'covered' && time - refreshedAt >= STILL_REFRESH_MS
    if (sameSurface(last, next) && !refresh) {
      if (follow > 0 && !isHidden()) {
        follow -= 1
        schedule()
      }
      return
    }
    if (next.mode === 'covered' && last?.mode !== 'covered') generation += 1
    if (next.mode === 'covered') refreshedAt = time
    const previous = last
    last = next
    if (previous && !sameGeometry(previous, next) && !isHidden()) {
      follow = FOLLOW_FRAMES
      schedule()
    }
    if (next.mode === 'covered') onPlacement(nativePreviewStillPlacement(next, boxRect()))
    onCovered(next.mode === 'covered' ? generation : -1)
    const entering = next.mode === 'covered' && previous?.mode === 'live'
    if (entering && next.light) {
      capturing = generation
      clearTimer(captureTimer)
      captureTimer = setTimer(() => park(capturing), CAPTURE_WAIT_MS)
      api.setSurface(threadId, { ...surfaceGeometry(next), mode: 'capturing', generation })
      return
    }
    // Anything else, a dialog included, takes the page away at once.
    capturing = 0
    clearTimer(captureTimer)
    api.setSurface(threadId, { ...surfaceGeometry(next), generation })
  }

  // The still is drawn under the page; now the page can leave.
  function park(target) {
    if (disposed || !target || capturing !== target || last?.mode !== 'covered') return
    capturing = 0
    clearTimer(captureTimer)
    api.setSurface(threadId, { ...surfaceGeometry(last), generation: target })
  }

  function schedule() {
    if (disposed) return
    if (isHidden()) {
      check()
      return
    }
    if (!frame) frame = requestFrame(check)
  }

  return {
    check,
    schedule,
    // The main process may have dropped or cut a box while the window was away, so the
    // current one is always sent again when the window comes back.
    resend() {
      if (!isHidden()) last = null
      schedule()
    },
    // A still for this generation is on screen: a page waiting on it can leave.
    stillDrawn(target) {
      if (capturing === target) requestFrame(() => requestFrame(() => park(target)))
    },
    dispose() {
      disposed = true
      if (frame) cancelFrame(frame)
      clearTimer(captureTimer)
      api.setSurface(threadId, { mode: 'hidden', x: 0, y: 0, width: 0, height: 0, generation })
    },
  }
}
