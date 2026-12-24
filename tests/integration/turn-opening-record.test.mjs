import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { registerHooks } from 'node:module'
import { createChatRunRegistry } from '../../src/main/chat/chat-run-registry.mjs'
import { runChatStreamWithFailureBoundary } from '../../src/main/ipc-handlers/chat-stream-entrypoint.mjs'
import { mapTimelineFromPersistedEvents } from '../../src/renderer/store/chat/timeline-hydration.mjs'

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-turn-opening-'))
process.env.ADDOM_USER_DATA_PATH = scratch
const { closeDb } = await import('../../src/main/memory/db.mjs')
const { registerProject, appendEvent, createThread, listTimeline } = await import('../../src/main/workspace/workspace-store.mjs')

const fixture = globalThis.__turnOpeningFixture = { probe: async () => ({ supportsTools: true, contextWindowTokens: 32768 }), context: null }
const modules = new Map([
  ['electron', 'export const ipcMain = {}; export default { ipcMain };'],
  ['chat-capability-probe.mjs', 'export const resolveModelCapabilitiesWithTimeout = options => globalThis.__turnOpeningFixture.probe(options)'],
  ['chat-stream-handler-round-context.mjs', `export async function buildChatStreamRoundContext(options) {
    globalThis.__turnOpeningFixture.context = options; return { ok: false } }`],
])
const hook = registerHooks({ resolve(specifier, context, next) {
  const name = specifier === 'electron' ? specifier : specifier.split('/').at(-1)
  return modules.has(name) ? { url: 'data:text/javascript,' + encodeURIComponent(modules.get(name)), shortCircuit: true } : next(specifier, context)
} })
const { handleChatStream } = await import('../../src/main/ipc-handlers/chat-stream-handler.mjs')
hook.deregister()
test.after(() => { closeDb(); delete globalThis.__turnOpeningFixture; fs.rmSync(scratch, { recursive: true, force: true }) })

const folder = path.join(scratch, 'project')
fs.mkdirSync(folder)
const { project } = registerProject(folder)
const registry = createChatRunRegistry({ appendEvent })
const failingProbe = async () => { throw new Error('model not found') }

async function send(content, { projectId = project.id, threadId = createThread(projectId).thread.id, ...payload } = {}) {
  const text = typeof content === 'string' ? content : content.find(part => part.type === 'text').text
  fixture.context = null
  await runChatStreamWithFailureBoundary({
    event: { sender: { id: 91, isDestroyed: () => false, send: () => {} } },
    payload: { providerId: 'lmstudio', model: 'fixture:8b', mode: 'execute', projectId, threadId, turnId: `turn-${threadId}`,
      messages: [{ role: 'user', content }], currentUserMessage: text, ...payload },
    runRegistry: registry, handleStream: handleChatStream,
  })
  const rows = listTimeline(threadId, { limit: 50 })
  return { rows, kinds: rows.map(row => row.kind), messages: rows.filter(row => row.kind === 'user_message') }
}

test('a message whose turn fails before the model is called is kept, with its attachments', async () => {
  fixture.probe = failingProbe
  const image = { type: 'image', attachmentId: 'att-1', mediaType: 'image/png', filename: 'diagram.png' }
  const { rows, messages } = await send([{ type: 'text', text: 'Read the diagram.' }, image])
  assert.deepEqual(messages.map(row => row.content), ['Read the diagram.'])
  assert.equal(messages[0].meta.userContentParts.some(part => part.attachmentId === 'att-1'), true)
  assert.equal(messages[0].meta.model, 'fixture:8b')
  const shown = mapTimelineFromPersistedEvents(rows).messages
  assert.deepEqual(shown.map(message => [message.role, message.status]), [['user', 'done'], ['assistant', 'error']])
})

test('a message stopped while the model is being checked is kept', async () => {
  fixture.probe = async () => { throw Object.assign(new Error('aborted'), { name: 'AbortError' }) }
  const { kinds, messages } = await send('Stop me early.')
  assert.deepEqual(messages.map(row => row.content), ['Stop me early.'])
  assert.equal(kinds.some(kind => kind.includes('cancelled')), true)
})

test('a message is kept when the provider has no API key', async () => {
  const { messages } = await send('No key yet.', { providerId: 'anthropic', model: 'claude-sonnet-4-5' })
  assert.deepEqual(messages.map(row => row.content), ['No key yet.'])
  assert.equal(fixture.context, null, 'the turn stopped before the model')
})

test('a message is kept when the project folder is gone, and the run ends', async () => {
  const gone = path.join(scratch, 'gone')
  fs.mkdirSync(gone)
  const { project: missing } = registerProject(gone)
  fs.rmSync(gone, { recursive: true })
  const { rows, messages } = await send('Where is my folder?', { projectId: missing.id })
  assert.deepEqual(messages.map(row => row.content), ['Where is my folder?'])
  assert.match(JSON.stringify(rows), /folder is missing/)
  assert.equal(registry.list().length, 0)
})

test('a turn that reaches the model records its message once and hands on its event id', async () => {
  fixture.probe = async () => ({ supportsTools: true, contextWindowTokens: 32768 })
  const { messages } = await send('  Keep my spaces.  ')
  assert.deepEqual(messages.map(row => row.content), ['  Keep my spaces.  '])
  assert.equal(fixture.context.turnOpenerEventId, messages[0].eventId)
})

test('the compact command and an action with no typed text add no second message', async () => {
  fixture.probe = failingProbe
  const compact = await send('/compact', { providerId: 'ollama', currentUserMessage: '',
    turnOptions: { openai: { forceManualCompaction: true, commandOnly: true }, command: { disableTools: true } } })
  assert.deepEqual(compact.messages.map(row => row.content), ['/compact'])
  const action = await send('Implement the approved plan.', { currentUserMessage: '', turnOptions: { timelineAction: 'implement_plan' } })
  assert.deepEqual(action.messages, [])
  assert.equal(action.kinds.filter(kind => kind === 'user_action').length, 1)
})

test('switching models is still noticed when the message is recorded first', async () => {
  fixture.probe = async () => ({ supportsTools: true, contextWindowTokens: 32768 })
  const threadId = createThread(project.id).thread.id
  await send('First.', { threadId, turnId: 'one' })
  await send('Second.', { threadId, turnId: 'two', model: 'other:8b' })
  assert.equal(fixture.context.errorDiagnostics.surfacePolicyReresolution.includes('model_changed'), true)
})

const withTurn = (turnId, role, content) => ({ role, content, addomHistory: { turnId } })
const failedReply = (turnId) => ({ role: 'assistant', content: '',
  addomHistory: { turnId, contextNotes: ['The previous attempt failed before replying.'] } })
const historySent = () => fixture.context.sourceHistoryMessages.map(message => message.content)

test('a retry of an attempt that did nothing sends the request once, then and on later turns', async () => {
  const threadId = createThread(project.id).thread.id
  fixture.probe = failingProbe
  await send('Do it.', { threadId, turnId: 'first' })
  fixture.probe = async () => ({ supportsTools: true, contextWindowTokens: 32768 })
  const opening = [withTurn('first', 'user', 'Do it.'), failedReply('first')]
  const { rows } = await send('Do it.', { threadId, turnId: 'second', turnOptions: { retryOfTurnId: 'first' },
    messages: [...opening, withTurn('second', 'user', 'Do it.')] })
  assert.deepEqual(historySent(), ['Do it.'])
  const shown = mapTimelineFromPersistedEvents(rows).messages.filter(message => message.role === 'user')
  assert.deepEqual(shown.map(message => message.retryOfTurnId || ''), ['', 'first'], 'the second copy is marked as the retry')

  await send('Next.', { threadId, turnId: 'third', messages: [...opening, withTurn('second', 'user', 'Do it.'),
    withTurn('second', 'assistant', 'Done.'), withTurn('third', 'user', 'Next.')] })
  assert.deepEqual(historySent(), ['Do it.', 'Done.', 'Next.'])
})

test('a retry keeps an attempt that ran a step or wrote part of an answer', async () => {
  const worked = createThread(project.id).thread.id
  appendEvent(worked, { turnId: 'first', kind: 'tool_result', role: 'tool', content: 'written' })
  const retry = { turnId: 'second', turnOptions: { retryOfTurnId: 'first' } }
  await send('Write it.', { threadId: worked, ...retry, messages: [withTurn('first', 'user', 'Write it.'), withTurn('second', 'user', 'Write it.')] })
  assert.deepEqual(historySent(), ['Write it.', 'Write it.'])

  await send('Tell me.', { ...retry, messages: [withTurn('first', 'user', 'Tell me.'),
    withTurn('first', 'assistant', 'It starts'), withTurn('second', 'user', 'Tell me.')] })
  assert.deepEqual(historySent(), ['Tell me.', 'It starts', 'Tell me.'])
})

test('a background notice stays when its empty attempt leaves the history', async () => {
  const notice = { role: 'user', content: 'A command finished.', addomHistory: { turnId: 'first', kind: 'application_notice' } }
  await send('Run it.', { turnId: 'second', turnOptions: { retryOfTurnId: 'first' },
    messages: [withTurn('first', 'user', 'Run it.'), notice, withTurn('second', 'user', 'Run it.')] })
  assert.deepEqual(historySent(), ['A command finished.', 'Run it.'])
})
