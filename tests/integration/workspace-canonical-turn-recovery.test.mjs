import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const fixture=fs.mkdtempSync(path.join(os.tmpdir(),'addom-turn-recovery-'))
process.env.ADDOM_USER_DATA_PATH=fixture
const {getDb,closeDb}=await import('../../src/main/memory/db.mjs')
const {registerProject,listTimeline,reconcileWorkspaceTurnsOnStartup}=await import('../../src/main/workspace/workspace-store.mjs')
const {createCanonicalRootEventWriter}=await import('../../src/main/chat/canonical-root-event-writer.mjs')
const {mapTimelineFromPersistedEvents}=await import('../../src/renderer/store/chat/timeline-hydration.mjs')
test.after(()=>{closeDb();fs.rmSync(fixture,{recursive:true,force:true})})

test('startup closes canonical orphan turns at their last durable activity and recovery is idempotent',async()=>{
  const opened=registerProject(path.join(fixture,'project'))
  const threadId=opened.activeThread.id,projectId=opened.project.id
  const writer=createCanonicalRootEventWriter({projectId,threadId,turnId:'crashed'})
  writer.persistTimelineEvent('user_message',{role:'user',content:'Read the project.',meta:{turnId:'crashed'}})
  writer.commitTurnState('started',{startedAt:1000})
  writer.persistTimelineEvent('tool_result',{role:'system',content:'Read math.js',meta:{turnId:'crashed',toolName:'read_file',decision:'approved'}})
  const completed=createCanonicalRootEventWriter({projectId,threadId,turnId:'finished'})
  completed.commitTurnState('started',{startedAt:2000})
  completed.commitFinalTurn({donePayload:{full:'Done'},terminalPayload:{finishedAt:3000}})
  getDb().prepare("UPDATE chat_events SET created_at=CASE WHEN semantic_kind='tool_result' THEN 6000 ELSE 1000 END, updated_at=CASE WHEN semantic_kind='tool_result' THEN 6000 ELSE 1000 END, occurred_at=CASE WHEN semantic_kind='tool_result' THEN 6000 ELSE 1000 END WHERE turn_id='crashed'").run()
  const result=await reconcileWorkspaceTurnsOnStartup()
  assert.equal(result.interrupted,1)
  const rows=listTimeline(threadId,{limit:1000})
  const terminal=rows.find(row=>row.kind==='turn_interrupted')
  assert.equal(terminal.meta.finishedAt,6000)
  assert.equal(terminal.meta.durationMs,5000)
  const state=mapTimelineFromPersistedEvents(rows)
  assert.equal(state.liveExecution.turnsById.crashed.status,'interrupted')
  assert.equal(state.liveExecution.turnsById.crashed.completedAt,6000)
  assert.equal(state.liveExecution.turnsById.finished.status,'done')
  assert.equal((await reconcileWorkspaceTurnsOnStartup()).interrupted,0)
})

test('crash recovery includes later delegated activity in the same project, thread and turn', async () => {
  const opened = registerProject(path.join(fixture, 'delegated-project'))
  const threadId = opened.activeThread.id, projectId = opened.project.id
  const writer = createCanonicalRootEventWriter({ projectId, threadId, turnId: 'delegated-crash' })
  writer.commitTurnState('started', { startedAt: 1000 })
  const db = getDb()
  db.prepare("UPDATE chat_events SET created_at=1000, updated_at=6000, occurred_at=1000 WHERE turn_id='delegated-crash'").run()
  db.prepare(`INSERT INTO agent_runs (id, project_id, thread_id, turn_id, root_node_id, status, contract_json, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, 'running', '{}', 1000, 34000)`).run('elapsed-run', projectId, threadId, 'delegated-crash', 'elapsed-root')
  db.prepare(`INSERT INTO agent_event_receipts (event_id, run_id, node_id, run_sequence, node_sequence, idempotency_key, kind, created_at)
    VALUES ('elapsed-event', 'elapsed-run', 'elapsed-root', 1, 1, 'elapsed-event', 'agent_text_delta', 34000)`).run()
  db.prepare(`INSERT INTO agent_events (event_id, run_id, node_id, run_sequence, node_sequence, idempotency_key, kind, payload_json, event_json, retention_class, created_at)
    VALUES ('elapsed-event', 'elapsed-run', 'elapsed-root', 1, 1, 'elapsed-event', 'agent_text_delta', '{}', '{}', 'durable', 34000)`).run()
  await reconcileWorkspaceTurnsOnStartup()
  const turn = mapTimelineFromPersistedEvents(listTimeline(threadId)).liveExecution.turnsById['delegated-crash']
  assert.equal(turn.completedAt, 34000)
  assert.equal(turn.completedAt - turn.createdAt, 33000)
})
