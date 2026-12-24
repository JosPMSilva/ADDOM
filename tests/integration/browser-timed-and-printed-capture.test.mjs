import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { resolveScreenshotTarget } from '../../src/main/tools/browser-screenshot-image.mjs'
import { capturePrintedPage } from '../../src/main/tools/browser-tool-print.mjs'
import { trackPageTargets } from '../../src/main/tools/browser-tool-requests.mjs'
import { TIMED_CAPTURE_ACTIONS, timedCaptureDelay, withTimedCapture } from '../../src/main/tools/browser-tool-timed-capture.mjs'

function timed({ handler, screenshot, page = { isClosed: () => false } } = {}) {
  let clock = 0
  const slept = []
  const run = withTimedCapture(handler || (async (_root, _input, options) => { clock = 100; options.onInputSent(); clock = 140; return 'Clicked Go' }), {
    screenshot: screenshot || (async (_root, _input, options) => { clock += 10; options.onCapture(); return { __browserScreenshot: true, result: 'Screenshot captured', options } }),
    getExistingSession: async () => ({ page }),
    sleep: async (ms) => { slept.push(ms); clock += ms },
    now: () => clock,
  })
  return { run, slept }
}

test('an action without capture_after_ms runs as before', async () => {
  const { run, slept } = timed({ handler: async () => 'Clicked Go' })
  assert.equal(await run('', {}, {}), 'Clicked Go')
  assert.equal(await run('', { capture_after_ms: null }, {}), 'Clicked Go')
  assert.deepEqual(slept, [])
})

test('the picture is timed from the input, not from the end of the action, and says when it was taken', async () => {
  const { run, slept } = timed()
  const shot = await run('', { capture_after_ms: 300 }, {})
  assert.deepEqual(slept, [260], 'the 40 ms the action spent after its input count')
  assert.match(shot.result, /^Clicked Go\nPicture taken 310 ms after the input\.\nScreenshot captured$/)
  assert.equal(shot.__browserScreenshot, true)
})

test('the picture keeps to the site the action was approved for', async () => {
  const { run } = timed()
  const { options } = await run('', { capture_after_ms: 0 }, { browserActionApproval: { action: 'click', targetOrigin: 'http://localhost:1', documentIdentity: { pageId: 1 } } })
  assert.deepEqual(options.browserActionApproval, { action: 'screenshot', targetOrigin: 'http://localhost:1' })
})

test('a picture that cannot be taken does not make the action look failed', async () => {
  const refused = timed({ screenshot: async () => { throw new Error('Browser origin changed after approval.') } })
  assert.match(await refused.run('', { capture_after_ms: 5 }, {}), /^Clicked Go\nNo picture was taken: Browser origin changed after approval\. The action itself ran/)
  const closed = timed({ page: { isClosed: () => true } })
  assert.match(await closed.run('', { capture_after_ms: 5 }, {}), /No picture was taken: its tab closed\./)
  const failed = timed({ handler: async () => { throw new Error('No element matched') } })
  await assert.rejects(failed.run('', { capture_after_ms: 5 }, {}), /No element matched/)
})

test('every action that can start an animation can bring its picture', () => {
  assert.deepEqual([...TIMED_CAPTURE_ACTIONS].sort(), ['click', 'double_click', 'drag', 'fill_form', 'hover', 'press', 'right_click', 'scroll', 'select_option', 'type'])
})

test('a delay is kept between zero and ten seconds', () => {
  assert.deepEqual([-5, 250.4, 60_000, 'x', undefined].map((value) => timedCaptureDelay({ capture_after_ms: value })), [0, 250, 10_000, null, null])
})

test('print is one of the capture options and names its paper and sheet', () => {
  assert.deepEqual(resolveScreenshotTarget({ print: 'a4' }), { kind: 'print', paper: 'A4', page: 1 })
  assert.deepEqual(resolveScreenshotTarget({ print: 'Letter', print_page: 3 }), { kind: 'print', paper: 'Letter', page: 3 })
  assert.throws(() => resolveScreenshotTarget({ print: 'A3' }), /A4 or Letter/)
  assert.equal(resolveScreenshotTarget({ print: 'A4', full_page: true }).kind, 'print', 'a page always prints whole')
  assert.throws(() => resolveScreenshotTarget({ print: 'A4', selector: '#a' }), /selector and print/)
})

test('a printed page comes back as a picture of the sheet, a PDF and the number of sheets', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-print-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const page = { url: () => 'http://localhost:1/', title: async () => 'Chart', on: () => {} }
  trackPageTargets({ pages: () => [page], on: () => {}, newCDPSession: async () => ({ send: async () => ({ targetInfo: { targetId: 'T1' } }), detach: async () => {} }) })
  await new Promise((resolve) => setImmediate(resolve))
  const printed = []
  const session = { page, native: { printPage: async (id, options) => { printed.push([id, options]); return Buffer.from('%PDF') } } }
  const renderPage = async (_record, number) => ({ image: number <= 2 ? Buffer.from('jpg').toString('base64') : null, pages: 2 })
  const shot = await capturePrintedPage({ session, target: { paper: 'A4', page: 2 }, dir, renderPage })
  assert.deepEqual(printed, [['T1', { paper: 'A4' }]])
  assert.match(shot.result, /sheet 2 of 2, A4/)
  assert.equal(shot.toolResultMedia.mediaType, 'image/jpeg')
  assert.equal(fs.readFileSync(shot.filepath.replace(/jpg$/, 'pdf'), 'utf8'), '%PDF')
  await assert.rejects(capturePrintedPage({ session, target: { paper: 'A4', page: 3 }, dir, renderPage }), /print_page 3 does not exist: the page prints on 2 sheet/)
  await assert.rejects(capturePrintedPage({ session: { page }, target: { paper: 'A4', page: 1 }, dir, renderPage }), /only be shown in the browser panel/)
})
