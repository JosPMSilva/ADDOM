import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

import { canContinueExecutionTurn } from '../../src/renderer/components/chat/interrupted-turn-action.mjs'

test('a turn stopped by the user offers Continue while it is the newest turn', () => {
  assert.equal(canContinueExecutionTurn({ turnId: 't2', status: 'cancelled' }, { latestTurnId: 't2' }), true)
})

test('older stopped turns do not offer Continue; interrupted and completed turns are unchanged', () => {
  assert.equal(canContinueExecutionTurn({ turnId: 't1', status: 'cancelled' }, { latestTurnId: 't2' }), false)
  assert.equal(canContinueExecutionTurn({ turnId: 't1', status: 'cancelled' }), false)
  assert.equal(canContinueExecutionTurn({ turnId: 't1', status: 'interrupted' }, { latestTurnId: 't2' }), true)
  assert.equal(canContinueExecutionTurn({ turnId: 't2', status: 'completed' }, { latestTurnId: 't2' }), false)
})

test('the timeline tells each stream block which turn is the newest', () => {
  const area = fs.readFileSync('src/renderer/components/chat/ChatPanelTimelineArea.jsx', 'utf8')
  const block = fs.readFileSync('src/renderer/components/chat/LiveExecutionStreamBlock.jsx', 'utf8')
  assert.match(area, /<LatestTurnIdContext\.Provider value=\{latestTurnId\}>/)
  assert.match(block, /canContinueExecutionTurn\(turn, \{ latestTurnId \}\)/)
})
