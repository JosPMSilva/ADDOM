import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const userDataPath = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-openai-thread-state-'))
process.env.ADDOM_USER_DATA_PATH = userDataPath

const {
  closeDb,
  getDb,
} = await import('../../src/main/memory/db.mjs')
const {
  getOpenAIThreadState,
  resolveOpenAIThreadContinuation,
  upsertOpenAIThreadState,
} = await import('../../src/main/api-clients/openai-thread-state-service.mjs')

function isNativeDbLoadError(err) {
  const message = String(err?.message || '')
  return (
    String(err?.code || '') === 'ERR_DLOPEN_FAILED'
    || /NODE_MODULE_VERSION/i.test(message)
    || /better[-_ ]sqlite3/i.test(message)
  )
}

test.after(() => {
  try {
    closeDb()
  } catch {
    // Best-effort cleanup only.
  }
})

test('openai thread state persists continuity compatibility markers and invalidates on mismatch', async (t) => {
  let db
  try {
    db = getDb()
  } catch (error) {
    if (isNativeDbLoadError(error)) {
      t.skip('better-sqlite3 native binding is unavailable for this Node runtime')
      return
    }
    throw error
  }

  db.prepare('DELETE FROM openai_thread_state').run()

  upsertOpenAIThreadState({
    threadId: 'thread_account_marker_state',
    projectId: 'project_account_marker_state',
    providerId: 'openai',
    model: 'gpt-5.4',
    lastResponseId: 'resp_marker_1',
    conversationId: 'thr_marker_1',
    storeEnabled: true,
    toolsetHash: 'tool_hash_marker',
    systemPromptHash: 'prompt_hash_marker',
    continuitySignature: 'sig_marker',
    continuityEpoch: 4,
    continuityReducerVersion: 'thread_local_v1',
    modeSignature: 'mode_sig_marker',
    modelSignature: 'model_sig_marker',
    chainValid: true,
    chainInvalidReason: '',
  })

  const stored = getOpenAIThreadState('thread_account_marker_state')
  assert.equal(stored?.continuityEpoch, 4)
  assert.equal(stored?.continuityReducerVersion, 'thread_local_v1')
  assert.equal(stored?.modeSignature, 'mode_sig_marker')
  assert.equal(stored?.modelSignature, 'model_sig_marker')

  const valid = resolveOpenAIThreadContinuation({
    threadId: 'thread_account_marker_state',
    model: 'gpt-5.4',
    toolsetHash: 'tool_hash_marker',
    systemPromptHash: 'prompt_hash_marker',
    continuitySignature: 'sig_marker',
    continuityEpoch: 4,
    continuityReducerVersion: 'thread_local_v1',
    modeSignature: 'mode_sig_marker',
    modelSignature: 'model_sig_marker',
    usePreviousResponseId: true,
    useConversationState: false,
  })

  assert.equal(valid.chainValid, true)
  assert.equal(valid.continuityEpoch, 4)
  assert.equal(valid.continuityReducerVersion, 'thread_local_v1')
  assert.equal(valid.modeSignature, 'mode_sig_marker')
  assert.equal(valid.modelSignature, 'model_sig_marker')

  const invalid = resolveOpenAIThreadContinuation({
    threadId: 'thread_account_marker_state',
    model: 'gpt-5.4',
    toolsetHash: 'tool_hash_marker',
    systemPromptHash: 'prompt_hash_marker',
    continuitySignature: 'sig_marker',
    continuityEpoch: 5,
    continuityReducerVersion: 'thread_local_v1',
    modeSignature: 'mode_sig_marker',
    modelSignature: 'model_sig_marker',
    usePreviousResponseId: true,
    useConversationState: false,
  })

  assert.equal(invalid.chainValid, false)
  assert.equal(invalid.invalidReason, 'continuity_epoch_changed')
})
