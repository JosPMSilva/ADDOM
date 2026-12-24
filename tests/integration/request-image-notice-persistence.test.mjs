import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-image-notice-'))
process.env.ADDOM_USER_DATA_PATH = path.join(fixture, 'profile')
const { registerProject, createThread, listTimeline } = await import('../../src/main/workspace/workspace-store.mjs')
const { createChatStreamDelivery } = await import('../../src/main/ipc-handlers/chat-stream-handler-helpers.mjs')
const { closeDb } = await import('../../src/main/memory/db.mjs')
after(async () => { await closeViteSsrLoader(); closeDb(); fs.rmSync(fixture, { recursive: true, force: true }) })

test('resize summaries persist before delivery and survive hydration without repeated notices', async () => {
  const { project } = registerProject(path.join(fixture, 'project'))
  const { thread } = createThread(project.id, 'Images')
  const sent = []
  const sendAt = turn => createChatStreamDelivery({ activeThreadId: thread.id, activeTurnId: turn,
    event: { sender: { isDestroyed: () => false, send: (channel, payload) => {
      assert.equal(listTimeline(thread.id).filter(row => row.kind === 'request_image_resized').length, sent.length + 1)
      sent.push({ channel, payload })
    } } } }).createSendNotice()
  const notice = { type: 'info', text: 'resized', meta: { noticeType: 'image_request_resized', imageResizeKey: 'first',
    providerId: 'anthropic', model: 'claude-haiku-5-5', resized: [{ limit: 2000 }] } }
  sendAt('turn-one')(notice)
  sendAt('turn-two')(notice)
  assert.equal(sent.length, 1)
  const { default: store } = await ssrLoadRendererModule('/store/useChatStore.js')
  store.getState().hydrateFromTimeline(listTimeline(thread.id), { threadId: thread.id })
  let state = store.getState().threadStateById[thread.id]
  assert.equal(state.notices.length, 1)
  assert.equal(state.notices[0].meta.turnId, 'turn-one')
  assert.ok(state.suppressedNoticeKeys.includes('image_resize:first'))
  store.getState().pushNotice({ ...notice, threadId: thread.id })
  state = store.getState().threadStateById[thread.id]
  assert.equal(state.notices.length, 1)
  sendAt('turn-three')({ ...notice, meta: { ...notice.meta, imageResizeKey: 'second' } })
  store.getState().hydrateFromTimeline(listTimeline(thread.id), { threadId: thread.id })
  assert.equal(store.getState().threadStateById[thread.id].notices.length, 2)
})
