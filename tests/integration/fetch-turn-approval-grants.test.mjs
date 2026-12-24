import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-fetch-turn-grants-'))
process.env.ADDOM_USER_DATA_PATH = path.join(fixture, 'data')
const { recordApprovalGrant, resolveApprovalGrantOptions, resolveApprovalGrantSource, clearApprovalTurnGrants }
  = await import('../../src/main/chat/approval-grants.mjs')
const { buildFetchPagePolicy } = await import('../../src/main/chat/fetch-page-approval-policy.mjs')
test.after(() => fs.rmSync(fixture, { recursive: true, force: true }))

const scope = { threadId: 'fetch-thread', turnId: 'fetch-turn', projectFolder: fixture, toolName: 'fetch_page' }
const page = (url) => ({ ...scope, toolInput: { url }, policy: buildFetchPagePolicy({ url }) })

test('a web fetch turn grant needs the user\'s choice and covers one site for one turn', async () => {
  clearApprovalTurnGrants(scope.threadId, scope.turnId)
  const first = page('https://nodejs.org/en/about/previous-releases')
  assert.deepEqual(resolveApprovalGrantOptions(first), { restOfTurn: true, alwaysAllowCommand: false })
  // A plain Allow grants nothing further.
  assert.equal(await recordApprovalGrant({ ...first, approvalMeta: {} }), '')
  assert.equal(resolveApprovalGrantSource(page('https://nodejs.org/en/blog')), '')
  assert.equal(await recordApprovalGrant({ ...first, approvalMeta: { grant: { scope: 'rest_of_turn' } } }), 'turn_grant')
  for (const url of ['https://nodejs.org/en/blog', 'https://www.nodejs.org/dist/index.json', 'https://NODEJS.org/']) {
    assert.equal(resolveApprovalGrantSource(page(url)), 'turn_grant', url)
  }
  for (const url of ['https://github.com/nodejs/Release', 'https://raw.githubusercontent.com/nodejs/Release/main/schedule.json',
    'http://nodejs.org/', 'https://nodejs.org:8443/', 'https://docs.nodejs.org/', 'https://user:pw@nodejs.org/']) {
    assert.equal(resolveApprovalGrantSource(page(url)), '', url)
  }
  const later = page('https://nodejs.org/en/blog')
  assert.equal(resolveApprovalGrantSource({ ...later, turnId: 'next-turn' }), '')
  assert.equal(resolveApprovalGrantSource({ ...later, threadId: 'another-thread' }), '')
  clearApprovalTurnGrants(scope.threadId, scope.turnId)
  assert.equal(resolveApprovalGrantSource(later), '')
})

test('a refused fetch offers no turn grant', () => {
  const local = page('http://localhost:3000/')
  assert.equal(local.policy?.policyDecision, 'deny')
  assert.deepEqual(resolveApprovalGrantOptions(local), { restOfTurn: false, alwaysAllowCommand: false })
})
