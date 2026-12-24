import test from 'node:test'
import assert from 'node:assert/strict'

import { stripLeakedAssistantAnswerFromExecutionDetail } from '../../src/renderer/store/chat/execution-answer-leak.mjs'

test('stripLeakedAssistantAnswerFromExecutionDetail keeps thinking titles and drops smashed answer suffixes', () => {
  const detail = '**Implementing new services page**I\'ll add a new page under app/services.'
  const assistant = 'I\'ll add a new page under app/services.'
  assert.equal(
    stripLeakedAssistantAnswerFromExecutionDetail(detail, assistant),
    '**Implementing new services page**',
  )
})

test('stripLeakedAssistantAnswerFromExecutionDetail drops exact answer duplicates', () => {
  const answer = 'Creating a calculator.py file. Run tests with pytest.'
  assert.equal(stripLeakedAssistantAnswerFromExecutionDetail(answer, answer), '')
})

test('stripLeakedAssistantAnswerFromExecutionDetail strips partial answer prefixes from smashed titles', () => {
  const detail = '**Creating simple electrical calculator**Done — I created a simple Python electrical calculator at: V, I,'
  const assistant = [
    'Done — I created a simple Python electrical calculator at:',
    '',
    '`electrical_calculator.py`',
    '',
    'If you want, I can add a tiny test next.',
  ].join('\n')
  assert.equal(
    stripLeakedAssistantAnswerFromExecutionDetail(detail, assistant),
    '**Creating simple electrical calculator**',
  )
})
