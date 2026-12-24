import fs from 'node:fs/promises'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { browserRecordingDir } from './browser-capture-dir.mjs'
import { settleCaptureFrame } from './browser-screenshot-image.mjs'

// How long filming waits for the pictures on the visible page, and for any other step of the page's.
const PICTURES_BUDGET_MS = 2000
const PAGE_STEP_BUDGET_MS = 3000

const WINDOWS_DEVICE_NAME = /^(?:con|prn|aux|nul|com\d|lpt\d)$/i

/** The video's file name from the agent's words, or '' when nothing usable is left. */
export function recordingFileStem(name = '') {
  const stem = String(name || '').normalize('NFC').trim().replace(/\.webm$/i, '')
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, '-').slice(0, 60).replace(/^-+|-+$/g, '')
  return WINDOWS_DEVICE_NAME.test(stem) ? '' : stem
}

// Takes a free name at once, so two threads that choose the same one get two files.
async function reserveRecordingFile(name) {
  const folder = browserRecordingDir()
  await fs.mkdir(folder, { recursive: true })
  const stem = recordingFileStem(name) || `recording-${Date.now()}-${randomUUID().slice(0, 8)}`
  for (let n = 1; ; n += 1) {
    const filePath = path.join(folder, `${stem}${n > 1 ? `-${n}` : ''}.webm`)
    try {
      await fs.writeFile(filePath, '', { flag: 'wx' })
      return filePath
    } catch (error) {
      if (error?.code !== 'EEXIST') throw error
    }
  }
}

/**
 * The host drawing the session's page in the panel, or null when the panel shows pictures of it:
 * a headless page, or a native one that is off screen at the video's size while it is recorded.
 */
export function panelNativeHost(session) {
  if (session?.recording && session.recording.page === session.page) return null
  return session?.native || null
}

// Runs in the page: waits until the pictures in view have loaded, or the budget is spent.
async function waitForVisiblePictures(budgetMs) {
  const started = performance.now()
  const loading = () => [...document.images].some((image) => {
    if (image.complete) return false
    const box = image.getBoundingClientRect()
    return box.width > 0 && box.height > 0 && box.bottom > 0 && box.right > 0 && box.top < innerHeight && box.left < innerWidth
  })
  while (loading() && performance.now() - started < budgetMs) await new Promise((resolve) => setTimeout(resolve, 50))
}

// A busy or failing page must not keep the recording from starting.
async function withinBudget(run) {
  let timer
  await Promise.race([
    Promise.resolve().then(run).catch(() => {}),
    new Promise((resolve) => { timer = setTimeout(resolve, PAGE_STEP_BUDGET_MS) }),
  ])
  clearTimeout(timer)
}

// The video opens on a finished picture: the page laid out at its size, its pictures loaded and a frame drawn.
async function settlePage(page) {
  await withinBudget(() => settleCaptureFrame(page, (fn) => page.evaluate(fn)))
  await withinBudget(() => page.evaluate(waitForVisiblePictures, PICTURES_BUDGET_MS))
  await withinBudget(() => page.screenshot({ type: 'jpeg', quality: 30 }))
}

async function nativeTargetId(session, page) {
  const cdp = await session.context.newCDPSession(page)
  try {
    return String((await cdp.send('Target.getTargetInfo')).targetInfo.targetId)
  } finally {
    await cdp.detach().catch(() => {})
  }
}

/**
 * Films the tab in use, the same page the user sees, into one file. Playwright pads a page smaller
 * than the video with grey and crops a larger one, so the page keeps the video's size until the
 * recording stops (setBrowserToolViewport); a native page leaves the panel meanwhile.
 * `viewport` is the size for a page that only followed the panel's.
 */
export async function startSessionRecording(session, { name = '', viewport, prepare = async () => {}, onStarted = () => {} } = {}) {
  const page = session.page
  const recording = { page, path: '', targetId: '', restore: null, lastFrame: null }
  let filePath = ''
  session.isRecording = true
  try {
    await prepare()
    const { width, height } = session.viewportFit ? viewport : session.viewport
    if (session.native) recording.targetId = await nativeTargetId(session, page)
    if (session.viewportFit) recording.restore = session.viewport
    session.recording = recording
    if (session.native) await session.native.startRecording(recording.targetId, { width, height })
    if (session.viewportFit) {
      await page.setViewportSize({ width, height })
      session.viewport = { width, height }
      session.viewportFit = false
    }
    onStarted(session)
    await settlePage(page)
    filePath = await reserveRecordingFile(name)
    // The tab or the browser can close while the page settles.
    if (session.recording !== recording) throw new Error('The tab closed before its recording started.')
    recording.path = filePath
    await page.screencast.start({
      path: filePath,
      size: { width, height },
      // A panel opened later starts with the newest picture; a still page sends no other.
      onFrame: (frame) => { recording.lastFrame = frame },
    })
  } catch (error) {
    recording.path = ''
    await stopSessionRecording(session).catch(() => {})
    if (filePath) await fs.rm(filePath, { force: true }).catch(() => {})
    throw error
  }
}

/** Ends the recording and returns its file, or '' when there is none (its tab closed itself). */
export async function stopSessionRecording(session) {
  const recording = session?.recording
  if (!session) return ''
  session.recording = null
  try {
    if (!recording?.path || recording.page.isClosed()) return ''
    await recording.page.screencast.stop()
    return recording.path
  } finally {
    if (recording?.targetId) await session.native?.stopRecording(recording.targetId).catch(() => {})
    if (recording?.restore) {
      session.viewport = recording.restore
      session.viewportFit = true
      if (!recording.page.isClosed()) await recording.page.setViewportSize(recording.restore).catch(() => {})
    }
    session.isRecording = false
  }
}
