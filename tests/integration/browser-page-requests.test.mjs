import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createBrowserPageRequests } from '../../src/main/tools/browser-page-requests.mjs'
import { browserActionInputError, browserPoint } from '../../src/main/tools/browser-element-approval.mjs'
import { decideBrowserActionApproval } from '../../src/main/tools/browser-tool-approval-decision.mjs'
import { requestedPageAnswer, savedPdfDownload } from '../../src/main/tools/browser-tool-requests.mjs'
import { resolveToolApprovalPromptDecision } from '../../src/main/chat/tool-approval-rules.mjs'
import { resolveApprovalGrantOptions } from '../../src/main/chat/approval-grants.mjs'
import { normalizeBrowserPreviewState, shortFileName } from '../../src/renderer/components/chat/browser-preview-view-model.mjs'
import { resolveBrowserActionLabelParts } from '../../src/renderer/components/chat/browser-action-labels.mjs'

function setup(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-requests-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const folders = { held: path.join(root, 'held'), downloads: path.join(root, 'downloads') }
  for (const folder of Object.values(folders)) fs.mkdirSync(folder)
  const requests = createBrowserPageRequests({ holdFolder: () => folders.held, downloadsFolder: () => folders.downloads })
  return { requests, folders }
}

function fakeItem(name = 'a.txt') {
  const item = new EventEmitter()
  item.calls = []
  Object.assign(item, {
    getFilename: () => name, getURL: () => 'blob:https://site.example/1', getTotalBytes: () => 4, getReceivedBytes: () => 4,
    setSavePath: (value) => { item.savePath = value }, pause: () => item.calls.push('pause'), resume: () => item.calls.push('resume'),
    cancel: () => { item.calls.push('cancel'); item.emit('done', {}, 'cancelled') },
    arrive: () => { fs.writeFileSync(item.savePath, 'data'); item.emit('done', {}, 'completed') },
  })
  return item
}

test('a page with unsaved changes asks once, even while it is being left', (t) => {
  const { requests } = setup(t)
  const replies = []
  const ask = () => requests.ask({ pageId: 1, type: 'leave', reply: (value) => { replies.push(value.accept); return value.accept } })
  requests.leave(1)
  const question = ask()
  assert.equal(question.type, 'leave')
  assert.equal(ask(), null, 'a second try to leave does not ask twice')
  requests.answer(question.id, { accept: true })
  assert.deepEqual(replies, [false, true])
  assert.equal(question.accepted && question.goesOn, true)
})

test('a page being left gets No at once, until it arrives somewhere', (t) => {
  const { requests } = setup(t)
  const replies = []
  const ask = () => requests.ask({ pageId: 1, type: 'confirm', message: 'Sure?', reply: (value) => replies.push(value.accept) })
  ask()
  assert.deepEqual(replies, [])
  requests.leave(1)
  ask()
  assert.deepEqual(replies, [false, false])
  requests.arrive(1)
  const question = ask()
  requests.answer(question.id, { accept: true })
  assert.deepEqual(replies, [false, false, true])
  assert.equal(requests.answer(question.id, { accept: false }), null, 'the first answer stands')
})

test('a prompt accepted without text answers what the page suggested', (t) => {
  const { requests } = setup(t)
  let reply
  const question = requests.ask({ pageId: 1, type: 'prompt', message: 'Name?', value: 'Ana', reply: (value) => { reply = value } })
  requests.answer(question.id, { accept: true })
  assert.deepEqual(reply, { accept: true, text: 'Ana' })
})

test('a download that arrives before the answer waits in the private folder', async (t) => {
  const { requests, folders } = setup(t)
  const item = fakeItem('..\\..\\evil.txt')
  assert.equal(requests.hold(item), true)
  item.arrive()
  await new Promise((resolve) => setImmediate(resolve))
  const [entry] = requests.downloads()
  assert.equal(entry.name, 'evil.txt', 'a name cannot point outside the folder')
  assert.equal(entry.site, 'site.example')
  assert.deepEqual(fs.readdirSync(folders.downloads), [])
  requests.answerDownload(entry.id, { accept: true })
  await requests.until(() => entry.state === 'saved', 2000)
  assert.deepEqual(fs.readdirSync(folders.downloads), ['evil.txt'])
  assert.deepEqual(fs.readdirSync(folders.held), [])
})

test('a page cannot pile up downloads, and closing the browser drops the waiting ones', (t) => {
  const { requests } = setup(t)
  const items = Array.from({ length: 11 }, () => fakeItem())
  assert.deepEqual(items.map((item) => requests.hold(item)), [...Array(10).fill(true), false])
  requests.dispose()
  assert.ok(items.slice(0, 10).every((item) => item.calls.includes('cancel')))
  assert.equal(requests.hold(fakeItem()), false)
  let reply
  requests.ask({ pageId: 1, type: 'confirm', reply: (value) => { reply = value } })
  assert.equal(reply.accept, false)
})

test('mouse actions take a selector or a point, and a drag needs both ends', () => {
  for (const action of ['click', 'double_click', 'right_click']) {
    assert.match(browserActionInputError({ action }), /selector, or x and y, is required/)
    assert.equal(browserActionInputError({ action, x: 1, y: 2 }), '')
  }
  assert.match(browserActionInputError({ action: 'drag', x: 1, y: 2 }), /to_selector, or to_x and to_y/)
  assert.equal(browserActionInputError({ action: 'drag', selector: '#a', to_x: 1, to_y: 2 }), '')
  assert.equal(browserPoint({ selector: '#a', x: 0, y: 0 }), null, 'a selector wins over filler coordinates')
})

test('saving a download asks each time outside Full access; answering a question follows page actions', () => {
  const policy = { type: 'browser_action_policy_v1', action: 'answer_download', approvalClass: 'browser_download', policyDecision: 'prompt', targetClass: 'public_network', targetOrigin: 'https://site.example' }
  const decide = (permissionMode, approvalPolicy = policy) => resolveToolApprovalPromptDecision({ toolName: 'browser_action', projectFolder: '/p', approvalPolicy, permissionMode, toolInput: { action: approvalPolicy.action } }).action
  assert.deepEqual(['ask', 'autonomy', 'full_access'].map((mode) => decide(mode)), ['prompt', 'prompt', 'approve'])
  const scope = (approvalPolicy) => JSON.stringify(resolveApprovalGrantOptions({ toolName: 'browser_action', policy: approvalPolicy, projectFolder: '/p' }))
  const click = scope({ ...policy, action: 'click', approvalClass: 'browser_public_network' })
  assert.equal(scope({ ...policy, action: 'answer_dialog', approvalClass: 'browser_public_network' }), click)
  assert.equal(scope({ ...policy, action: 'drag', approvalClass: 'browser_public_network' }), click)
  assert.notEqual(scope(policy), click, 'a turn grant for page actions does not cover downloads')
})

test('the panel state keeps only well-formed questions and downloads', () => {
  const state = normalizeBrowserPreviewState({ threadId: 'a', question: { id: 1, type: 'odd', message: 'Hi' }, downloads: [{ id: 2, name: 'a.txt', state: 'waiting', total: -1 }, { id: 3, state: 'refused' }, null] })
  assert.deepEqual(state.question, { id: 1, type: 'alert', message: 'Hi', value: '', site: '', focused: false })
  assert.deepEqual(state.downloads, [{ id: 2, name: 'a.txt', site: '', state: 'waiting', total: 0, received: 0, savedAt: 0 }])
})

test('a shortened file name keeps its ending', () => {
  assert.equal(shortFileName('notes.txt'), 'notes.txt')
  const short = shortFileName(`${'invoice'.repeat(20)}.pdf.exe`)
  assert.equal(short.length, 44)
  assert.match(short, /\.pdf\.exe$/)
})

test('a click at a point is named by the point', () => {
  assert.equal(resolveBrowserActionLabelParts({ toolInput: { action: 'click', x: 320.4, y: 200 }, state: 'completed' }).label, 'Clicked (320, 200)')
})

test('a saved PDF opens by its path, and nothing else outside the project does', () => {
  const folder = path.resolve('downloads')
  const entries = [
    { id: 1, state: 'saved', path: path.join(folder, 'form.pdf') },
    { id: 2, state: 'saving', path: '' },
    { id: 3, state: 'saved', path: path.join(folder, 'page.html') },
  ]
  const session = { native: { requests: { downloads: () => entries } } }
  assert.equal(savedPdfDownload(session, path.join(folder, 'other', '..', 'form.pdf'))?.id, 1)
  for (const refused of ['form.pdf', path.join(folder, 'page.html'), path.join(folder, 'private.pdf'), folder, '']) assert.equal(savedPdfDownload(session, refused), null, refused)
  assert.equal(savedPdfDownload(null, path.join(folder, 'form.pdf')), null)
})

test('a download the user already saved counts as answered, without asking again', async () => {
  const answer = (entries) => () => requestedPageAnswer({ native: { requests: { downloads: () => entries } } }, { action: 'answer_download', accept: true })
  const saved = path.resolve('downloads', 'form.pdf')
  const pageRequest = answer([{ id: 3, state: 'saved', name: 'form.pdf', path: saved }])()
  assert.equal(pageRequest.savedTo, saved)
  const decide = async (request) => (await decideBrowserActionApproval({ action: 'answer_download', pageRequest: request })).policyDecision
  assert.equal(await decide(pageRequest), 'approve')
  assert.equal(await decide({ ...pageRequest, savedTo: undefined }), 'prompt')
  assert.throws(answer([]), /the user may have answered it already/)
})
