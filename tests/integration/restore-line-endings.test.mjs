import test from 'node:test'
import assert from 'node:assert/strict'
import { restoreLineEndings } from '../../src/common/text/line-matching.mjs'

test('lines an edit left alone keep their own endings; new and changed lines take the editor\'s', () => {
  const saved = 'a\r\nb\nc\r\nd\n'
  assert.equal(restoreLineEndings(saved, 'a\r\nb\r\nnew\r\nc\r\nd\r\n'), 'a\r\nb\nnew\r\nc\r\nd\n')
  assert.equal(restoreLineEndings(saved, 'a\r\nB\r\nc\r\nd\r\n'), 'a\r\nB\r\nc\r\nd\n')
  assert.equal(restoreLineEndings(saved, 'b\r\nd'), 'b\nd')
})

test('a file with one ending is written as edited', () => {
  assert.equal(restoreLineEndings('a\r\nb\r\n', 'a\nb\n'), 'a\nb\n')
  assert.equal(restoreLineEndings('a\nb', 'a\nb\nc'), 'a\nb\nc')
})
