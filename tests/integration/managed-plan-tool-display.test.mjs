import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { upsertLiveExecutionActivity } from '../../src/renderer/store/chat/live-execution-store.mjs'
import { buildExecutionStreamItems } from '../../src/renderer/components/chat/live-execution-stream-items.mjs'
const planId = '11111111-2222-3333-4444-555555555555'
const planPath = path.join(process.cwd(), 'managed-plans', `${'a'.repeat(24)}-${'b'.repeat(24)}`, `${planId}.md`)

test('managed Plan document rows use Plan.md live and in stored-session replay', () => {
  const state = upsertLiveExecutionActivity(undefined, {
    type: 'result', turnId: 'turn', stepId: 'step', toolName: 'write_file',
    toolInput: { path: planPath }, createdAt: 1000,
  })
  const [row] = buildExecutionStreamItems(state.turnsById.turn, { tools: true })
  assert.equal(row.label, 'Wrote Plan.md')
  assert.equal(row.fullIdentity, 'Plan.md')
  const [replayed] = buildExecutionStreamItems({ itemOrder: ['tool:step'], sessionsById: {
    step: { id: 'step', toolKind: 'file_write', state: 'succeeded', inputDetail: planPath },
  } }, { tools: true })
  assert.equal(replayed.identity, 'Plan.md')
})

test('ordinary UUID-named project documents keep their own names', () => {
  const filePath = `docs/${planId}.md`
  const [row] = buildExecutionStreamItems({ itemOrder: ['tool:step'], sessionsById: {
    step: { id: 'step', toolKind: 'file_read', state: 'succeeded', inputDetail: filePath },
  } }, { tools: true })
  assert.equal(row.identity, `${planId}.md`)
})
