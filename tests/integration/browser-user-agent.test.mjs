import test from 'node:test'
import assert from 'node:assert/strict'

import { browserUserAgentFor } from '../../src/main/tools/browser-user-agent.mjs'

test('the browser names itself: ADDOM\'s product token before Chrome\'s full engine version', () => {
  const userAgent = browserUserAgentFor('144.0.7559.60', { platform: 'win32', appVersion: '0.3.0' })
  assert.equal(userAgent, 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) ADDOM/0.3.0 Chrome/144.0.7559.60 Safari/537.36')
  assert.doesNotMatch(userAgent, /Electron|Headless/i)
})

test('an unknown engine version leaves the engine default in place', () => {
  assert.equal(browserUserAgentFor(''), '')
  assert.equal(browserUserAgentFor('unknown'), '')
})

test('HeadlessChrome version strings keep their version, not the Headless token', () => {
  assert.match(browserUserAgentFor('HeadlessChrome/145.0.1.2', { platform: 'linux' }), /\(X11; Linux x86_64\).* ADDOM\/[^ ]+ Chrome\/145\.0\.1\.2 /)
})
