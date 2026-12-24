import assert from 'node:assert/strict'
import test from 'node:test'
import { normalizeQuestionUserRequest } from '../../src/common/chat/question-user-request.mjs'
import { questionUser } from '../../src/main/tools/question-tools.mjs'

test('a long question reaches the user whole', async () => {
  // Past the 2000 the tool asks for: a near miss still reaches the user whole.
  const question = `${'word '.repeat(420)}end?`
  const result = await questionUser('', { question, options: [{ label: 'Yes', description: 'd'.repeat(500) }] })
  assert.equal(result.question, question)
  assert.equal(normalizeQuestionUserRequest(result).question, question)
  assert.equal(result.options[0].description.length, 500)
})

test('text over a limit returns an error the model can act on', async () => {
  await assert.rejects(questionUser('', { question: 'q'.repeat(4_001) }), /question is 4001 characters; the limit is 4000/)
  await assert.rejects(questionUser('', { question: 'Which?', options: [{ label: 'l'.repeat(241) }] }), /options\[0\]\.label/)
  await assert.rejects(questionUser('', { question: 'Which?', options: [{ label: 'A', description: 'd'.repeat(501) }] }), /options\[0\]\.description/)
  await assert.rejects(questionUser('', { question: 'Which?', options: ['A', 'B', 'C', 'D', 'E'].map(label => ({ label })) }), /options has 5 choices/)
})
