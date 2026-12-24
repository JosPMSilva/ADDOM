import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { capturePdfForm, describePdfForm, drawPdfView, readPdfForm } from '../../src/main/tools/browser-pdf-form.mjs'
import { createFillForm, describeFillFields } from '../../src/main/tools/browser-tool-fill.mjs'

const text = (name, rect, value, more = '') => `<</Type/Annot/Subtype/Widget/FT/Tx/T(${name})/Rect[${rect}]/V(${value})/F 4${more}>>`

/** A one-page form whose boxes hold what `values` says. */
function formPdf(values) {
  const page = values.picture ? '' : 'BT /F 10 Tf 20 180 Td (Name ____________ No. ______) Tj 0 -40 Td (Accept the rules) Tj ET BT /F 6 Tf 128 187 Td (7 - Other) Tj ET'
  const objects = ['<</Type/Catalog/Pages 2 0 R/AcroForm<</Fields[6 0 R 7 0 R 8 0 R 9 0 R 10 0 R]>>>>', '<</Type/Pages/Kids[3 0 R]/Count 1>>',
    '<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 200]/Contents 4 0 R/Resources<</Font<</F 5 0 R>>>>/Annots[6 0 R 7 0 R 8 0 R 9 0 R 10 0 R]>>',
    `<</Length ${page.length}>>stream\n${page}\nendstream`, '<</Type/Font/Subtype/Type1/BaseFont/Courier>>',
    text('b', '170 178 200 190', values.number, values.more), text('a', '50 178 120 190', values.name),
    `<</Type/Annot/Subtype/Widget/FT/Btn/T(c)/Rect[6 138 16 148]/V/${values.box ? 'Yes' : 'Off'}/AS/${values.box ? 'Yes' : 'Off'}/F 4/AP<</N<</Yes 4 0 R/Off 4 0 R>>>>>>`,
    `<</Type/Annot/Subtype/Widget/FT/Ch/T(d)/TU(Colour)/Rect[50 90 120 102]/Ff 131072/Opt[(Red)(Green)(Blue)]/V(${values.colour})/F 4>>`,
    text('e', '50 60 120 72', 'fixed', '/Ff 1/TU(Office)')]
  return `%PDF-1.7\n${objects.map((body, index) => `${index + 1} 0 obj${body}endobj`).join('\n')}\ntrailer<</Root 1 0 R/Size 11>>\n%%EOF`
}

// The page is shown at twice its size, 56px down, under the viewer's bar.
function pdfTab() {
  const values = { name: '', number: '', box: false, colour: 'Red' }
  const layout = { pages: [{ x: 0, y: 0, width: 600, height: 400 }], left: 0, top: 56, width: 600, height: 500, turns: 0 }
  let under = ''
  const hit = (x, y) => (y > 150 ? (y > 240 ? 'colour' : 'box') : x < 300 ? 'name' : 'number')
  const page = {
    values, clicks: [], url: () => 'https://example.com/form.pdf', isClosed: () => false,
    evaluate: async (fn) => (String(fn).includes('contentType') ? 'application/pdf' : { width: 600, height: 500, url: 'https://example.com/form.pdf', title: '' }),
    mouse: { click: async (x, y) => { page.clicks.push([x, y]); under = hit(x, y); if (under === 'box') values.box = !values.box } },
    keyboard: {
      insertText: async (typed) => { values[under] = typed },
      press: async (key) => { if (under === 'colour' && key.startsWith('Arrow')) values.colour = ['Red', 'Green', 'Blue'][['Red', 'Green', 'Blue'].indexOf(values.colour) + (key === 'ArrowDown' ? 1 : -1)] },
    },
  }
  const session = { page, native: {
    pdfCopy: async () => ({ data: Buffer.from(formPdf(values), 'latin1').toString('base64'), layout, turns: 0 }),
    pdfLayout: async () => layout,
    pdfCursor: async () => ({ field: under === 'box' ? 'non-text' : under ? 'text' : 'none', place: '0' }),
  } }
  const fill = (fields, options = {}) => createFillForm({ ensureSessionPage: async () => session, refreshSessionTarget: async () => {}, failurePage: () => page, timeoutMs: 10 })('', { fields }, options)
  return { page, session, fill }
}

test('the boxes of a PDF are listed in reading order with the words next to them', async () => {
  const { page, session } = pdfTab()
  const { fields } = await readPdfForm(session, page)
  assert.deepEqual(fields.map(({ number, kind, label }) => [number, kind, label]), [
    [1, 'text', 'Name'], [2, 'text', 'No.'], [3, 'checkbox', 'Accept the rules'], [4, 'list', 'Colour'], [5, 'text', 'Office']])
  const listed = await describePdfForm(session, page)
  assert.match(listed, /^The PDF form has 5 boxes\. 5 are on screen:\n#1 "Name" text "" at 170,88\n/)
  assert.match(listed, /#4 "Colour" list "Red" at 170,264 options: "Red", "Green", "Blue"\n#5 "Office" text "fixed" read-only/)
  assert.match(await describePdfForm(session, page, { query: 'colour' }), /1 match "colour":\n#4 /)
  assert.equal(await describePdfForm({ native: {} }, page), '', 'without the viewer the ordinary result stays')
})

test('a PDF form is filled by box and read back from the file', async () => {
  const { page, session, fill } = pdfTab()
  const fields = [{ selector: '#1', text: 'Ana' }, { x: 345, y: 80, text: '12' }, { selector: '#3' }, { selector: '#4', text: 'blue' }, { selector: '#5', text: 'x' }, { selector: '#9', text: 'x' }]
  assert.deepEqual((await describeFillFields(session, page, { fields }, 10)).fields.map(({ name }) => name), ['Name', 'No.', 'Accept the rules', 'Colour', 'Office', '#9'])
  const result = await fill(fields)
  assert.match(result, /^Filled in 4 of 6 fields, read back from the PDF:\n#1 "Name": "Ana"\n#2 "No\.": "12"\n#3 "Accept the rules": ticked\n#4 "Colour": "Blue"\n#5 "Office" was not filled in: it is read-only\.\n#9 was not filled in: it is not a box/)
  assert.deepEqual(page.values, { name: 'Ana', number: '12', box: true, colour: 'Blue' })
  page.clicks.length = 0
  assert.match(await fill([{ selector: '#3' }, { selector: '#1', text: 'Ana' }]), /^Filled in 2 of 2/)
  assert.deepEqual(page.clicks, [], 'a box that is already right is not clicked, so a tick stays')
  await assert.rejects(fill([{ selector: '#4', text: 'Pink' }]), /nothing was filled in.*has no option "Pink"/)
})

test('reading a form comes with a sharp picture of what is on screen, drawn from the file', async (t) => {
  const { page, session } = pdfTab()
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-pdf-picture-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const shot = await capturePdfForm({ session, dir })
  assert.match(shot.result, /drawn larger \(1724x1276\)/)
  assert.match(shot.result, /each is the number of the box it sits in/)
  assert.equal(shot.toolResultMedia.mediaType, 'image/jpeg')
  assert.deepEqual([...fs.readFileSync(shot.filepath).subarray(0, 2)], [0xff, 0xd8])
  // Every box filled in: nothing to number, and the picture shows the values.
  Object.assign(page.values, { name: 'Ana', number: '1' })
  const { fields, layout } = await readPdfForm(session, page)
  const bytes = () => new Uint8Array(Buffer.from(formPdf(page.values), 'latin1'))
  assert.equal((await drawPdfView({ bytes: bytes(), layout, fields: fields.filter((box) => box.value) })).marked, false)
  assert.equal((await drawPdfView({ bytes: bytes(), layout, fields })).marked, true, 'the empty tick box keeps its number')
  assert.equal(await drawPdfView({ bytes: new Uint8Array([1, 2, 3]), layout, fields }), null)
  page.values.picture = true
  assert.match(await describePdfForm(session, page), /Find each one by its number in the picture/)
})

test('a box that holds few characters says so, refuses more, and keeps the name the file gives it beside the printed one', async () => {
  const { page, session, fill } = pdfTab()
  page.values.more = '/MaxLen 1/TU(Town)'
  assert.match(await describePdfForm(session, page), /#2 "No\." \(the file calls it "Town"\) text "" max 1 characters/)
  await assert.rejects(fill([{ selector: '#2', text: 'Porto' }]), /#2 "No\." was not filled in: it takes at most 1 characters, and this text has 5/)
  await assert.rejects(fill([{ selector: '#2' }]), /it is a box for one character, not a tick box/)
  assert.deepEqual(page.clicks, [])
  assert.match(await fill([{ selector: '#2', text: 'X' }]), /Filled in 1 of 1 fields/)
})

test('Stop and a changed approval keep the rest of a PDF form as it is', async () => {
  const { page, fill } = pdfTab()
  const two = [{ selector: '#1', text: 'Ana' }, { selector: '#2', text: '7' }]
  const turn = new AbortController()
  const click = page.mouse.click
  page.mouse.click = async (...at) => { await click(...at); if (page.clicks.length === 2) turn.abort() }
  assert.match(await fill(two, { signal: turn.signal }), /Filled in 1 of 2 fields[^]*#2 "No\." was not filled in: it was only clicked before the turn was stopped/)
  assert.deepEqual([page.values.name, page.values.number], ['Ana', ''])
  const approval = { action: 'fill_form', targetOrigin: '', fields: [{ role: '', name: 'Name' }, { role: '', name: 'Town' }] }
  await assert.rejects(fill(two, { browserActionApproval: approval }), /a box of this form is not the one approved/)
  assert.equal(page.values.number, '')
})

test('a form turned in the viewer keeps the number and the name of every box', async () => {
  const { page, session } = pdfTab()
  const upright = await readPdfForm(session, page)
  const { pdfCopy } = session.native
  for (const turns of [1, 2, 3]) {
    session.native.pdfCopy = async () => ({ ...await pdfCopy(), turns })
    const turned = await readPdfForm(session, page)
    assert.deepEqual(turned.fields.map(({ number, label }) => [number, label]), upright.fields.map(({ number, label }) => [number, label]))
    assert.notDeepEqual(turned.fields[0].rect, upright.fields[0].rect, 'its place on screen does turn')
  }
})

test('a box the form changes by itself is reported', async () => {
  const { page, fill } = pdfTab()
  const { insertText } = page.keyboard
  page.keyboard.insertText = async (typed) => { await insertText(typed); page.values.number = '42' }
  assert.match(await fill([{ selector: '#1', text: 'Ana' }]), /#1 "Name": "Ana"\nAlso changed, though not asked for: #2 "No\.": "42"\. Check/)
  assert.doesNotMatch(await fill([{ selector: '#1', text: 'Eva' }]), /Also changed/)
})

test('Stop ends the choice of a list option and the lines of a text between two keys', async () => {
  const { page, fill } = pdfTab()
  const turn = new AbortController()
  const { press, insertText } = page.keyboard
  page.keyboard.press = async (key) => { await press(key); turn.abort() }
  assert.match(await fill([{ selector: '#4', text: 'Blue' }], { signal: turn.signal }), /Filled in 0 of 1 fields[^]*#4 "Colour" is not as asked: it now reads "Green", as the turn was stopped\./)
  assert.equal(page.values.colour, 'Green')
  const second = new AbortController()
  page.keyboard.press = press
  page.keyboard.insertText = async (typed) => { await insertText(typed); second.abort() }
  assert.match(await fill([{ selector: '#1', text: 'one\ntwo' }], { signal: second.signal }), /it now reads "one", as the turn was stopped/)
})

test('a change late in a long text is reported', async () => {
  const { page, fill } = pdfTab()
  const { insertText } = page.keyboard
  page.values.number = `${'x'.repeat(250)}1`
  page.keyboard.insertText = async (typed) => { await insertText(typed); page.values.number = `${'x'.repeat(250)}2` }
  assert.match(await fill([{ selector: '#1', text: 'Ana' }]), /Also changed, though not asked for: #2 "No\.": "x{200}"… \(251 characters\)/)
})

test('choosing an option reports an option of another group that lost its choice', async () => {
  const chosen = { colour: 'Red', size: 'Small' }
  const radio = (group, option, x) => `<</Type/Annot/Subtype/Widget/Parent ${group === 'colour' ? 5 : 6} 0 R/TU(${option})/Rect[${x} 100 ${x + 12} 112]/AS/${chosen[group] === option ? option : 'Off'}/F 4/AP<</N<</${option} 4 0 R/Off 4 0 R>>>>>>`
  const file = () => `%PDF-1.7\n${['<</Type/Catalog/Pages 2 0 R/AcroForm<</Fields[5 0 R 6 0 R]>>>>', '<</Type/Pages/Kids[3 0 R]/Count 1>>',
    '<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 200]/Annots[7 0 R 8 0 R 9 0 R 10 0 R]>>', '<</Length 0>>stream\n\nendstream',
    `<</FT/Btn/Ff 32768/T(colour)/V/${chosen.colour}/Kids[7 0 R 8 0 R]>>`, `<</FT/Btn/Ff 32768/T(size)/V/${chosen.size}/Kids[9 0 R 10 0 R]>>`,
    radio('colour', 'Red', 20), radio('colour', 'Green', 60), radio('size', 'Small', 120), radio('size', 'Large', 160)]
    .map((body, index) => `${index + 1} 0 obj${body}endobj`).join('\n')}\ntrailer<</Root 1 0 R/Size 11>>\n%%EOF`
  const { page, session, fill } = pdfTab()
  const { pdfCopy } = session.native
  session.native.pdfCopy = async () => ({ ...await pdfCopy(), data: Buffer.from(file(), 'latin1').toString('base64') })
  session.native.pdfCursor = async () => ({ field: 'non-text', place: '0' })
  let losesSize = false
  page.mouse.click = async (x) => { chosen.colour = x < 90 ? 'Red' : 'Green'; if (losesSize) chosen.size = 'Off' }
  assert.doesNotMatch(await fill([{ selector: '#2' }]), /Also changed/, 'the other option of its own group is expected to clear')
  losesSize = true
  assert.match(await fill([{ selector: '#1' }]), /#1 "Red": ticked\nAlso changed, though not asked for: #3 "Small": not ticked\./)
})
