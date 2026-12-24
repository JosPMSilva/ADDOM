import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { browserDocumentIdentity } from '../../src/main/tools/browser-tool-origin-binding.mjs'
import { hiddenFieldNote, holdFileWindows, takeFileWindowNote } from '../../src/main/tools/browser-file-window.mjs'
import { createBrowserActionHandlers } from '../../src/main/tools/browser-tool-actions.mjs'
import { normalizeBrowserElementSummary } from '../../src/main/tools/browser-tool-inspect.mjs'
import { chromium } from 'playwright-core'
import { testChromiumPath, testChromiumSkip } from '../helpers/test-chromium.mjs'
import { MAX_INLINE_UPLOAD_BYTES, resolveBrowserUploadFile } from '../../src/main/tools/browser-tool-upload.mjs'
import { executeApprovedToolStep } from '../../src/main/chat/chat-stream-tool-execution.mjs'
import { resolveToolApprovalPromptDecision } from '../../src/main/chat/tool-approval-rules.mjs'
import { buildRiskyActionSessionCandidate, clearRiskyActionSessionState, recordApprovedRiskyActionSession } from '../../src/main/chat/risky-action-session-state.mjs'

async function fixture(run) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'addom-browser-upload-'))
  const projectRoot = path.join(dir, 'project')
  await fs.mkdir(projectRoot)
  await fs.writeFile(path.join(projectRoot, 'fixture.txt'), 'public fixture')
  await fs.writeFile(path.join(dir, 'private.txt'), 'outside project')
  try { await run(projectRoot, dir) } finally { await fs.rm(dir, { recursive: true, force: true }) }
}

function handlers(page, extra = {}, timeoutMs = 50) {
  return createBrowserActionHandlers({
    constants: { ELEMENT_TIMEOUT_MS: timeoutMs },
    ensureSessionPage: async () => ({ page }),
    refreshSessionTarget: async () => {},
    assertBrowserRuntimeAllowed: async () => ({ targetOrigin: new URL(page.url()).origin }),
    ...extra,
  })
}

async function receipt(projectRoot, page = null) {
  return {
    ...await resolveBrowserUploadFile(projectRoot, { path: 'fixture.txt', selector: '#file' }),
    targetOrigin: 'https://example.test',
    ...(page ? { documentIdentity: await browserDocumentIdentity(page) } : {}),
  }
}

test('upload_file attaches a project file through the active runtime file input', async () => {
  await fixture(async (projectRoot) => {
    const calls = []
    const page = { url: () => 'https://example.test/import', evaluate: async () => 11, $$: async (selector) => [{ setInputFiles: async (...args) => calls.push([selector, ...args]) }] }
    const result = await handlers(page).upload_file(projectRoot, { selector: '#file', path: 'fixture.txt' }, { browserFileUploadApproval: await receipt(projectRoot, page) })
    assert.equal(calls.length, 1)
    assert.equal(calls[0][0], '#file')
    assert.equal(calls[0][1].name, 'fixture.txt')
    assert.equal(calls[0][1].buffer.toString(), 'public fixture')
    assert.match(result, /fixture.txt/)
    assert.match(result, /https:\/\/example.test/)
  })
})

test('upload_file refuses missing approval, changed destination, and a different file or selector', async () => {
  await fixture(async (projectRoot) => {
    let uploads = 0
    const page = { url: () => 'https://example.test/import', $$: async () => [{ setInputFiles: async () => { uploads += 1 } }] }
    const action = handlers(page).upload_file
    const approvedFile = await receipt(projectRoot)
    for (const approved of [undefined, { ...approvedFile, targetOrigin: 'https://other.test' }, { ...approvedFile, absolutePath: 'other.txt' }, { ...approvedFile, selector: '#other' }]) {
      await assert.rejects(() => action(projectRoot, { selector: '#file', path: 'fixture.txt' }, { browserFileUploadApproval: approved }), /approval|approved/i)
    }
    assert.equal(uploads, 0)
  })
})

test('upload_file refuses outside files, symlink escapes, directories, and missing files', async () => {
  await fixture(async (projectRoot, dir) => {
    let uploads = 0
    const page = { url: () => 'https://example.test/import', $$: async () => [{ setInputFiles: async () => { uploads += 1 } }] }
    const action = handlers(page).upload_file
    const approvedFile = await receipt(projectRoot)
    for (const filePath of ['../private.txt', path.join(dir, 'private.txt'), '.', 'missing.txt']) {
      await assert.rejects(() => action(projectRoot, { selector: '#file', path: filePath }, { browserFileUploadApproval: approvedFile, fileSystemHostFullAccess: true }), /project root|regular file|File not found/i)
    }
    await fs.symlink(dir, path.join(projectRoot, 'escape'), process.platform === 'win32' ? 'junction' : 'dir')
    await assert.rejects(() => action(projectRoot, { selector: '#file', path: 'escape/private.txt' }, { browserFileUploadApproval: approvedFile }), /symlink|project root/i)
    assert.equal(uploads, 0)
  })
})

test('upload_file refuses destination drift during runtime revalidation', async () => {
  await fixture(async (projectRoot) => {
    let currentUrl = 'https://example.test/import'
    let uploads = 0
    const page = { url: () => currentUrl, $$: async () => [{ setInputFiles: async () => { uploads += 1 } }] }
    const approvedFile = await receipt(projectRoot)
    const action = handlers(page, { assertBrowserRuntimeAllowed: async () => {
      currentUrl = 'https://other.test/import'
      return { targetOrigin: 'https://example.test' }
    } }).upload_file
    await assert.rejects(() => action(projectRoot, { selector: '#file', path: 'fixture.txt' }, { browserFileUploadApproval: approvedFile }), /approval|approved/i)
    assert.equal(uploads, 0)
  })
})

test('upload_file refuses changed file contents and navigation while locating the input', async () => {
  await fixture(async (projectRoot) => {
    let currentUrl = 'https://example.test/import'
    let uploads = 0
    const approvedFile = await receipt(projectRoot)
    const page = { url: () => currentUrl, $$: async () => {
      currentUrl = 'https://other.test/import'
      return [{ setInputFiles: async () => { uploads += 1 } }]
    } }
    await assert.rejects(() => handlers(page).upload_file(projectRoot, { selector: '#file', path: 'fixture.txt' }, { browserFileUploadApproval: approvedFile }), /approval|approved/i)
    currentUrl = 'https://example.test/import'
    await fs.writeFile(path.join(projectRoot, 'fixture.txt'), 'changed file after approval')
    await assert.rejects(() => handlers(page).upload_file(projectRoot, { selector: '#file', path: 'fixture.txt' }, { browserFileUploadApproval: approvedFile }), /approval|approved/i)
    assert.equal(uploads, 0)
  })
})

test('inspection suggests upload_file for file inputs instead of type', () => {
  const input = normalizeBrowserElementSummary({ tag: 'input', attributes: { type: 'file' } })
  assert.deepEqual(input.suggestedActions, ['upload_file'])
})

test('approved execution forwards the upload receipt to the native executor', async () => {
  const approvedFile = Object.freeze({ absolutePath: 'fixture.txt', realPath: 'fixture.txt', selector: '#file', size: 1, modifiedAtMs: 1, targetOrigin: 'https://example.test' })
  const result = await executeApprovedToolStep({
    tc: { name: 'browser_action' },
    toolInput: { action: 'upload_file', path: 'fixture.txt', selector: '#file' },
    browserFileUploadApproval: approvedFile,
    loop: { abortController: new AbortController(), cancelled: false },
    helpers: {
      isOpenAILocalRuntimeToolName: () => false,
      executeTool: async (_project, _name, _input, options) => {
        assert.equal(options.browserFileUploadApproval, approvedFile)
        return { result: 'selected' }
      },
      resolveToolWriteArtifactMeta: async () => null,
      isAbortError: () => false,
    },
  })
  assert.equal(result.isError, false)
})

test('upload approvals cannot be reused from remembered sessions and network denial wins', () => {
  const policy = { type: 'browser_action_policy_v1', action: 'upload_file', approvalClass: 'browser_file_upload', targetClass: 'public_network', targetOrigin: 'https://example.test', policyDecision: 'prompt' }
  const projectFolder = process.cwd()
  clearRiskyActionSessionState()
  try {
    recordApprovedRiskyActionSession(buildRiskyActionSessionCandidate({ toolName: 'browser_action', projectFolder, approvalPolicy: policy }))
    for (const permissionMode of ['ask', 'autonomy']) {
      assert.equal(resolveToolApprovalPromptDecision({ toolName: 'browser_action', projectFolder, permissionMode, approvalPolicy: policy }).action, 'prompt')
    }
    assert.equal(resolveToolApprovalPromptDecision({ toolName: 'browser_action', projectFolder, permissionMode: 'full_access', approvalPolicy: policy }).action, 'approve')
    for (const permissionMode of ['ask', 'autonomy', 'full_access']) {
      assert.equal(resolveToolApprovalPromptDecision({ toolName: 'browser_action', projectFolder, permissionMode, approvalPolicy: policy, networkApprovalState: { networkDeniedForTurn: true } }).action, 'deny')
      assert.equal(resolveToolApprovalPromptDecision({ toolName: 'browser_action', projectFolder, permissionMode, approvalPolicy: { ...policy, policyDecision: 'deny' } }).action, 'deny')
    }
  } finally { clearRiskyActionSessionState() }
})

test('upload_file refuses a same-size rewrite whose mtime was restored', async () => {
  await fixture(async (projectRoot) => {
    const file = path.join(projectRoot, 'fixture.txt')
    const fixed = new Date(1_700_000_000_000)
    await fs.utimes(file, fixed, fixed)
    const approvedFile = await receipt(projectRoot)
    const before = await fs.stat(file)
    await fs.writeFile(file, 'X'.repeat(before.size))
    await fs.utimes(file, fixed, fixed)
    const after = await fs.stat(file)
    assert.equal(after.size, approvedFile.size)
    assert.equal(after.mtimeMs, approvedFile.modifiedAtMs)
    let uploads = 0
    const page = { url: () => 'https://example.test/import', $$: async () => [{ setInputFiles: async () => { uploads += 1 } }] }
    await assert.rejects(() => handlers(page).upload_file(projectRoot, { selector: '#file', path: 'fixture.txt' }, { browserFileUploadApproval: approvedFile }), /approval|approved|changed/i)
    assert.equal(uploads, 0)
  })
})

test('an upload receipt that names no tab is refused while a page is open', async () => {
  await fixture(async (projectRoot) => {
    const calls = []
    const page = { url: () => 'https://example.test/import', evaluate: async () => 11, $$: async () => [{ setInputFiles: async (...args) => calls.push(args) }] }
    const nameless = await receipt(projectRoot)
    await assert.rejects(
      () => handlers(page).upload_file(projectRoot, { selector: '#file', path: 'fixture.txt' }, { browserFileUploadApproval: nameless }),
      /does not name the browser tab/,
    )
    assert.equal(calls.length, 0)
  })
})

test('the page gets a large file only once it is checked, and cannot read an edit made later', { skip: testChromiumSkip }, async (t) => {
  await fixture(async (projectRoot) => {
    const file = path.join(projectRoot, 'large.zip')
    await fs.writeFile(file, Buffer.alloc(MAX_INLINE_UPLOAD_BYTES + 1))
    const browser = await chromium.launch({ executablePath: testChromiumPath, headless: true })
    t.after(() => browser.close())
    const page = await browser.newPage()
    await page.route('**/*', (route) => route.fulfill({ contentType: 'text/html', body: '<input type="file" id="file">' }))
    await page.goto('https://example.test/import')
    await page.evaluate(() => {
      window.seen = []
      document.addEventListener('change', (event) => window.seen.push(event.target.files[0]?.size), true)
    })
    const input = { selector: '#file', path: 'large.zip' }
    const approve = async () => ({ ...await resolveBrowserUploadFile(projectRoot, input), targetOrigin: 'https://example.test', documentIdentity: await browserDocumentIdentity(page) })
    const read = () => page.evaluate(() => document.getElementById('file').files[0].slice(-1).arrayBuffer().then((part) => part.byteLength, (error) => error.name))

    // Edited after the first comparison, while the file is being attached.
    const real = page.$$.bind(page)
    page.$$ = async (...args) => { const found = await real(...args); await fs.appendFile(file, 'edit'); return found }
    await assert.rejects(handlers(page, {}, 10_000).upload_file(projectRoot, input, { browserFileUploadApproval: await approve() }), /changed after approval/)
    assert.deepEqual(await page.evaluate(() => window.seen), [])

    page.$$ = real
    await handlers(page, {}, 10_000).upload_file(projectRoot, input, { browserFileUploadApproval: await approve() })
    assert.deepEqual([await page.evaluate(() => window.seen), await read()], [[MAX_INLINE_UPLOAD_BYTES + 5], 1])
    await fs.appendFile(file, 'later')
    assert.equal(await read(), 'NotReadableError')
  })
})

test('a file put in a hidden field says so when the page shows another field', async () => {
  // Runs the page's own checks against stand-in elements.
  const field = (id, visible) => {
    const node = { id, checkVisibility: () => visible, getAttribute: () => null }
    return { evaluate: async (read) => read(node) }
  }
  const hidden = field('stored', false), shown = field('dialog', true)
  const note = async (target, fields) => await hiddenFieldNote({ $$: async () => fields }, target)
  assert.match(await note(hidden, [hidden, shown]), /This field is hidden, and the page shows another: #dialog\. .*use upload_file with path and no selector/)
  assert.equal(await note(shown, [hidden, shown]), '')
  assert.equal(await note(hidden, [hidden]), '', 'a hidden field behind a button is how most pages upload')
})

test('a file window an agent opens stays closed, and upload_file without a selector fills its field', async () => {
  await fixture(async (projectRoot) => {
    const attached = []
    let fields = []
    const field = (name) => ({ evaluate: async () => `#${name}`, setInputFiles: async () => { attached.push(name) }, dispose: async () => {} })
    const page = Object.assign(new EventEmitter(), {
      url: () => 'https://example.test/import', evaluate: async () => 11, $$: async () => fields,
    })
    const ask = (frameUrl) => page.emit('filechooser', { element: () => ({
      ownerFrame: async () => ({ url: () => frameUrl }),
      setInputFiles: async (file) => { attached.push(file.name) },
      dispose: async () => {},
    }) })
    const input = { path: 'fixture.txt' }
    const approve = async () => ({
      ...await resolveBrowserUploadFile(projectRoot, input),
      targetOrigin: 'https://example.test',
      documentIdentity: await browserDocumentIdentity(page),
    })
    const upload = async () => await handlers(page, {}, 10_000).upload_file(projectRoot, input, { browserFileUploadApproval: await approve() })

    await assert.rejects(upload(), /no file field and is not asking/)
    await holdFileWindows([page], async () => { ask('https://example.test/import') })
    assert.match(takeFileWindowNote(page), /upload_file with path and no selector/)
    assert.equal(takeFileWindowNote(page), '', 'told once')
    await upload()
    assert.deepEqual(attached, ['fixture.txt'])
    await assert.rejects(upload(), /no file field and is not asking/, 'one answer per question')

    fields = [field('only field')]
    await upload()
    assert.equal(attached.pop(), 'only field')
    fields = [field('first'), field('second')]
    await assert.rejects(upload(), /2 file fields fit: #first; #second/)
    input.selector = 'input[type="file"]'
    await assert.rejects(upload(), /2 file fields fit: #first; #second/, 'a selector that fits several fields is not a choice')
    await holdFileWindows([page], async () => { ask('https://example.test/import') })
    await upload()
    assert.equal(attached.pop(), 'fixture.txt', 'the field the page asked to fill')
    delete input.selector
    fields = []

    await holdFileWindows([page], async () => { ask('https://ads.test/frame') })
    await assert.rejects(upload(), /Another site inside this page/)
    assert.deepEqual(attached, ['fixture.txt'])
    await new Promise((resolve) => setTimeout(resolve, 1100))
    assert.equal(page.listenerCount('filechooser'), 0, "the user's own clicks open the window again")
  })
})
