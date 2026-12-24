import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import sharp from 'sharp'
import { createBrowserActionHandlers } from '../../src/main/tools/browser-tool-actions.mjs'
import { SCREENSHOT_MODEL_MAX_EDGE, captureFrameClip, clipScreenshotRegion, loadLazyPageContent, resolveScreenshotTarget, settleCaptureFrame } from '../../src/main/tools/browser-screenshot-image.mjs'

const png = (width, height) => sharp({ create: { width, height, channels: 3, background: '#3366cc' } }).png().toBuffer()

function fixture(t, { pixelRatio = 1, image, viewport = { width: 1000, height: 800 }, overlaps = 0, lazyPending = 0, content = viewport, viewportFit = false } = {}) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-shot-modes-'))
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }))
  const calls = [], factBounds = []
  const facts = () => ({ text: 'Page', overlays: [], viewport, page: { url: 'https://example.com/', title: 'Example' } })
  const element = {
    scrollIntoViewIfNeeded: async () => { calls.push('scroll') },
    screenshot: async (options) => { calls.push(['element', options]); return image },
    dispose: async () => { calls.push('dispose') },
    evaluate: async (fn) => {
      if (fn.name === 'readCaptureBounds') return { left: 10, top: 20, right: 310, bottom: 140 }
      calls.push(fn.name); return overlaps
    },
  }
  const page = {
    url: () => 'https://example.com/',
    isClosed: () => false,
    viewportSize: () => viewport,
    evaluate: async (fn, arg) => {
      if (fn.name === 'readCaptureViewportFacts') { factBounds.push(arg); return facts() }
      if (fn.name === 'readSettledCaptureFrame') return { ...viewport, contentWidth: content.width, contentHeight: content.height }
      if (fn.name === 'restoreCaptureOverlaps' || fn.name === 'loadLazyPageContent') calls.push(fn.name)
      return fn.name === 'loadLazyPageContent' ? { pending: lazyPending } : pixelRatio
    },
    waitForSelector: async (selector) => { calls.push(['find', selector]); return selector === '#missing' ? null : element },
    screenshot: async (options) => { calls.push(['page', options]); return image },
  }
  const handlers = createBrowserActionHandlers({ clipText: String,
    constants: { ELEMENT_TIMEOUT_MS: 50, VIEWPORT_WIDTH: 1000, VIEWPORT_HEIGHT: 800, SCREENSHOT_JPEG_QUALITY: 80 },
    ensureSessionPage: async () => ({ page, viewportFit }), refreshSessionTarget: async () => {},
    getScreenshotDir: () => folder, ensureDirectory: async () => folder })
  return { shot: (input) => handlers.screenshot('', input, {}), calls, factBounds }
}

test('the user gets a sharp PNG at screen pixels and the model a JPEG at CSS pixels', async t => {
  const image = await png(1500, 1200)
  const f = fixture(t, { pixelRatio: 1.5, image })
  const shot = await f.shot({})
  assert.equal(f.calls[0][1].type, 'png')
  assert.equal(f.calls[0][1].fullPage, false)
  assert.deepEqual(f.calls[0][1].clip, { x: 0, y: 0, width: 1000, height: 800 })
  assert.match(shot.filepath, /\.png$/)
  assert.deepEqual(fs.readFileSync(shot.filepath), image)
  assert.equal(shot.toolResultMedia.mediaType, 'image/jpeg')
  const model = await sharp(Buffer.from(shot.toolResultMedia.data, 'base64')).metadata()
  assert.deepEqual([model.format, model.width, model.height], ['jpeg', 1000, 800])
  assert.match(shot.result, /^Screenshot captured \(visible page 1000x800; your copy 1000x800 JPEG 80%; file 1500x1200 PNG/)
  assert.doesNotMatch(shot.result, /scaled down/)
})

test('a selector captures that element after scrolling it into view', async t => {
  const f = fixture(t, { image: await png(300, 120) })
  const shot = await f.shot({ selector: '#hero' })
  assert.deepEqual(f.calls.map(call => Array.isArray(call) ? call[0] : call), ['find', 'scroll', 'preparePageForCapture', 'hideCaptureOverlaps', 'element', 'dispose'])
  assert.equal(f.calls[4][1].type, 'png')
  assert.doesNotMatch(shot.result, /hidden for the capture/)
  assert.match(shot.result, /element "#hero"/)
  assert.deepEqual(f.factBounds, [{ left: 10, top: 20, right: 310, bottom: 140 }, { left: 10, top: 20, right: 310, bottom: 140 }],
    'the text read around the capture is bounded by the element')
  await assert.rejects(f.shot({ selector: '#missing' }), /No element matched selector "#missing"/)
})

test('fixed headers over an element are hidden for the capture, put back, and reported', async t => {
  const f = fixture(t, { image: await png(300, 120), overlaps: 2 })
  const shot = await f.shot({ selector: '#hero' })
  assert.deepEqual(f.calls.map(call => Array.isArray(call) ? call[0] : call), ['find', 'scroll', 'preparePageForCapture', 'hideCaptureOverlaps', 'element', 'restoreCaptureOverlaps', 'dispose'])
  assert.match(shot.result, /element "#hero", 2 fixed or sticky element\(s\) over it hidden for the capture/)
})

test('a region is clipped to the visible page and refused when none of it is visible', async t => {
  const f = fixture(t, { image: await png(200, 100) })
  const shot = await f.shot({ region: { x: 900, y: 10, width: 400, height: 100 } })
  assert.deepEqual(f.calls[0][1].clip, { x: 900, y: 10, width: 100, height: 100 })
  assert.match(shot.result, /region x=900 y=10 100x100 of the visible page/)
  assert.deepEqual(f.factBounds.slice(1), [{ left: 900, top: 10, right: 1000, bottom: 110 }, { left: 900, top: 10, right: 1000, bottom: 110 }],
    'a region reads its text inside the clipped region')
  await assert.rejects(f.shot({ region: { x: 1200, y: 0, width: 50, height: 50 } }), /outside the visible page/)
  await assert.rejects(f.shot({ region: { x: 0, y: 0, width: 0, height: 50 } }), /at least 1/)
})

test('full_page captures beyond the viewport and a long page reaches the model scaled down', async t => {
  const f = fixture(t, { image: await png(400, SCREENSHOT_MODEL_MAX_EDGE * 2), content: { width: 1000, height: 30000 } })
  const shot = await f.shot({ full_page: true })
  assert.deepEqual(f.calls.map(call => Array.isArray(call) ? call[0] : call), ['loadLazyPageContent', 'page'])
  assert.equal(f.calls[1][1].fullPage, true)
  assert.equal(f.calls[1][1].clip, undefined)
  const model = await sharp(Buffer.from(shot.toolResultMedia.data, 'base64')).metadata()
  assert.deepEqual([model.width, model.height], [200, SCREENSHOT_MODEL_MAX_EDGE])
  assert.match(shot.result, /full page; [\s\S]*scaled down; for detail, capture a selector or region/)
})

test('a full page that fits the visible page is captured as that page, never beyond it', async t => {
  const f = fixture(t, { image: await png(1000, 800), content: { width: 1000, height: 640 } })
  const shot = await f.shot({ full_page: true })
  assert.equal(f.calls[1][1].fullPage, false)
  assert.deepEqual(f.calls[1][1].clip, { x: 0, y: 0, width: 1000, height: 800 })
  assert.match(shot.result, /full page; /)
})

test('a capture waits until the page is laid out at its emulated size, within a budget', async () => {
  // A fixed size drawn scaled into a smaller view: the first frames still have the view's size.
  const frames = [{ width: 606, height: 823 }, { width: 606, height: 823 }, { width: 1920, height: 1080 }]
  const reads = []
  const page = { viewportSize: () => ({ width: 1920, height: 1080 }) }
  const read = async (fn) => { reads.push(fn.name); return { ...frames[Math.min(reads.length - 1, frames.length - 1)], contentWidth: 1920, contentHeight: 1080 } }
  const frame = await settleCaptureFrame(page, read)
  assert.deepEqual([frame.width, frame.height, reads.length], [1920, 1080, 3])
  assert.deepEqual(new Set(reads), new Set(['readSettledCaptureFrame']))
  // A size that never arrives ends the wait; the clip is then what is laid out, never the
  // larger emulated size, so the image can't repeat the view.
  const stuck = await settleCaptureFrame(page, async () => ({ width: 606, height: 823, contentWidth: 606, contentHeight: 823 }), 40)
  assert.deepEqual(captureFrameClip('full_page', stuck), { x: 0, y: 0, width: 606, height: 823 })
  assert.deepEqual(captureFrameClip('viewport', stuck), { x: 0, y: 0, width: 606, height: 823 })
  assert.equal(captureFrameClip('full_page', { ...stuck, contentHeight: 2000 }), null)
  assert.equal(captureFrameClip('element', stuck), null)
  assert.equal(await settleCaptureFrame(page, async () => { throw new Error('closed') }), null)
})

test('a full page reports images that were still loading when it was captured', async t => {
  const f = fixture(t, { image: await png(400, 900), lazyPending: 3 })
  assert.match((await f.shot({ full_page: true })).result, /full page, 3 image\(s\) still loading/)
})

test('lazy loading waits for its budget whether run on the page or on an approved document', async t => {
  const saved = { document: globalThis.document, innerHeight: globalThis.innerHeight, scrollTo: globalThis.scrollTo }
  t.after(() => Object.assign(globalThis, saved))
  for (const call of [(fn) => fn(1000), (fn) => fn({ tagName: 'HTML' }, 1000)]) {
    const image = { loading: 'lazy', complete: false }
    globalThis.document = { images: [image], documentElement: { scrollHeight: 0 } }
    globalThis.innerHeight = 800
    globalThis.scrollTo = () => {}
    setTimeout(() => { image.complete = true }, 150)
    const result = await call(loadLazyPageContent)
    assert.equal(image.loading, 'eager')
    assert.deepEqual(result, { pending: 0 })
  }
})

test('only one capture option at a time; null options from strict tool schemas count as absent', () => {
  assert.throws(() => resolveScreenshotTarget({ selector: '#a', full_page: true }), /one of selector, region, full_page, print, not selector and full_page/)
  assert.deepEqual(resolveScreenshotTarget({ selector: null, region: null, full_page: null }), { kind: 'viewport' })
  assert.throws(() => resolveScreenshotTarget({ region: { x: 'left' } }), /needs numbers/)
  assert.equal(clipScreenshotRegion({ x: -10, y: -10, width: 5, height: 5 }, { width: 100, height: 100 }), null)
})

test('an image that cannot be read still reaches the model, as the PNG it is', async t => {
  const f = fixture(t, { image: Buffer.from('not an image') })
  const shot = await f.shot({})
  assert.equal(shot.toolResultMedia.mediaType, 'image/png')
  assert.equal(Buffer.from(shot.toolResultMedia.data, 'base64').toString(), 'not an image')
})

test('a page that follows a narrow panel says so, and a size someone chose does not', async (t) => {
  const image = await png(430, 3000)
  const narrow = fixture(t, { image, viewport: { width: 430, height: 700 }, viewportFit: true })
  const full = await narrow.shot({ action: 'screenshot', full_page: true })
  assert.match(full.result, /430px wide because it follows the browser panel, narrower than a desktop, so a full page is a long strip/)
  assert.match(full.result, /set_viewport with preset "desktop"/)
  assert.doesNotMatch((await narrow.shot({ action: 'screenshot' })).result, /long strip/)
  const chosen = fixture(t, { image, viewport: { width: 430, height: 700 } })
  assert.doesNotMatch((await chosen.shot({ action: 'screenshot', full_page: true })).result, /follows the browser panel/)
  const wide = fixture(t, { image: await png(1440, 900), viewport: { width: 1440, height: 900 }, viewportFit: true })
  assert.doesNotMatch((await wide.shot({ action: 'screenshot' })).result, /follows the browser panel/)
})
