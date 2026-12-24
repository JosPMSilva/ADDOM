import test from 'node:test'
import assert from 'node:assert/strict'
import { handleBrowserRoute, withSessionNavigationPolicy } from '../../src/main/tools/browser-tool-policy.mjs'

test('unscoped user link and history requests still refuse blocked main-frame targets', async () => {
  const frame = {}
  const session = { page: { mainFrame: () => frame }, navigationPolicy: null }
  const outcomes = []
  await handleBrowserRoute(session, {
    request: () => ({ isNavigationRequest: () => true, resourceType: () => 'document', frame: () => frame,
      url: () => 'http://169.254.169.254/latest/meta-data' }),
    continue: async () => outcomes.push('continued'),
    abort: async () => outcomes.push('aborted'),
  })
  assert.deepEqual(outcomes, ['aborted'])
})

test('popup top-level navigation cannot bypass blocked-target checks', async () => {
  const frame = { parentFrame: () => null }
  const session = { page: { mainFrame: () => ({}) }, navigationPolicy: null }
  const outcomes = []
  await handleBrowserRoute(session, {
    request: () => ({ isNavigationRequest: () => true, resourceType: () => 'document', frame: () => frame,
      url: () => 'http://169.254.169.254/latest/meta-data' }),
    continue: async () => outcomes.push('continued'),
    abort: async () => outcomes.push('aborted'),
  })
  assert.deepEqual(outcomes, ['aborted'])
})

test('a first load in a new tab, before its frame exists, is still checked and never throws', async () => {
  const session = { page: { mainFrame: () => ({}) }, navigationPolicy: null }
  const frameless = () => { throw new Error('Frame for this navigation request is not available') }
  const route = (url, outcomes) => ({
    request: () => ({ isNavigationRequest: () => true, resourceType: () => 'document', frame: frameless, url: () => url }),
    continue: async () => outcomes.push('continued'),
    abort: async () => outcomes.push('aborted'),
  })
  const blocked = []
  await handleBrowserRoute(session, route('http://169.254.169.254/latest/meta-data', blocked))
  assert.deepEqual(blocked, ['aborted'])
  const local = []
  await handleBrowserRoute(session, route('http://127.0.0.1:4455/tab.html', local))
  assert.deepEqual(local, ['continued'])
})

test('a failing request check fails closed instead of reaching the main process', async () => {
  const outcomes = []
  await handleBrowserRoute({}, {
    request: () => { throw new Error('page closed') },
    continue: async () => outcomes.push('continued'),
    abort: async () => {
      outcomes.push('aborted')
      throw new Error('already handled')
    },
  })
  assert.deepEqual(outcomes, ['aborted'])
})

test('overlapping user and agent navigation cannot replace each other\'s approval policy', async () => {
  const session = { navigationPolicy: null, lastNavigationBlock: null }
  let releaseUser
  const user = withSessionNavigationPolicy(session, { targetClass: 'user_preview' },
    () => new Promise((resolve) => { releaseUser = resolve }))
  await new Promise((resolve) => setImmediate(resolve))
  let agentStarted = false
  const agent = withSessionNavigationPolicy(session, { targetClass: 'private_network' }, async () => {
    agentStarted = true
    assert.equal(session.navigationPolicy.targetClass, 'private_network')
  })
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(agentStarted, false)
  assert.equal(session.navigationPolicy.targetClass, 'user_preview')
  releaseUser()
  await Promise.all([user, agent])
  assert.equal(agentStarted, true)
  assert.equal(session.navigationPolicy, null)
})

const PUBLIC_PAGE = 'http://93.184.216.34/page.html'

function subresourceRoute(pageUrl, url, outcomes, type = 'image') {
  const frame = { page: () => ({ url: () => pageUrl }), parentFrame: () => ({}) }
  return {
    request: () => ({ isNavigationRequest: () => false, resourceType: () => type, frame: () => frame, url: () => url }),
    continue: async () => outcomes.push('continued'),
    abort: async () => outcomes.push('aborted'),
  }
}

test('a public page cannot reach a private or local address with a subresource', async () => {
  const session = { page: { mainFrame: () => ({}) }, navigationPolicy: null }
  for (const type of ['image', 'fetch', 'document', 'script']) {
    const outcomes = []
    await handleBrowserRoute(session, subresourceRoute(PUBLIC_PAGE, 'http://127.0.0.1:4455/admin', outcomes, type))
    assert.deepEqual(outcomes, ['aborted'], type)
  }
  const lan = []
  await handleBrowserRoute(session, subresourceRoute(PUBLIC_PAGE, 'http://192.168.1.1/router', lan))
  assert.deepEqual(lan, ['aborted'])
  assert.equal(session.lastSubresourceBlock.reason, 'public_page_private_request')
  assert.equal(session.lastNavigationBlock ?? null, null, 'a blocked subresource is not the reason a page did not load')
})

test('public-to-public and local-page subresources are unaffected', async () => {
  const session = { page: { mainFrame: () => ({}) }, navigationPolicy: null }
  const publicToPublic = []
  await handleBrowserRoute(session, subresourceRoute(PUBLIC_PAGE, 'http://93.184.216.35/a.png', publicToPublic))
  assert.deepEqual(publicToPublic, ['continued'])
  const localToLocal = []
  await handleBrowserRoute(session, subresourceRoute('http://127.0.0.1:3000/', 'http://127.0.0.1:4455/api', localToLocal, 'fetch'))
  assert.deepEqual(localToLocal, ['continued'])
})

test('a public page cannot redirect or script itself into a private origin', async () => {
  const { allowMainFrameNavigation } = await import('../../src/main/tools/browser-tool-policy.mjs')
  const session = { page: { url: () => PUBLIC_PAGE }, navigationPolicy: null }
  assert.equal(await allowMainFrameNavigation(session, 'http://127.0.0.1:4455/', PUBLIC_PAGE), false)
  assert.equal(session.lastNavigationBlock.reason, 'public_to_private_navigation')
  assert.equal(await allowMainFrameNavigation(session, 'http://93.184.216.35/', PUBLIC_PAGE), true)
  assert.equal(await allowMainFrameNavigation(session, 'http://127.0.0.1:4455/', ''), true)
  assert.equal(await allowMainFrameNavigation(session, 'http://127.0.0.1:4455/', 'http://127.0.0.1:3000/'), true)
})

test('a sign-in redirect may return to a local origin that was opened on purpose, and to no other', async () => {
  const { allowMainFrameNavigation } = await import('../../src/main/tools/browser-tool-policy.mjs')
  const session = { page: { url: () => 'http://127.0.0.1:4455/' }, navigationPolicy: { targetClass: 'user_preview', targetUrl: 'http://127.0.0.1:4455/' }, approvedPrivateOrigins: new Map() }
  assert.equal(await allowMainFrameNavigation(session, 'http://127.0.0.1:4455/login', ''), true)
  assert.ok(session.approvedPrivateOrigins.has('http://127.0.0.1:4455'))
  // The approval expires.
  session.approvedPrivateOrigins.set('http://127.0.0.1:4455', Date.now() - 1)
  session.navigationPolicy = null
  assert.equal(await allowMainFrameNavigation(session, 'http://127.0.0.1:4455/callback', PUBLIC_PAGE), false)
  session.navigationPolicy = { targetClass: 'user_preview', targetUrl: 'http://127.0.0.1:4455/' }
  assert.equal(await allowMainFrameNavigation(session, 'http://127.0.0.1:4455/login', ''), true)
  session.navigationPolicy = null
  assert.equal(await allowMainFrameNavigation(session, 'http://127.0.0.1:4455/callback?code=1', PUBLIC_PAGE), true)
  assert.equal(await allowMainFrameNavigation(session, 'http://127.0.0.1:9999/other', PUBLIC_PAGE), false)
  assert.equal(await allowMainFrameNavigation(session, 'http://192.168.1.1/router', PUBLIC_PAGE), false)
})

test('a refused page-initiated navigation tells the panel', async () => {
  const { allowMainFrameNavigation } = await import('../../src/main/tools/browser-tool-policy.mjs')
  const seen = []
  const session = { page: { url: () => PUBLIC_PAGE }, navigationPolicy: null, onNavigationBlock: (block) => seen.push(block.reason) }
  assert.equal(await allowMainFrameNavigation(session, 'http://127.0.0.1:4455/', PUBLIC_PAGE), false)
  assert.deepEqual(seen, ['public_to_private_navigation'])
})

test('a redirect during an open policy window does not become an approved private origin', async () => {
  const { allowMainFrameNavigation } = await import('../../src/main/tools/browser-tool-policy.mjs')
  const session = { page: { url: () => PUBLIC_PAGE }, navigationPolicy: { targetClass: 'user_preview', targetUrl: 'https://93.184.216.34/' }, approvedPrivateOrigins: new Map() }
  await allowMainFrameNavigation(session, 'http://192.168.1.1/', PUBLIC_PAGE)
  assert.equal(session.approvedPrivateOrigins.size, 0)
  session.navigationPolicy = null
  assert.equal(await allowMainFrameNavigation(session, 'http://192.168.1.1/', PUBLIC_PAGE), false)
})

test('a popup is judged by its opener, whatever the popup reports for itself', async () => {
  const { allowMainFrameNavigation, requestInitiatorUrls } = await import('../../src/main/tools/browser-tool-policy.mjs')
  for (const own of ['', 'about:blank', 'http://192.168.1.1/']) {
    const froms = requestInitiatorUrls(own, PUBLIC_PAGE)
    assert.ok(froms.includes(PUBLIC_PAGE))
    const answers = await Promise.all(froms.map(from => allowMainFrameNavigation({ navigationPolicy: null }, 'http://192.168.1.1/', from)))
    assert.equal(answers.every(Boolean), false, own)
  }
  assert.deepEqual(requestInitiatorUrls('https://own.example/', ''), ['https://own.example/'])
})

test('a popup stays judged by its opener after loading a page, then writing about:blank into itself', async () => {
  const { requestInitiatorUrls } = await import('../../src/main/tools/browser-tool-policy.mjs')
  assert.deepEqual(requestInitiatorUrls('https://own.example/', PUBLIC_PAGE), [PUBLIC_PAGE, 'https://own.example/'])
  assert.deepEqual(requestInitiatorUrls('about:blank', PUBLIC_PAGE), [PUBLIC_PAGE])
  assert.deepEqual(requestInitiatorUrls('', PUBLIC_PAGE), [PUBLIC_PAGE])
})

test('a popup keeps its opener across a blank navigation and drops it only for a real page', async () => {
  const { popupHasOwnPage } = await import('../../src/main/tools/browser-tool-policy.mjs')
  for (const blank of ['', 'about:blank', 'about:srcdoc', 'data:text/html,x', undefined]) assert.equal(popupHasOwnPage(blank), false, String(blank))
  for (const real of ['https://a.example/', 'http://127.0.0.1:3000/', 'file:///tmp/x.html']) assert.equal(popupHasOwnPage(real), true, real)
})

test('a popup opened by a blank popup is still judged by the public page above it', async () => {
  const { allowMainFrameNavigation, openerChainUrls, requestInitiatorUrls } = await import('../../src/main/tools/browser-tool-policy.mjs')
  // P (public) opens A (blank), and P scripts A into opening B: B's own opener reports about:blank.
  const pages = { P: PUBLIC_PAGE, A: 'about:blank', B: '' }
  const openers = new Map()
  openers.set('A', { urls: [PUBLIC_PAGE], openerId: 'P', currentUrl: () => pages.P })
  openers.set('B', { urls: ['about:blank', ...openerChainUrls(openers, 'A')], openerId: 'A', currentUrl: () => pages.A })
  // A closes before B asks: the chain B recorded when it opened still reaches P.
  openers.delete('A')
  const froms = requestInitiatorUrls(pages.B, openerChainUrls(openers, 'B'))
  assert.deepEqual(froms, [PUBLIC_PAGE])
  const answers = await Promise.all(froms.map(from => allowMainFrameNavigation({ navigationPolicy: null }, 'http://192.168.1.1/', from)))
  assert.equal(answers.every(Boolean), false)
})

test('an opener that navigates after opening a popup is judged at both addresses', async () => {
  const { openerChainUrls, requestInitiatorUrls } = await import('../../src/main/tools/browser-tool-policy.mjs')
  let now = 'http://127.0.0.1:3000/'
  const openers = new Map([['popup', { urls: ['http://127.0.0.1:3000/'], openerId: 'opener', currentUrl: () => now }]])
  now = PUBLIC_PAGE
  assert.deepEqual(requestInitiatorUrls('about:blank', openerChainUrls(openers, 'popup')), ['http://127.0.0.1:3000/', PUBLIC_PAGE])
  assert.deepEqual(requestInitiatorUrls('https://own.example/', ['about:blank']), ['about:blank', 'https://own.example/'])
})
