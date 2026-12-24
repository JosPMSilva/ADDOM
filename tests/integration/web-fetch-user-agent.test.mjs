import test from 'node:test'
import assert from 'node:assert/strict'

import { WEB_FETCH_USER_AGENT } from '../../src/main/tools/web-fetch-tool.mjs'

test('web fetch identifies ADDOM with the project contact URL', () => {
  assert.match(WEB_FETCH_USER_AGENT, /^ADDOM\//)
  assert.match(WEB_FETCH_USER_AGENT, /\(\+https:\/\/github\.com\/JosPMSilva\/ADDOM\)$/)
})
