import test from 'node:test'
import { browserDocumentIdentity } from '../../src/main/tools/browser-tool-origin-binding.mjs'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { configureBrowserContextHost, runBrowserContextEffect } from '../../src/main/tools/browser-context-host.mjs'
import { recordBrowserAction } from '../../src/main/tools/browser-action-evidence.mjs'
import { createBrowserActionHandlers } from '../../src/main/tools/browser-tool-actions.mjs'
import { resolveBrowserUploadFile } from '../../src/main/tools/browser-tool-upload.mjs'

function fixture() {
  const page = { url: () => 'https://shop.example/catalog', isClosed: () => false }
  const cdp = new EventEmitter()
  cdp.send = async method => method === 'Page.getFrameTree' ? { frameTree: { frame: { id: 'main' } } } : {}
  cdp.detach = async () => {}
  const session = { key: 'chat', page, context: { newCDPSession: async () => cdp } }, facts = []
  configureBrowserContextHost({ captureAction: ({ action, target, actor }) => effect => recordBrowserAction({
    session, tabId: 1, sourceTurnId: 'turn', action, target, actor, urlBefore: page.url(),
    persist: async fact => { facts.push(fact) },
  }, effect) })
  return { page, session, cdp, facts }
}
test.afterEach(() => configureBrowserContextHost(null))

test('approved upload records only the relative project file and preserves a dispatched timeout as unknown', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'addom-upload-evidence-'))
  try {
    await fs.writeFile(path.join(root, 'public.txt'), 'do not record contents')
    const f = fixture(), uploads = []
    let timeout = false
    f.page.$$ = async () => [{ setInputFiles: async payload => {
      uploads.push(payload)
      if (timeout) throw new Error('Timeout after dispatch')
    } }]
    const action = createBrowserActionHandlers({ constants: { ELEMENT_TIMEOUT_MS: 50 },
      ensureSessionPage: async () => f.session, refreshSessionTarget: async () => {},
      assertBrowserRuntimeAllowed: async () => ({ targetOrigin: 'https://shop.example' }),
    }).upload_file
    const input = { selector: '#file', path: 'public.txt' }
    const options = { turnId: 'turn', browserFileUploadApproval: {
      ...await resolveBrowserUploadFile(root, input), targetOrigin: 'https://shop.example',
      documentIdentity: await browserDocumentIdentity(f.page),
    } }
    await action(root, input, options)
    assert.equal(f.facts.length, 3)
    assert.equal(f.facts.at(-1).payload.outcome, 'completed')
    assert.deepEqual(f.facts.at(-1).payload.target, { kind: 'project_file', path: 'public.txt' })
    assert.ok(!JSON.stringify(f.facts).includes(root))
    assert.ok(!JSON.stringify(f.facts).includes('do not record contents'))
    timeout = true
    await assert.rejects(action(root, input, options), /Timeout/i)
    assert.equal(uploads.length, 2)
    assert.equal(f.facts.at(-1).payload.outcome, 'unknown')
    assert.equal(f.facts.at(-1).payload.phase, 'settled')
  } finally { await fs.rm(root, { recursive: true, force: true }) }
})

test('a same-origin main-frame navigation request is retained even before the URL changes; subframes do not count', async () => {
  const f = fixture()
  for (const frameId of ['main', 'child']) {
    await runBrowserContextEffect({ session: f.session, action: 'click', target: { kind: 'none' } }, async () => {
      f.cdp.emit('Page.frameRequestedNavigation', { frameId, reason: 'anchorClick', url: 'https://shop.example/page2' })
    })
  }
  const settled = f.facts.filter(fact => fact.payload.phase === 'settled')
  assert.equal(settled[0].payload.effects.navigation, true)
  assert.equal(settled[1].payload.effects.navigation, false)
})

test('an evidence refusal prevents assistant effects and user uploads with a plain pre-dispatch error', async () => {
  for (const [actor, action] of [['user', 'upload_file'], ['assistant', 'new_tab']]) {
    for (const failure of ['identity', 'storage']) {
      configureBrowserContextHost({ captureAction() {
        if (failure === 'identity') throw new Error('Invalid epoch internal detail')
        return async () => { throw new Error('SQLite internal path') }
      } })
      let effects = 0
      await assert.rejects(runBrowserContextEffect({ session: { page: {} }, options: { actor },
        action, target: { kind: 'none' } }, async () => { effects++ }), error => {
        assert.equal(error.code, 'browser_evidence_unavailable')
        assert.equal(error.message, "Couldn't record this browser action, so nothing was changed. Try again.")
        return true
      })
      assert.equal(effects, 0)
    }
  }
})
