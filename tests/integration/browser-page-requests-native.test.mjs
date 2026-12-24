import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createRequire } from 'node:module'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

// One hidden Electron run of the real browser; the fixture prints what happened and this checks it.
test('real pages wait for answers, hold downloads and follow the mouse', { timeout: 120_000 }, async (t) => {
  if (process.platform === 'linux' && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY) return t.skip('Native views need a display server')
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-page-requests-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }))
  const env = { ...process.env }
  delete env.ELECTRON_RUN_AS_NODE
  const electron = createRequire(import.meta.url)('electron')
  const child = spawn(electron, [path.resolve('tests/fixtures/browser-page-requests/main.mjs'), `--profile=${root}`, '--disable-gpu'],
    { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
  t.after(() => { if (child.exitCode === null) child.kill() })
  let out = ''
  let err = ''
  child.stdout.on('data', (bytes) => { out += bytes })
  child.stderr.on('data', (bytes) => { err += bytes })
  await once(child, 'close')
  const line = out.split(/\r?\n/).find((row) => row.startsWith('RESULT '))
  assert.ok(line, out + err)
  const result = JSON.parse(line.slice('RESULT '.length))
  assert.equal(result.error, undefined)

  // A question holds its page, and the agent is told instead of left waiting.
  assert.match(result.confirm.text, /shows a question and waits: "Delete this item\?"/)
  assert.ok(result.confirm.ms < 3000, `the click returned after ${result.confirm.ms} ms`)
  assert.equal(result.confirmState.type, 'confirm')
  assert.match(result.blocked.error, /answer_dialog.*This action did not run/s)
  assert.match(result.blockedApproval, /This action did not run/)
  assert.equal(result.answerApproval.policyDecision, 'prompt')
  assert.equal(result.answerApproval.pageRequest.message, 'Delete this item?')
  assert.match(result.answered.text, /^Answered OK to "Delete this item\?"/)
  assert.equal(result.confirmTitle, 'deleted:true')
  assert.equal(result.cancelTitle, 'deleted:false')
  assert.equal(result.promptTitle, 'named:José')
  assert.match(result.nothingWaits.error, /No page question is waiting/)
  assert.equal(result.userTitle, 'deleted:true', 'the user answers in the panel')
  assert.match(result.userNotice.text, /The user answered the page's question "Delete this item\?" with OK/)
  assert.equal(result.frameTitle, 'frame:false', 'a frame of another site cannot ask')
  assert.match(result.asksFirst.text, /Before anything\?/)
  assert.equal(result.firstTitle, 'first:true')

  // A page's own print opens no dialog while the agent acts; the printed page is shown to it instead.
  assert.match(result.printAsked.text, /The page asked to print\. No print dialog was opened/)
  assert.equal(result.printTitle, 'printed', 'the page goes on')
  assert.match(result.sheet.text, /sheet 2 of 2, A4/)
  assert.ok(Math.abs(result.sheet.ratio - 297 / 210) < 0.01, `the sheet is A4, not ${result.sheet.ratio}`)
  assert.deepEqual(result.sheet.corner, [true, true, true], 'the print styles apply')
  assert.match(result.sheetPast.error, /print_page 3 does not exist: the page prints on 2 sheet/)

  // The picture that comes with a click shows its animation partway: a bar growing to 40% of the page in a second.
  assert.match(result.timed.text, /^Clicked[\s\S]*Picture taken \d+ ms after the input/)
  assert.ok(result.timed.share > 0.05 && result.timed.share < 0.38, `the bar covers ${result.timed.share}`)

  // Nothing reaches the user's folder before someone accepts, and nothing there is replaced.
  assert.match(result.download.text, /started a download: "export\.json"/)
  assert.deepEqual(result.heldFiles, [])
  assert.equal(result.downloadApproval.approvalClass, 'browser_download')
  assert.equal(result.downloadApproval.policyDecision, 'prompt')
  assert.match(result.saved.text, /^Saved "export\.json" \(2 bytes\) to /)
  assert.deepEqual(result.savedFiles, ['export.json'])
  assert.deepEqual(result.secondFiles, ['export (1).json', 'export.json'])
  assert.deepEqual(result.droppedFiles, ['export (1).json', 'export.json'])
  assert.equal(result.savedContent, '{}')
  assert.match(result.fileAddress.text, /The address is a file.*table\.csv/s)
  assert.deepEqual(result.userFiles, ['export (1).json', 'export.json', 'table.csv'])
  assert.deepEqual(result.seenFiles, result.userFiles, 'no partial file appears in the folder, even for an instant')
  assert.deepEqual(result.held, [], 'the private folder is empty once every download is answered')

  assert.equal(result.doubleTitle, 'double')
  assert.equal(result.rightTitle, 'menu:2')
  assert.equal(result.dragTitle, 'slider:50')
  assert.ok(result.drag.ms < 5000, `a drag off screen took ${result.drag.ms} ms`)
  assert.equal(result.pointApproval.point.role, 'canvas')
  assert.equal(result.pointTitle, 'map:50,40')
  assert.equal(result.dropTitle, 'dropped:card')
  assert.match(result.outside.error, /outside the visible page, which is 1000x700/)

  // Unsaved changes: the page stays and still works, and is left only after a yes.
  assert.match(result.leaveLink.text, /unsaved changes and asks before it is left/)
  assert.equal(result.leaveState.type, 'leave')
  assert.match(result.stay.text, /^Stayed on the page/)
  assert.equal(result.stayTitle, 'other', 'the page takes clicks again after it was not left')
  assert.match(result.leave.text, /^Left the page/)
  assert.equal(result.leaveTitle, 'Next')
  assert.match(result.leaveAddress.text, /^The address was not opened yet/)
  assert.match(result.leaveAddressAnswer.text, /^The page may be left now/)
  assert.match(result.leaveAgain.text, /^Navigated to: .*\/next/)
  assert.equal(result.afterLeave, null)

  // A picture larger than the visible page keeps its right edge, here a red line (blue, green, red).
  assert.deepEqual(result.tallElement, [false, false, true])
  assert.deepEqual(result.tallPage, [false, false, true])
  assert.deepEqual(result.tallHeader, [true, false, false], 'a sticky header is at the top of a whole-page picture')
  assert.ok(result.tallScroll > 0, 'the page is back where it was scrolled to')
  assert.deepEqual(result.tallScrollbar, [], 'the scrollbar is back')

  // One form is one key for its plain fields; sending it, a password and a payment card have none.
  const { name, notes, country, box, boxLabel, rich, other, loose, ...asks } = result.forms
  assert.match(name, /\/form.*\/sent/)
  for (const field of [notes, country, box, boxLabel, rich]) assert.equal(field, name)
  assert.equal(new Set([name, other, loose]).size, 3)
  assert.deepEqual(asks, { password: '', card: '', send: '', enter: '' })

  // A dark theme and no network last only until they are ended, as every turn does.
  assert.equal(result.appReady, 'App ready', 'the site stored itself before the network went')
  assert.match(result.offlineApp.text || result.offlineApp.error, /^Navigated to: .*\/app/, 'a site with its own offline worker opens without a network')
  assert.match(result.offlineOther.error, /ERR_/)
  assert.match(result.emulateNone.error, /emulate needs color_scheme .* or offline/)
  assert.deepEqual(result.light, [false, true, 'reached'])
  assert.match(result.emulate.text, /dark system theme.*offline now.*ends by itself when your turn ends/s)
  assert.deepEqual(result.dark, [true, false, 'failed'])
  assert.deepEqual(result.online, [false, true, 'reached'])

  assert.match(result.pdf.text || result.pdf.error, /^Opened .*form\.pdf.*This tab is a PDF/s)
  assert.equal(result.pdfDownloads, 0, 'a PDF is shown, not downloaded')

  assert.match(result.closeAsking.text, /^Closed tab 2/)
  assert.match(result.afterClose.text, /Read from tab 1/)
  assert.equal(result.closeBrowser.text, 'Browser closed.')
})
