import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

process.env.ADDOM_USER_DATA_PATH = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-initial-thread-'))
const {
  appendEvent,
  autoTitleThread,
  setActiveThread,
  registerProject,
  createThread,
  listThreads,
  renameThread,
} = await import('../../src/main/workspace/workspace-store.mjs')
const { closeDb } = await import('../../src/main/memory/db.mjs')
test.after(() => closeDb())

test('project registration creates one New Thread and reopening preserves its identity and title', () => {
  const projectPath = path.join(process.env.ADDOM_USER_DATA_PATH, 'project')
  const opened = registerProject(projectPath)
  assert.deepEqual(listThreads(opened.project.id).map((thread) => thread.title), ['New Thread'])
  renameThread(opened.project.id, opened.activeThread.id, 'My work')
  const reopened = registerProject(projectPath)
  assert.equal(reopened.activeThread.id, opened.activeThread.id)
  assert.deepEqual(listThreads(opened.project.id).map((thread) => thread.title), ['My work'])
  createThread(opened.project.id)
  assert.equal(listThreads(opened.project.id).length, 2)
})

test('a new unnamed thread is the unused one again until something is sent in it', () => {
  const opened = registerProject(path.join(process.env.ADDOM_USER_DATA_PATH, 'unused-thread-project'))
  const projectId = opened.project.id
  const first = opened.activeThread.id
  assert.equal(createThread(projectId).thread.id, first)

  const named = createThread(projectId, 'Named by hand', { titleSource: 'manual' }).thread
  assert.notEqual(named.id, first)
  assert.equal(createThread(projectId).thread.id, first, 'a named thread is never handed out again')

  // A page opened in its browser leaves an event, not a prompt.
  appendEvent(first, { kind: 'browser_action', role: 'system', content: '' })
  assert.equal(createThread(projectId).thread.id, first)
  assert.equal(listThreads(projectId).find((thread) => thread.id === first).hasPrompt, false)

  // Text gives it a title; a prompt without text leaves the title, but its event marks it as used.
  appendEvent(first, { kind: 'user_message', role: 'user', content: '' })
  const second = createThread(projectId)
  assert.notEqual(second.thread.id, first)
  assert.equal(second.project.activeThreadId, second.thread.id)
  setActiveThread(projectId, first)
  assert.equal(createThread(projectId).thread.id, second.thread.id)
  assert.equal(listThreads(projectId).length, 3)
})

test('project registration creates an initial thread that accepts an automatic title', () => {
  const projectPath = path.join(process.env.ADDOM_USER_DATA_PATH, 'auto-title-project')
  const opened = registerProject(projectPath)

  assert.equal(opened.activeThread.title, 'New Thread')
  assert.equal(opened.activeThread.titleSource, 'default')

  const titled = autoTitleThread(
    opened.project.id,
    opened.activeThread.id,
    'Investigate why the first request fails when provider usage is exhausted.',
  )

  assert.equal(titled.updated, true)
  // Auto titles keep up to 120 characters; each surface truncates to its own width.
  assert.equal(titled.thread.title, 'Investigate why the first request fails when provider usage is exhausted')
  assert.equal(titled.thread.titleSource, 'auto')
})
