import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-history-replay-'))
process.env.ADDOM_USER_DATA_PATH = home
const { closeDb } = await import('../../src/main/memory/db.mjs')
const { registerProject } = await import('../../src/main/workspace/workspace-store.mjs')
const { buildToolResultMessage } = await import('../../src/main/api-clients/ai-provider.mjs')
const { archiveToolCapture } = await import('../../src/main/chat/continuity/context-source-archives.mjs')
const { snapshotModelToolMessage } = await import('../../src/main/chat/persisted-tool-history.mjs')
const { hydrateHistoryAttachmentsForModel } = await import('../../src/main/chat/chat-attachment-parts.mjs')
const { createBrowserContextWiring } = await import('../../src/main/tools/browser-context-wiring.mjs')
const { deleteBrowserSnapshots, loadBrowserSnapshots, saveBrowserSnapshots } = await import('../../src/main/tools/browser-snapshot-store.mjs')

test.after(() => { closeDb(); fs.rmSync(home, { recursive: true, force: true }) })

const projectRoot = path.join(home, 'project')
fs.mkdirSync(projectRoot)
const { activeThread: thread } = registerProject(projectRoot)
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
const route = { providerId: 'openai', model: 'gpt-6-luna' }

async function screenshotResult() {
  const toolResultMedia = { type: 'image', data: PNG, mediaType: 'image/png' }
  const facts = await archiveToolCapture({ projectRoot, threadId: thread.id, turnId: 'turn_1', raw: { toolResultMedia } })
  const archivedSources = facts.filter((fact) => fact.type === 'source_archive').map((fact) => fact.payload)
  assert.equal(archivedSources.length, 1)
  return buildToolResultMessage('call_1', 'browser_action', 'Screenshot captured.\nPage: Notes', false, { archivedSources, toolResultMedia })
}

test('a later turn sends a screenshot result again exactly as it was first sent', async () => {
  const sent = await screenshotResult()
  const { message: saved } = snapshotModelToolMessage(sent, route)
  assert.ok(!JSON.stringify(saved).includes(PNG), 'the history itself holds no image bytes')
  const [again] = await hydrateHistoryAttachmentsForModel([saved])
  assert.deepEqual(again.content[0].output, sent.content[0].output)
})

test('a result whose image is gone stays as its saved text', async () => {
  const { message } = snapshotModelToolMessage(await screenshotResult(), route)
  const lost = JSON.parse(JSON.stringify(message).replaceAll(message.content[0].archivedSources[0].attachmentId, 'att_missing'))
  assert.deepEqual(await hydrateHistoryAttachmentsForModel([lost]), [lost])
})

test('after a restart the browser snapshots are back in the places they were sent in', () => {
  let open = true
  const session = { tabEpoch: '00000000-0000-4000-8000-000000000007' }
  const start = () => createBrowserContextWiring({ appendEvent: async () => {}, snapshotStore: { load: loadBrowserSnapshots, save: saveBrowserSnapshots }, host: {
    getBrowserToolSession: () => (open ? session : null), getBrowserTabEpoch: () => session.tabEpoch,
    listSessionTabs: () => [{ id: 1, title: 'Notes', url: 'http://localhost:5173/', active: true }], tabIdOf: () => 1, notePageSource() {},
  } })
  const ask = (turnId, content) => ({ role: 'user', content, addomHistory: { turnId } })
  const history = [{ role: 'system', content: 'Runtime' }, ask('turn_1', 'Open the page'), { role: 'assistant', content: 'Done.' }]
  const before = start().prepareDispatch({ threadId: thread.id, turnId: 'turn_1', messages: history })
  assert.equal(before.length, history.length + 1)
  open = false
  const after = start().prepareDispatch({ threadId: thread.id, turnId: 'turn_2', messages: [...history, ask('turn_2', 'Thanks')] })
  assert.deepEqual(after.slice(0, before.length), before)
  assert.equal(deleteBrowserSnapshots([thread.id]), 1)
  assert.deepEqual(loadBrowserSnapshots(thread.id), [])
})

test('a snapshot store that fails never stops a request', () => {
  const fail = () => { throw new Error('disk') }
  const wiring = createBrowserContextWiring({ appendEvent: async () => {}, snapshotStore: { load: fail, save: fail }, host: {
    getBrowserToolSession: () => null, getBrowserTabEpoch: () => '', listSessionTabs: () => [], tabIdOf: () => 1, notePageSource() {},
  } })
  const messages = [{ role: 'user', content: 'Hello', addomHistory: { turnId: 'turn_1' } }]
  assert.deepEqual(wiring.prepareDispatch({ threadId: 'other', turnId: 'turn_1', messages }), messages)
})
