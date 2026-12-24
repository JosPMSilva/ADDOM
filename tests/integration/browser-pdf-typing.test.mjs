import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { browserActionInputError } from '../../src/main/tools/browser-element-approval.mjs'
import { PDF_PAGE_NOTE, isPdfPage, pdfClickNote, preparePdfViewer, scrollPdf, typeIntoPdf, withPdfNote } from '../../src/main/tools/browser-tool-pdf.mjs'

function fakePage(contentType) {
  const sent = []
  return {
    sent,
    url: () => 'https://example.com/form.pdf',
    isClosed: () => false,
    evaluate: async (fn) => (String(fn).includes('contentType') ? contentType : { url: 'https://example.com/form.pdf', title: '' }),
    keyboard: { insertText: async (text) => { sent.push(text) }, press: async (key) => { sent.push(`<${key}>`) } },
  }
}

test('a tab is a PDF by its content type, and a page that cannot answer is not one', async () => {
  assert.equal(await isPdfPage(fakePage('application/pdf')), true)
  assert.equal(await isPdfPage(fakePage('text/html')), false)
  assert.equal(await isPdfPage({ evaluate: async () => { throw new Error('closed') } }), false)
})

test('reads of a PDF tab say how to read and fill it; other pages stay as they are', async () => {
  assert.equal(await withPdfNote(fakePage('application/pdf'), '(empty)'), `(empty)\n${PDF_PAGE_NOTE}`)
  assert.equal(await withPdfNote(fakePage('text/html'), 'Hello'), 'Hello')
  const shot = { __browserScreenshot: true, result: 'Screenshot captured', image: 'x' }
  assert.deepEqual(await withPdfNote(fakePage('application/pdf'), shot), { ...shot, result: `Screenshot captured\n${PDF_PAGE_NOTE}` })
  assert.equal(await withPdfNote(null, 'Closed.'), 'Closed.')
})

const focusOn = (page, field) => ({ page, native: { pdfCursor: async () => (field ? { field, place: '0,0,1' } : null) } })
const REPLACE = ['<ControlOrMeta+End>', '<ControlOrMeta+Shift+Home>']

test('typing in a PDF replaces the clicked field, with Enter between lines', async () => {
  const page = fakePage('application/pdf')
  const result = await typeIntoPdf({ session: focusOn(page, 'text'), page, text: 'João\r\n\nfim', options: {} })
  assert.deepEqual(page.sent, [...REPLACE, 'João', '<Enter>', '<Enter>', 'fim'])
  assert.match(result, /^Typed 10 characters into the clicked field of the PDF/)
  const cleared = fakePage('application/pdf')
  assert.match(await typeIntoPdf({ session: focusOn(cleared, 'text'), page: cleared, text: '', options: {} }), /^Cleared the clicked field/)
  assert.deepEqual(cleared.sent, [...REPLACE, '<Delete>'])
})

test('without the cursor in a text field nothing is sent to a PDF', async () => {
  for (const [kind, reason] of [['none', /no text field has the cursor, so nothing was typed/], ['non-text', /The click already ticked, unticked or chose it/]]) {
    const page = fakePage('application/pdf')
    await assert.rejects(typeIntoPdf({ session: focusOn(page, kind), page, text: 'x', options: {} }), reason)
    assert.deepEqual(page.sent, [])
  }
})

test('a field that lost the cursor to a click elsewhere gets it back, unless the page moved', async () => {
  const page = fakePage('application/pdf')
  let cursor = { field: 'text', place: '0,0,1' }
  page.mouse = { click: async (...at) => { page.sent.push(at); cursor = { ...cursor, field: 'text' } } }
  const session = { page, native: { pdfCursor: async () => cursor } }
  await pdfClickNote(session, page, { x: 40, y: 50 })
  cursor = { ...cursor, field: 'none' }
  await typeIntoPdf({ session, page, text: 'Ana', options: {} })
  assert.deepEqual(page.sent, [[40, 50], ...REPLACE, 'Ana'])
  cursor = { field: 'none', place: '0,300,1' }
  await assert.rejects(typeIntoPdf({ session, page, text: 'Rui', options: {} }), /nothing was typed/)
  assert.equal(page.sent.length, 4)
})

test('a click in a PDF says what it reached; other pages add nothing', async () => {
  const page = fakePage('application/pdf')
  assert.match(await pdfClickNote(focusOn(page, 'text'), page), /text field or list now has the cursor/)
  assert.match(await pdfClickNote(focusOn(page, 'none'), page), /No field was there/)
  assert.equal(await pdfClickNote(focusOn(page, ''), page), '')
  assert.equal(await pdfClickNote({ page }, page), '')
})

test('scrolling a PDF turns the wheel over it', async () => {
  const moves = []
  const page = { evaluate: async () => ({ width: 800, height: 600 }), mouse: { move: async (...at) => { moves.push(at) }, wheel: async (...by) => { moves.push(by) } } }
  assert.match(await scrollPdf({ page, delta: -300, options: {} }), /^Scrolled the PDF up by up to 300px\. Take a screenshot/)
  assert.deepEqual(moves, [[400, 300], [0, -300]])
})

test('type without a selector is left for the tab to decide, and still needs text', () => {
  assert.equal(browserActionInputError({ action: 'type', text: 'x' }), '')
  assert.match(browserActionInputError({ action: 'type' }), /text is required/)
  assert.match(browserActionInputError({ action: 'hover' }), /selector is required/)
})

test('only the PDF viewer frame is prepared', () => {
  const contents = new EventEmitter()
  const ran = []
  const urls = { 1: 'https://example.com/form.pdf', 2: 'chrome-extension://mhjfbmdgcfjbbpaeojofohoefgiehjai/index.html', 3: 'https://chrome-extension.example/' }
  preparePdfViewer(contents, (_process, id) => urls[id] && { url: urls[id], executeJavaScript: async () => { ran.push(id) } })
  for (const id of [1, 2, 3, 4]) contents.emit('did-frame-finish-load', {}, false, 7, id)
  assert.deepEqual(ran, [2, 2, 2])
})

test('a click in a PDF waits for the cursor of the field it reached', async () => {
  const page = {}
  const noteAfter = async (reports) => {
    const left = [...reports]
    const pdfCursor = async () => ({ field: left.length > 1 ? left.shift() : left[0], menu: false, place: '0,0,1' })
    return pdfClickNote({ native: { pdfCursor } }, page, { x: 1, y: 1 })
  }
  // The first report is read before the wait begins.
  assert.match(await noteAfter(['none', 'none', 'none', 'text']), /has the cursor/)
  assert.match(await noteAfter(['text', 'non-text']), /checkbox/)
  assert.match(await noteAfter(['none']), /No field was there/)
})

test('the download button of a filled PDF saves the filled copy at once for the agent', async () => {
  const asked = []
  const native = { pdfCursor: async (_id, options = {}) => { asked.push(options.save === true); return { field: 'none', menu: 'save', place: '0,0,1' } } }
  assert.match(await pdfClickNote({ native }, {}, { x: 1, y: 1 }), /saving a copy with what is filled in/)
  assert.equal(asked.at(-1), true)
  assert.match(await pdfClickNote({ native: { pdfCursor: async () => ({ field: 'none', menu: 'other', place: '0,0,1' }) } }, {}, { x: 1, y: 1 }), /A menu of the PDF viewer is open/)
})
