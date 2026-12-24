import './renderer-locales-fixture.mjs'
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { buildMockupDocument, isMockupLanguage, mockupThemeCss, readMockup } from '../../src/common/chat/mockup-spec.mjs'
import { createMockupFrameResponse } from '../../src/main/chat-mockup-protocol.mjs'
import { installContentSecurityPolicy } from '../../src/main/app-content-security-policy.mjs'
import { mockupGuide } from '../../src/main/tools/mockup-guide.mjs'
import { resolveModeCapability } from '../../src/main/chat/turn-mode.mjs'
import { ssrLoadRendererModule, closeViteSsrLoader } from '../helpers/vite-ssr-loader.mjs'

let FencedCodeBlock
before(async () => { ({ default: FencedCodeBlock } = await ssrLoadRendererModule('/components/chat/FencedCodeBlock.jsx')) })
after(closeViteSsrLoader)

test('a mockup has a title, and is a page only when it asks for more width than the chat has', () => {
  assert.equal(isMockupLanguage('ADDOM-mockup'), true)
  assert.equal(isMockupLanguage('html'), false)
  const small = readMockup('<title>Save &amp; close</title><button>Save</button>')
  assert.deepEqual([small.title, small.page, small.empty], ['Save & close', false, false])
  assert.equal(readMockup('<meta name="viewport" content="width=1280"><p>x</p>').page, true)
  assert.equal(readMockup('<meta content="width=device-width" name="viewport"><p>x</p>').page, false)
  assert.equal(readMockup('<meta name=viewport content="width=400"><p>x</p>').page, false)
  assert.equal(readMockup('  ').empty, true)
})

test('the document carries the app theme, which cannot break out of its style', () => {
  const css = mockupThemeCss({ dark: true, values: { bg: '#111', text: 'red}</style><script>', other: 'x' } })
  assert.equal(css, ':root{color-scheme:dark;--bg:#111;--text:red/stylescript}')
  assert.match(buildMockupDocument('<p>hi</p>', { framed: true }), /ResizeObserver[\s\S]*<p>hi<\/p>$/)
  assert.doesNotMatch(buildMockupDocument('<p>hi</p>'), /<script>/)
  const scripts = [...buildMockupDocument('', { framed: true }).matchAll(/<script>([\s\S]*?)<\/script>/g)]
  assert.equal(scripts.length, 2)
  for (const [, code] of scripts) assert.doesNotThrow(() => new Function(code))
})

test('the frame allows scripts and nothing that loads or connects', async () => {
  const response = createMockupFrameResponse()
  const policy = response.headers.get('Content-Security-Policy').split('; ')
  for (const rule of ["default-src 'none'", 'img-src data:', "form-action 'none'", 'sandbox allow-scripts', "require-trusted-types-for 'script'"]) {
    assert.ok(policy.includes(rule), rule)
  }
  assert.match(await response.text(), /RTCPeerConnection/)
})

test('the app policy does not replace the stricter one of a mockup frame', () => {
  let handler
  installContentSecurityPolicy({ defaultSession: { webRequest: { onHeadersReceived: (run) => { handler = run } } } })
  const answer = (url) => { let value; handler({ url, responseHeaders: {} }, (result) => { value = result }); return value }
  assert.deepEqual(answer('addom-mockup://m1/'), {})
  assert.match(answer('addom-app://app/index.html').responseHeaders['Content-Security-Policy'][0], /frame-src addom-mockup:/)
})

test('a mockup block waits for the view, and a page is a card that opens in the browser', () => {
  const render = (text) => renderToStaticMarkup(React.createElement(FencedCodeBlock, { language: 'addom-mockup', text }))
  const small = render('<title>Volume</title><p>x</p>')
  assert.match(small, /aria-label="Volume"/)
  assert.match(small, /aria-label="Open in ADDOM’s browser"/)
  assert.match(small, /class="mockup-note"/)
  const page = render('<title>Home</title><meta name="viewport" content="width=1280"><p>x</p>')
  assert.doesNotMatch(page, /mockup-note|<iframe/)
  assert.match(page, />Open in ADDOM’s browser<\/button>/)
})

test('every mode can load the mockup format', () => {
  for (const mode of ['execute', 'plan', 'thinking']) assert.equal(resolveModeCapability('mockup_guide', mode).allowed, true)
  assert.match(mockupGuide().guide, /```addom-mockup/)
})
