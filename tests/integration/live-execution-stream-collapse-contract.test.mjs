import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

const source = fs.readFileSync(
  path.resolve('src/renderer/components/chat/LiveExecutionStreamBlock.jsx'),
  'utf8',
)

test('LiveExecutionStreamBlock follows running state until the turn ends and respects manual override', () => {
  assert.match(
    source,
    /if \(!userToggled\) setExpanded\(isLiveTurn\)/s,
  )
  assert.doesNotMatch(
    source,
    /if \(isLiveTurn\) \{\s*setExpanded\(true\)\s*setUserToggled\(false\)\s*return\s*\}/s,
  )
  assert.doesNotMatch(source, /if \(!wasStarted && finalAnswerStarted/)
})
