import assert from 'node:assert/strict'
import test from 'node:test'

import { stripCitationMarkers } from '../../src/common/chat/citation-markers.mjs'

const marker = '\uE200cite\uE202turn1view1\uE202turn2search1\uE201'

test('source references the model left in its text are not shown', () => {
  assert.equal(stripCitationMarkers(`It is magnetic. ${marker}\n\nNext.`), 'It is magnetic.\n\nNext.')
  assert.equal(stripCitationMarkers(`It is magnetic ${marker}, not true.`), 'It is magnetic, not true.')
  assert.equal(stripCitationMarkers(`One${marker} and two${marker}`), 'One and two')
})

test('a reference still being written stays hidden, and other text is untouched', () => {
  assert.equal(stripCitationMarkers('It is magnetic. \uE200cite\uE202turn1'), 'It is magnetic.')
  assert.equal(stripCitationMarkers('Use `cite turn1` and [a link](https://example.com).'), 'Use `cite turn1` and [a link](https://example.com).')
  assert.equal(stripCitationMarkers(null), '')
})
