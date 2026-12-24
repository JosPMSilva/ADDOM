import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

process.env.ADDOM_USER_DATA_PATH = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-thread-route-'))
const {
  createThread,
  getThreadLocation,
  listThreads,
  registerProject,
  setActiveThread,
  setThreadRoute,
  touchProjectUsageByThread,
} = await import('../../src/main/workspace/workspace-store.mjs')
const { closeDb } = await import('../../src/main/memory/db.mjs')
test.after(() => closeDb())

test('a route picked in a thread comes back when the thread is opened again, without moving it up the list', () => {
  const opened = registerProject(path.join(process.env.ADDOM_USER_DATA_PATH, 'route-project'))
  const projectId = opened.project.id
  const first = createThread(projectId, 'First', { titleSource: 'manual' }).thread
  const second = createThread(projectId, 'Second', { titleSource: 'manual' }).thread
  const before = listThreads(projectId).find((thread) => thread.id === first.id).updatedAt

  assert.equal(setThreadRoute(first.id, 'openai', 'gpt-6-luna'), true)
  setActiveThread(projectId, second.id)
  const reopened = setActiveThread(projectId, first.id).thread
  assert.equal(reopened.lastProvider, 'openai')
  assert.equal(reopened.lastModel, 'gpt-6-luna')
  assert.equal(listThreads(projectId).find((thread) => thread.id === first.id).updatedAt, before)

  assert.equal(setThreadRoute(first.id, '', 'gpt-6-luna'), false, 'a route needs its provider')
  assert.equal(setThreadRoute('missing-thread', 'openai', 'gpt-6-luna'), false)
})

test('a thread names its project and title for notices from a project that is not open', () => {
  const opened = registerProject(path.join(process.env.ADDOM_USER_DATA_PATH, 'location-project'))
  const thread = createThread(opened.project.id, 'Count words', { titleSource: 'manual' }).thread
  assert.deepEqual(getThreadLocation(thread.id), { projectId: opened.project.id, title: 'Count words' })
  assert.equal(getThreadLocation('missing-thread'), null)
  assert.equal(getThreadLocation(''), null)
})

test('a model picked while a turn runs stays the thread pick when the turn ends', () => {
  const opened = registerProject(path.join(process.env.ADDOM_USER_DATA_PATH, 'mid-turn-project'))
  const thread = createThread(opened.project.id, 'Long task', { titleSource: 'manual' }).thread
  touchProjectUsageByThread(thread.id, 'openai', 'gpt-6-luna')
  setThreadRoute(thread.id, 'anthropic', 'claude-sonnet-5-5')
  touchProjectUsageByThread(thread.id, 'openai', 'gpt-6-luna', { keepThreadRoute: true })
  const saved = listThreads(opened.project.id).find((row) => row.id === thread.id)
  assert.equal(saved.lastProvider, 'anthropic')
  assert.equal(saved.lastModel, 'claude-sonnet-5-5')
})
