import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-mentioned-chat-'))
process.env.ADDOM_USER_DATA_PATH = scratch

const { closeDb, getDb } = await import('../../src/main/memory/db.mjs')
const { registerProject } = await import('../../src/main/workspace/workspace-store.mjs')
const { createCanonicalRootEventWriter } = await import('../../src/main/chat/canonical-root-event-writer.mjs')
const { readThreadTextInDb } = await import('../../src/main/workspace/workspace-thread-text.mjs')

test.after(() => { closeDb(); fs.rmSync(scratch, { recursive: true, force: true }) })

test('a mentioned chat holds the replies, as a finished turn saves them', () => {
  const root = path.join(scratch, 'project')
  fs.mkdirSync(root)
  const { project, activeThread } = registerProject(root)
  const writer = createCanonicalRootEventWriter({ projectId: project.id, threadId: activeThread.id, turnId: 'turn-1', assistantMessageId: 'reply-1', providerId: 'openai' })
  writer.persistTimelineEvent('user_message', { role: 'user', content: 'What is two plus two?' })
  writer.commitFinalTurn({ donePayload: { threadId: activeThread.id, turnId: 'turn-1', full: 'Four.' }, assistantMeta: { assistantMessageId: 'reply-1' } })
  assert.match(readThreadTextInDb(getDb(), activeThread.id).text, /## User\n\nWhat is two plus two\?\n\n## Assistant\n\nFour\.\n$/)
})
