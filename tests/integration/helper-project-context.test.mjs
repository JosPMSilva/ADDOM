// A helper reads the user's instruction files from the original project when its run starts.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import Database from 'better-sqlite3'

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-helper-context-'))
process.env.ADDOM_USER_DATA_PATH = path.join(scratch, 'profile')

const { runMigrations } = await import('../../src/main/memory/db-migrations.mjs')
const { closeDb } = await import('../../src/main/memory/db.mjs')
const { createManagedContextRuntime } = await import('../../src/main/agents/agent-managed-context-runtime.mjs')
const { runSingleAgent } = await import('../../src/main/moa/agent-runtime.mjs')
const { __setCreateStreamWithToolsForTests, __resetCreateStreamWithToolsForTests } = await import('../../src/main/api-clients/ai-provider.mjs')

test.after(() => {
  __resetCreateStreamWithToolsForTests()
  closeDb()
  fs.rmSync(scratch, { recursive: true, force: true })
})

const BASELINE = '[ADDOM Project Context]'
const text = content => typeof content === 'string' ? content
  : Array.isArray(content) ? content.map(part => part?.text ?? '').join('\n') : ''

test('a helper in a working copy gets the original project\'s instruction files, once, and the same bytes when continued', async () => {
  const db = new Database(':memory:')
  const original = fs.mkdtempSync(path.join(scratch, 'original-'))
  const copy = fs.mkdtempSync(path.join(scratch, 'copy-'))
  // ADDOM.md is git-ignored, so the helper's copy does not have it.
  fs.writeFileSync(path.join(original, 'ADDOM.md'), 'Answer in British English.\n')
  fs.writeFileSync(path.join(original, 'AGENTS.md'), 'Run tests with pnpm test.\n')
  fs.writeFileSync(path.join(copy, 'AGENTS.md'), 'Run tests with pnpm test.\n')
  try {
    db.pragma('foreign_keys=ON'); runMigrations(db)
    db.prepare("INSERT INTO workspace_projects(id,path,created_at,last_opened_at,last_worked_at) VALUES('project_01',?,1,1,1)").run(original)
    db.prepare("INSERT INTO chat_threads(id,project_id,created_at,updated_at) VALUES('thread_01','project_01',1,1)").run()
    db.prepare(`INSERT INTO agent_conversations
      (id,project_id,root_thread_id,owner_kind,owner_id,role_id,provider_route_json,scope,status,contract_json,created_at,updated_at)
      VALUES('conv_1','project_01','thread_01','root_thread','root','helper','{}','task','active','{}',1,1)`).run()
    const sent = []
    __setCreateStreamWithToolsForTests(async (_providerId, _apiKey, messages) => {
      sent.push(messages)
      return { text: 'Done.', usage: { inputTokens: 900, outputTokens: 10 }, toolCalls: [] }
    })
    const run = async turnId => {
      const base = { projectId: 'project_01', threadId: 'thread_01', turnId: 'root_turn', sourceProjectFolder: original,
        openAIExecutionAuthSnapshot: { ok: true, authMethod: 'api_key', apiKey: 'key' }, contextModelLimits: { inputTokens: 200000, outputTokens: 4000 } }
      const owner = createManagedContextRuntime({ db, rootThreadId: 'thread_01', projectId: 'project_01', conversationId: 'conv_1', turnId,
        providerId: 'openai', model: 'gpt-6.2-sol', runtime: base })
      const result = await runSingleAgent(
        { task_id: turnId, instruction: 'Say done.', injected_context: '', expected_output_format: 'markdown' },
        { id: 'r_helper', name: 'Helper', providerId: 'openai', model: 'gpt-6.2-sol', canWriteFiles: false },
        'key', copy, () => {}, null, { ...base, ...owner })
      assert.equal(result.status, 'completed', result.error)
    }
    await run('worker_turn_1')
    await run('worker_turn_2')
    const [first, second] = [sent[0], sent.at(-1)]
    for (const request of [first, second]) {
      const rows = request.filter(row => text(row.content).startsWith(BASELINE))
      assert.equal(rows.length, 1, 'one baseline')
      assert.match(text(rows[0].content), /British English/, 'the git-ignored ADDOM.md from the original project')
      assert.match(text(rows[0].content), /pnpm test/)
    }
    assert.equal(JSON.stringify(second.slice(0, 2)), JSON.stringify(first.slice(0, 2)),
      'a continued helper starts with the same instructions and baseline')
    assert.ok(second.length > first.length, 'and carries its earlier turn')
  } finally {
    __resetCreateStreamWithToolsForTests()
    db.close()
  }
})
