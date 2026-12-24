import test from 'node:test'
import assert from 'node:assert/strict'
import { parseConflictBlocks, resolveConflictBlock } from '../../src/main/tools/git-conflict-blocks.mjs'

const MERGE = [
  'top',
  '<<<<<<< HEAD',
  'ours 1',
  '=======',
  'theirs 1',
  'theirs 2',
  '>>>>>>> other',
  'middle',
  '<<<<<<< HEAD',
  'ours 2',
  '=======',
  '>>>>>>> other',
  'end',
  '',
].join('\n')

test('parseConflictBlocks reads each region with its sides and labels', () => {
  const parsed = parseConflictBlocks(MERGE)
  assert.equal(parsed.blocks.length, 2)
  assert.deepEqual(parsed.blocks[0], { index: 0, start: 1, baseAt: -1, middle: 3, end: 6, ours: ['ours 1'], base: null, theirs: ['theirs 1', 'theirs 2'], oursLabel: 'HEAD', baseLabel: '', theirsLabel: 'other' })
  assert.deepEqual(parsed.blocks[1].theirs, [])
  assert.equal(parsed.raw.join(''), MERGE)
})

test('parseConflictBlocks reads the base section of diff3 and zdiff3 styles', () => {
  const parsed = parseConflictBlocks('<<<<<<< HEAD\nours\n||||||| merged common ancestors\nbase\n=======\ntheirs\n>>>>>>> other\n')
  assert.deepEqual(parsed.blocks[0].base, ['base'])
  assert.equal(parsed.blocks[0].baseLabel, 'merged common ancestors')
  assert.deepEqual(parsed.blocks[0].ours, ['ours'])
  assert.deepEqual([parsed.blocks[0].baseAt, parsed.blocks[0].middle, parsed.blocks[0].end], [2, 4, 6])
})

test('parseConflictBlocks keeps stash labels and honours a custom marker size', () => {
  const stash = parseConflictBlocks('<<<<<<< Updated upstream\nnew\n=======\nstash\n>>>>>>> Stashed changes\n')
  assert.equal(stash.blocks[0].oursLabel, 'Updated upstream')
  assert.equal(stash.blocks[0].theirsLabel, 'Stashed changes')
  const wide = parseConflictBlocks('<<<<<<<<<< HEAD\na\n==========\nb\n>>>>>>>>>> x\n', { markerSize: 10 })
  assert.equal(wide.blocks.length, 1)
  assert.equal(parseConflictBlocks('<<<<<<<<<< HEAD\na\n==========\nb\n>>>>>>>>>> x\n').blocks.length, 0)
})

test('parseConflictBlocks ignores marker-like text that is not a closed region', () => {
  assert.equal(parseConflictBlocks('Title\n=======\n\ntext <<<<<<< inline\n').blocks.length, 0)
  assert.equal(parseConflictBlocks('<<<<<<< HEAD\nnever closed\n=======\n').blocks.length, 0)
  assert.equal(parseConflictBlocks('').blocks.length, 0)
})

test('resolveConflictBlock keeps the chosen side and leaves other regions alone', () => {
  const ours = resolveConflictBlock(MERGE, 0, 'ours')
  assert.equal(ours.ok, true)
  assert.equal(ours.remaining, 1)
  assert.match(ours.text, /^top\nours 1\nmiddle\n<<<<<<< HEAD/)
  assert.match(resolveConflictBlock(MERGE, 0, 'theirs').text, /^top\ntheirs 1\ntheirs 2\nmiddle\n/)
  assert.match(resolveConflictBlock(MERGE, 0, 'both').text, /^top\nours 1\ntheirs 1\ntheirs 2\nmiddle\n/)
  const second = resolveConflictBlock(MERGE, 1, 'theirs')
  assert.match(second.text, /middle\nend\n$/)
  assert.equal(resolveConflictBlock(MERGE, 5, 'ours').error, 'conflict_not_found')
  assert.equal(resolveConflictBlock(MERGE, 0, 'mine').error, 'invalid_choice')
})

test('resolveConflictBlock keeps each line ending of a mixed file', () => {
  const mixed = 'a\r\nb\n<<<<<<< HEAD\r\nx\r\n=======\ny\n>>>>>>> o\nc\r\nd\n'
  assert.equal(resolveConflictBlock(mixed, 0, 'both').text, 'a\r\nb\nx\r\ny\nc\r\nd\n')
  assert.equal(resolveConflictBlock(mixed, 0, 'theirs').text, 'a\r\nb\ny\nc\r\nd\n')
})

test('resolveConflictBlock keeps CRLF, a byte-order mark and a missing final newline', () => {
  const crlf = '﻿a\r\n<<<<<<< HEAD\r\nx\r\n=======\r\ny\r\n>>>>>>> o\r\nz'
  const result = resolveConflictBlock(crlf, 0, 'theirs')
  assert.equal(result.text, '﻿a\r\ny\r\nz')
})
