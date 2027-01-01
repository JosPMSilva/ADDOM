import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const userDataPath = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-openai-bg-recovery-'))
process.env.ADDOM_USER_DATA_PATH = userDataPath

const {
  __resetOpenAIBackgroundClientFactoryForTests,
  __resetOpenAIBackgroundTimingForTests,
  __setOpenAIBackgroundClientFactoryForTests,
  __setOpenAIBackgroundTimingForTests,
} = await import('../../src/main/api-clients/openai-background-runtime.mjs')
const {
  __resetOpenAIBackgroundJobsForTests,
  listOpenAIBackgroundJobs,
  recoverPersistedOpenAIBackgroundJobs,
  stopAllOpenAIBackgroundJobs,
} = await import('../../src/main/api-clients/openai-background-jobs.mjs')
const {
  getOpenAIBackgroundJob,
  upsertOpenAIBackgroundJob,
} = await import('../../src/main/api-clients/openai-background-job-store.mjs')
const {
  finalizeRecoveredOpenAIBackgroundJobFailure,
  finalizeRecoveredOpenAIBackgroundJobSuccess,
} = await import('../../src/main/api-clients/openai-background-job-recovery.mjs')
const {
  getOpenAIThreadState,
  upsertOpenAIThreadState,
} = await import('../../src/main/api-clients/openai-thread-state-service.mjs')
const {
  appendEvent,
  listTimeline,
  registerProject,
} = await import('../../src/main/workspace/workspace-store.mjs')
const { getDb } = await import('../../src/main/memory/db.mjs')
const { createCanonicalRootEventWriter } = await import('../../src/main/chat/canonical-root-event-writer.mjs')

function isNativeDbLoadError(err) {
  const message = String(err?.message || '')
  return (
    String(err?.code || '') === 'ERR_DLOPEN_FAILED'
    || /NODE_MODULE_VERSION/i.test(message)
    || /better[-_ ]sqlite3/i.test(message)
  )
}

function resetDb() {
  const db = getDb()
  db.prepare('DELETE FROM openai_background_jobs').run()
  db.prepare('DELETE FROM openai_thread_state').run()
  db.prepare('DELETE FROM chat_events').run()
  db.prepare('DELETE FROM chat_threads').run()
  db.prepare('DELETE FROM workspace_projects').run()
}

function createProjectFixture(label = 'fixture') {
  const projectPath = path.join(userDataPath, label)
  const { project, activeThread } = registerProject(projectPath)
  return {
    projectId: project.id,
    threadId: activeThread.id,
    turnId: `turn-${label}`,
    messageId: `assistant-${label}`,
  }
}

test.beforeEach(() => {
  try {
    resetDb()
  } catch (err) {
    if (!isNativeDbLoadError(err)) throw err
  }
  __resetOpenAIBackgroundJobsForTests()
  __resetOpenAIBackgroundClientFactoryForTests()
  __resetOpenAIBackgroundTimingForTests()
})

test.after(() => {
  __resetOpenAIBackgroundJobsForTests()
  __resetOpenAIBackgroundClientFactoryForTests()
  __resetOpenAIBackgroundTimingForTests()
  try { fs.rmSync(userDataPath, { recursive: true, force: true }) } catch { /* best-effort test cleanup */ }
})

test('project-scoped lists and stop-all exclude persisted jobs from other projects', async () => {
  const a = createProjectFixture('scope-a')
  const b = createProjectFixture('scope-b')
  for (const [id, fixture] of [['scope-job-a', a], ['scope-job-b', b]]) {
    upsertOpenAIBackgroundJob({ id, projectId: fixture.projectId, threadId: fixture.threadId,
      status: 'queued', model: 'fixture', remoteResponseId: `response-${id}` })
  }
  const projectRoot = path.join(userDataPath, 'scope-a')
  assert.deepEqual(listOpenAIBackgroundJobs({ projectRoot }).map(job => job.id), ['scope-job-a'])
  assert.equal((await stopAllOpenAIBackgroundJobs({ projectRoot })).requested, 1)
  assert.equal(getOpenAIBackgroundJob('scope-job-b').status, 'queued')
  assert.deepEqual(listOpenAIBackgroundJobs({ projectRoot: path.join(userDataPath, 'missing') }), [])
})

test('a project path written with other slashes or case still selects that project on Windows', () => {
  const fixture = createProjectFixture('scope-case')
  upsertOpenAIBackgroundJob({ id: 'scope-job-case', projectId: fixture.projectId, threadId: fixture.threadId,
    status: 'queued', model: 'fixture', remoteResponseId: 'response-case' })
  const root = path.join(userDataPath, 'scope-case')
  assert.deepEqual(listOpenAIBackgroundJobs({ projectRoot: `${root}${path.sep}` }).map(job => job.id), ['scope-job-case'])
  if (process.platform === 'win32') {
    const other = root.replaceAll(path.sep, '/').toUpperCase()
    assert.deepEqual(listOpenAIBackgroundJobs({ projectRoot: other }).map(job => job.id), ['scope-job-case'])
  }
})

test('recovered openai background jobs finalize into the original thread and restore continuity state', async (t) => {
  try {
    const fixture = createProjectFixture('recovered-success')
    upsertOpenAIThreadState({
    threadId: fixture.threadId,
    projectId: fixture.projectId,
    providerId: 'openai',
    model: 'gpt-5.2',
    toolsetHash: 'tool-hash',
    systemPromptHash: 'prompt-hash',
    continuitySignature: 'sig-1',
    chainValid: false,
    chainInvalidReason: 'background_pending',
  })
  upsertOpenAIBackgroundJob({
    id: 'oaibg-recover-1',
    providerId: 'openai',
    projectId: fixture.projectId,
    threadId: fixture.threadId,
    assistantMessageId: fixture.messageId,
    model: 'gpt-5.2',
    status: 'queued',
    remoteResponseId: 'resp_recover_1',
    conversationId: 'conv_recover_1',
    toolsetHash: 'tool-hash',
    systemPromptHash: 'prompt-hash',
    continuitySignature: 'sig-1',
    storeEnabled: true,
    backgroundModeEnabled: true,
    queuedEventPersisted: true,
    resultSummary: {
      turnId: fixture.turnId,
      promptPreview: 'Summarize the workspace.',
      requestContextUsed: {
        previousResponseId: 'resp_prev_recover_1',
      },
    },
  })
  appendEvent(fixture.threadId, {
    turnId: fixture.turnId,
    kind: 'background_response_queued',
    role: 'system',
    content: 'OpenAI background response queued.',
    meta: {
      jobId: 'oaibg-recover-1',
      responseId: 'resp_recover_1',
    },
  })

  __setOpenAIBackgroundTimingForTests({ pollIntervalMs: 0, maxWaitMs: 1_000 })
  __setOpenAIBackgroundClientFactoryForTests(() => ({
    responses: {
      retrieve: async () => ({
        id: 'resp_recover_1',
        status: 'completed',
        model: 'gpt-5.2',
        background: true,
        conversation: { id: 'conv_recover_1' },
        output_text: 'Recovered OpenAI completion.',
        output: [
          {
            type: 'reasoning',
            summary: [{ text: 'Recovered reasoning summary.' }],
          },
        ],
        usage: {
          input_tokens: 9,
          output_tokens: 6,
          output_tokens_details: { reasoning_tokens: 3 },
          total_tokens: 18,
        },
      }),
      cancel: async () => ({}),
    },
  }))

  const broadcasts = []
  const recovered = await recoverPersistedOpenAIBackgroundJobs({
    onCompleted: async ({ job, payload }) => {
      finalizeRecoveredOpenAIBackgroundJobSuccess({
        job,
        payload,
        broadcast: (channel, body) => {
          broadcasts.push({ channel, body })
        },
      })
    },
    onFailed: async ({ job, cancelled, message }) => {
      finalizeRecoveredOpenAIBackgroundJobFailure({
        job,
        cancelled,
        message,
        broadcast: (channel, body) => {
          broadcasts.push({ channel, body })
        },
      })
    },
  })
  await Promise.allSettled(recovered.map((row) => row.promise))

  const job = getOpenAIBackgroundJob('oaibg-recover-1')
  assert.equal(job?.status, 'completed')
  assert.equal(job?.completionEventPersisted, true)

  const timeline = listTimeline(fixture.threadId)
  assert.equal(timeline.some((row) => row.kind === 'background_response_completed'), true)
  assert.equal(timeline.some((row) => row.kind === 'assistant_message' && /Recovered OpenAI completion/.test(String(row.content || ''))), true)
  assert.equal(timeline.some((row) => row.kind === 'reasoning_done'), true)
  assert.equal(timeline.some((row) => row.kind === 'openai_continuity_status'), true)

  const state = getOpenAIThreadState(fixture.threadId)
  assert.equal(state?.chainValid, true)
  assert.equal(state?.lastResponseId, 'resp_recover_1')
  assert.equal(state?.conversationId, 'conv_recover_1')
  assert.equal(state?.chainInvalidReason, '')

    assert.equal(broadcasts.some((row) => row.channel === 'chat:background-response-completed'), true)
    const continuityBroadcast = broadcasts.find((row) => row.channel === 'chat:openai-continuity-status')
    assert.equal(continuityBroadcast?.body?.previousResponseIdUsed, 'resp_prev_recover_1')
  } catch (err) {
    if (isNativeDbLoadError(err)) {
      t.skip('better-sqlite3 native binding is unavailable for this Node runtime')
      return
    }
    throw err
  }
})

test('recovering a job whose turn already saved its answer only closes the job', () => {
  const fixture = createProjectFixture('answer-saved')
  const { threadId, turnId } = fixture
  const writer = createCanonicalRootEventWriter({ projectId: fixture.projectId, threadId, turnId, assistantMessageId: fixture.messageId })
  writer.persistTimelineEvent('user_message', { role: 'user', content: 'Question' })
  upsertOpenAIBackgroundJob({ id: 'oaibg-saved', providerId: 'openai', projectId: fixture.projectId, threadId, status: 'polling',
    model: 'fixture', remoteResponseId: 'response-saved', assistantMessageId: fixture.messageId, resultSummary: { turnId } })
  writer.commitFinalTurn({ donePayload: { full: 'The answer.' }, assistantMeta: { stopReason: 'stop' } })
  const before = listTimeline(threadId, { limit: 50 })
  const sent = []
  finalizeRecoveredOpenAIBackgroundJobSuccess({
    job: getOpenAIBackgroundJob('oaibg-saved'),
    payload: { text: 'The answer.', reasoning: 'Thinking', stopReason: 'stop', usage: { inputTokens: 10, outputTokens: 5, totalTokens: 15 },
      providerResponseMeta: { responseId: 'response-saved', status: 'completed' } },
    broadcast: (channel) => sent.push(channel),
  })
  assert.deepEqual(listTimeline(threadId, { limit: 50 }), before)
  assert.deepEqual(sent, [])
  assert.equal(getOpenAIBackgroundJob('oaibg-saved').status, 'completed')
})

test('recovered output-limited responses retain partial text and a resumable failure after hydration', async () => {
  const { mapTimelineFromPersistedEvents } = await import('../../src/renderer/store/chat/timeline-hydration.mjs')
  const { canContinueExecutionTurn } = await import('../../src/renderer/components/chat/interrupted-turn-action.mjs')
  const fixture = createProjectFixture('output-limit')
  const job = upsertOpenAIBackgroundJob({
    id: 'output-limit-job', providerId: 'openai', projectId: fixture.projectId,
    threadId: fixture.threadId, model: 'gpt-5.2', status: 'incomplete', remoteResponseId: 'response-limit',
    assistantMessageId: fixture.messageId, resultSummary: { turnId: fixture.turnId },
  })
  appendEvent(fixture.threadId, { turnId: fixture.turnId, kind: 'background_response_queued', role: 'system', content: 'Queued.' })
  const sent = []
  finalizeRecoveredOpenAIBackgroundJobSuccess({ job,
    payload: { text: 'Partial result', stopReason: 'length', providerResponseMeta: { status: 'incomplete' } },
    broadcast: (channel, payload) => sent.push({ channel, payload }),
  })
  const events = listTimeline(fixture.threadId)
  const assistant = events.find(event => event.kind === 'assistant_message')
  const completed = events.find(event => event.kind === 'background_response_completed')
  assert.equal(assistant.content, 'Partial result')
  assert.equal(completed.meta.reason, 'output_limit')
  assert.equal(completed.meta.status, 'error')
  const projected = sent.find(event => event.channel === 'chat:background-response-completed')
  assert.equal(projected.payload.reason, 'output_limit')
  const hydrated = mapTimelineFromPersistedEvents(events)
  const turn = hydrated.liveExecution.turnsById[fixture.turnId]
  assert.equal(turn.status, 'error')
  assert.equal(canContinueExecutionTurn(turn, { latestTurnId: fixture.turnId }), true)
})

test('an empty or root project path matches no project', async () => {
  const { samePath } = await import('../../src/main/api-clients/openai-background-job-store.mjs')
  for (const [a, b] of [['', ''], ['/', ''], [null, '/'], ['/', '/'], ['C:\\', 'C:/'], ['c:', 'C:\\']]) assert.equal(samePath(a, b), false, `${a}|${b}`)
  assert.equal(samePath('/a/b/', '/a//b'), true)
})
