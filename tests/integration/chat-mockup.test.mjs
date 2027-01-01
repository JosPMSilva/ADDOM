import './renderer-locales-fixture.mjs'
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { buildMockupDocument, isMockupLanguage, mockupThemeCss, readMockup, shortenMockupData } from '../../src/common/chat/mockup-spec.mjs'
import { createMockupFrameResponse } from '../../src/main/chat-mockup-protocol.mjs'
import { installContentSecurityPolicy } from '../../src/main/app-content-security-policy.mjs'
import { embedMockupFiles, writeMockupPage } from '../../src/main/chat/mockup-images.mjs'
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
  const wide = readMockup('<meta name="viewport" content="width=1280"><p>x</p>')
  assert.deepEqual([wide.page, wide.pageWidth], [true, 1280])
  assert.equal(readMockup('<meta content="width=device-width" name="viewport"><p>x</p>').page, false)
  assert.equal(readMockup('<meta name=viewport content="width=400"><p>x</p>').page, false)
  assert.equal(readMockup('  ').empty, true)
})

test('the document carries the app theme, which cannot break out of its style', () => {
  const css = mockupThemeCss({ dark: true, values: { bg: '#111', text: 'red}</style><script>', other: 'x' } })
  assert.equal(css, ':root{color-scheme:dark;--bg:#111;--text:red/stylescript}')
  assert.match(buildMockupDocument('<p>hi</p>', { framed: true }), /ResizeObserver[\s\S]*<p>hi<\/p>$/)
  assert.doesNotMatch(buildMockupDocument('<p>hi</p>'), /<script>/)
  assert.match(buildMockupDocument('<p>hi</p>'), /padding:16px/)
  assert.match(buildMockupDocument('<meta name="viewport" content="width=1280">'), /padding:0px/)
  const scripts = [...buildMockupDocument('', { framed: true }).matchAll(/<script>([\s\S]*?)<\/script>/g)]
  assert.equal(scripts.length, 2)
  for (const [, code] of scripts) assert.doesNotThrow(() => new Function(code))
})

test('the frame allows scripts and nothing that loads or connects', async () => {
  const response = createMockupFrameResponse()
  const policy = response.headers.get('Content-Security-Policy').split('; ')
  for (const rule of ["default-src 'none'", 'img-src data: blob:', "form-action 'none'", 'sandbox allow-scripts', "require-trusted-types-for 'script'"]) {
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

test('a mockup block waits for the view, and a page also names its browser button', () => {
  const render = (text) => renderToStaticMarkup(React.createElement(FencedCodeBlock, { language: 'addom-mockup', text }))
  const small = render('<title>Volume</title><p>x</p>')
  assert.match(small, /aria-label="Volume"/)
  assert.match(small, /<button[^>]*aria-expanded="true"[^>]*>.*Volume.*?<\/button>/)
  assert.match(small, /aria-label="Code"/)
  assert.match(small, /aria-label="Copy code"/)
  assert.match(small, /data-icon="lucide:globe"/)
  assert.match(small, /aria-label="Open in ADDOM’s browser"/)
  assert.match(small, /class="mockup-note"/)
  const page = render('<title>Home</title><meta name="viewport" content="width=1280"><p>x</p>')
  assert.match(page, /class="mockup-note"/)
  assert.match(page, />Open in ADDOM’s browser<\/button>/)
})

test('every mode can load the mockup format', () => {
  for (const mode of ['execute', 'plan', 'thinking']) assert.equal(resolveModeCapability('mockup_guide', mode).allowed, true)
  assert.match(mockupGuide().guide, /```addom-mockup/)
})

test('a mockup gets the project images it names, and nothing else', async (t) => {
  const outside = await fs.mkdtemp(path.join(os.tmpdir(), 'addom-mockup-'))
  t.after(() => fs.rm(outside, { recursive: true, force: true }))
  const root = path.join(outside, 'project')
  await fs.mkdir(path.join(root, 'my art'), { recursive: true })
  await fs.writeFile(path.join(root, 'my art', 'logo.svg'), '<svg/>')
  // These bytes read "srcdoc" in base64, a word the mockup's frame rewrites.
  await fs.writeFile(path.join(root, 'a.png'), Buffer.from('srcdocAA', 'base64'))
  await fs.writeFile(path.join(root, 'notes.txt'), 'private')
  await fs.writeFile(path.join(outside, 'secret.png'), 'secret')
  const embed = (html) => embedMockupFiles(html, root)
  assert.equal(await embed('<img src="project:my%20art/logo.svg">'), `<img src="data:image/svg+xml;base64,${btoa('<svg/>')}">`)
  const picture = await embed("a{background:url(project:a.png)} i.src='project:a.png'")
  assert.equal(picture, "a{background:url(data:image/png;base64,srcdo%63AA)} i.src='data:image/png;base64,srcdo%63AA'")
  assert.deepEqual(Buffer.from(await (await fetch(/url\((.*?)\)/.exec(picture)[1])).arrayBuffer()), Buffer.from('srcdocAA', 'base64'))
  for (const other of ['project:../secret.png', 'project:%2e%2e/secret.png', 'project:notes.txt', 'project:missing.png', 'project:C:/x.png', 'https://example.com/a.png']) {
    assert.equal(await embed(`<img src="${other}">`), `<img src="${other}">`)
  }
})

test('a mockup shows an image of its own chat, and nothing else from the chat', async () => {
  const asked = []
  const chat = {
    threadId: 'thread-1',
    resolveProjectId: (threadId) => (threadId === 'thread-1' ? 'project-1' : ''),
    readAttachment: async (id, scope) => {
      asked.push([id, scope])
      if (id === 'att_1_a-b') return { ok: true, mediaType: 'image/png', base64: 'AAAA', sizeBytes: 3 }
      if (id === 'att_2_pdf') return { ok: true, mediaType: 'application/pdf', base64: 'AAAA', sizeBytes: 3 }
      return { ok: false, error: 'attachment_scope_violation' }
    },
  }
  const html = '<img src="attachment:att_1_a-b"><img src="attachment:att_2_pdf"><img src="attachment:att_3_other">'
  assert.equal(await embedMockupFiles(html, os.tmpdir(), chat), html.replace('attachment:att_1_a-b', 'data:image/png;base64,AAAA'))
  assert.deepEqual(asked[0], ['att_1_a-b', { projectId: 'project-1', threadId: 'thread-1' }])
  assert.equal(await embedMockupFiles(html, os.tmpdir(), { ...chat, threadId: 'gone' }), html)
})

test('a large picture gets a short address wherever it is named; small ones stay as they are', () => {
  const large = `data:image/png;base64,${'A'.repeat(99_996)}%63AA=`
  const small = 'data:image/png;base64,AAAA'
  const placed = []
  const text = `--rock:url(${large});background:url("${large}") var(--x),url(${small})`
  assert.equal(shortenMockupData(text, (type, base64) => { placed.push([type, base64.slice(-5)]); return 'short' }),
    `--rock:url(short);background:url("short") var(--x),url(${small})`)
  assert.deepEqual(placed, [['image/png', 'AcAA=']])
  assert.equal(shortenMockupData(large, () => 'x'), 'x')
  assert.equal(shortenMockupData(large, () => ''), large)
})

test('the frame shortens with the same function', async () => {
  const shell = await createMockupFrameResponse().text()
  const [, code] = /<script>([\s\S]*)<\/script>/.exec(shell)
  assert.doesNotThrow(() => new Function(code))
  assert.ok(code.includes('document.write(shorten(event.data, place))'))
})

test('a mockup opened as a page has its large pictures beside it', async (t) => {
  const parent = await fs.mkdtemp(path.join(os.tmpdir(), 'addom-mockup-'))
  t.after(() => fs.rm(parent, { recursive: true, force: true }))
  const data = Buffer.alloc(90_000, 7)
  const { root, relPath } = await writeMockupPage(`<img src="data:image/png;base64,${data.toString('base64')}">`, parent)
  assert.equal(path.dirname(root), parent)
  assert.equal(await fs.readFile(path.join(root, relPath), 'utf8'), '<img src="1.png">')
  assert.deepEqual(await fs.readFile(path.join(root, '1.png')), data)
})
