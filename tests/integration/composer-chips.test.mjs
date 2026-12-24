import test from 'node:test'
import assert from 'node:assert/strict'

import {
  PASTE_CHIP_MIN_CHARS,
  PASTE_CHIP_MIN_LINES,
  composerChipLineCount,
  composerChipTitle,
  fileLinesLabel,
  shouldPasteAsChip,
} from '../../src/renderer/components/chat/composer-chips.mjs'

test('only a long paste becomes a chip', () => {
  assert.equal(shouldPasteAsChip('a short line'), false)
  assert.equal(shouldPasteAsChip('line\n'.repeat(PASTE_CHIP_MIN_LINES - 1)), false)
  assert.equal(shouldPasteAsChip('line\n'.repeat(PASTE_CHIP_MIN_LINES)), true)
  assert.equal(shouldPasteAsChip('x'.repeat(PASTE_CHIP_MIN_CHARS)), true)
  assert.equal(shouldPasteAsChip(' \n'.repeat(PASTE_CHIP_MIN_LINES)), false)
})

test('a chip is named by its source, its language, or its first line', () => {
  assert.equal(composerChipTitle({ type: 'code', language: 'ts', code: 'x', label: 'sum.ts:1–3' }), 'sum.ts:1–3')
  assert.equal(composerChipTitle({ type: 'code', language: 'terminal', code: 'npm test' }), 'terminal')
  assert.equal(composerChipTitle({ type: 'text', text: '\n  Error: boom\n  at x' }), 'Error: boom')
  const long = composerChipTitle({ type: 'text', text: 'y'.repeat(80) })
  assert.equal(long.length, 48)
  assert.ok(long.endsWith('…'))
})

test('a chip counts its lines without the trailing newline', () => {
  assert.equal(composerChipLineCount({ type: 'text', text: 'a\nb\n' }), 2)
  assert.equal(composerChipLineCount({ type: 'code', code: 'one' }), 1)
  assert.equal(composerChipLineCount({ type: 'text', text: '' }), 0)
})

test('an editor selection is named after its file and lines', () => {
  assert.equal(fileLinesLabel('src/lib/sum.ts', 3, 9), 'sum.ts:3–9')
  assert.equal(fileLinesLabel('C:\\repo\\sum.ts', 4, 4), 'sum.ts:4')
  assert.equal(fileLinesLabel('', 1, 2), '')
})
