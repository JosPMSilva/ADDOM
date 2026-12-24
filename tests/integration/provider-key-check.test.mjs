import test from 'node:test'
import assert from 'node:assert/strict'

import { checkOpenAIApiKey, maskApiKeyHint } from '../../src/main/api-clients/provider-key-check.mjs'

test('the key hint keeps only the prefix and the last four characters', () => {
  assert.equal(maskApiKeyHint('sk-proj-abcdefghijklmnopqrstuvwxyz7Q2x'), 'sk-proj-…7Q2x')
  assert.equal(maskApiKeyHint('sk-ant-api03-abcdefghijklmnop9Zz1'), 'sk-ant-api03-…9Zz1')
  assert.equal(maskApiKeyHint('AIzaSyAbcdefghijklmnopqrstuv1234'), '…1234')
  // A hyphen inside the random part is not a prefix.
  assert.equal(maskApiKeyHint('sk-proj-Ab3dEf-GhIjKlMnOpQrStUvJYgA'), 'sk-proj-…JYgA')
  assert.equal(maskApiKeyHint('short-key'), '')
})

test('the OpenAI key check reads /v1/models, names a rejected key, and caches per key', async () => {
  let calls = 0
  let status = 200
  let key = 'sk-proj-first-key-0000000001'
  const deps = {
    getKey: () => key,
    now: () => 1_000,
    fetchImpl: async (url, init) => {
      calls += 1
      assert.equal(url, 'https://api.openai.com/v1/models')
      assert.equal(init.headers.Authorization, `Bearer ${key}`)
      return new Response('{}', { status })
    },
  }
  assert.equal((await checkOpenAIApiKey({}, deps)).status, 'works')
  assert.equal((await checkOpenAIApiKey({}, deps)).status, 'works')
  assert.equal(calls, 1)
  key = 'sk-proj-second-key-000000002'
  status = 401
  assert.deepEqual(await checkOpenAIApiKey({}, deps), { status: 'rejected', httpStatus: 401, checkedAt: 1_000 })
  status = 500
  assert.equal((await checkOpenAIApiKey({ force: true }, deps)).status, 'unreachable')
  assert.equal(calls, 3)
  assert.equal((await checkOpenAIApiKey({}, { ...deps, getKey: () => '' })).status, 'missing')
})
