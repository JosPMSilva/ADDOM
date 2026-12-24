import test from 'node:test'
import assert from 'node:assert/strict'
import { createManagedRunExecutor } from '../../src/main/agents/agent-managed-run-executor.mjs'

function fixture({ failSpawn = 0, failPump = false, failFinalize = false, active = false,
  failCleanup = false, failReadAfterSpawn = false, failAfterAdmission = false } = {}) {
  const error = new Error('Original orchestration failure')
  const executionInputs = new Map(), resultsByNode = new Map(), activeExecutions = new Map()
  const runPolicies = new Map(), runRouteResolvers = new Map(), listeners = new Set()
  const graph = { run: { id: 'run', rootNodeId: 'root', status: 'running' },
    nodes: [{ id: 'root', status: 'running' }], attempts: [] }
  let spawnCount = 0, stopCount = 0, revokeCount = 0, settled = false, release, cancelled
  const cancellation = new Promise(resolve => { cancelled = resolve })
  const execution = new Promise(resolve => { release = resolve })
  const abortSignal = { aborted: false,
    addEventListener: (_name, listener) => listeners.add(listener),
    removeEventListener: (_name, listener) => listeners.delete(listener) }
  const execute = createManagedRunExecutor({
    adapterRegistry: { resolve: () => ({ probe: async () => ({ providerId: 'local', modelId: 'model' }) }) },
    approvalRouter: { revokeDescendantGrants() {
      revokeCount += 1
      if (failCleanup) throw new Error('Grant cleanup failed')
    } },
    controlService: { stopRun() {
      stopCount += 1
      cancelled()
      graph.run.status = 'cancelled'
      if (failCleanup) throw new Error('Cancellation cleanup failed')
    } },
    createRun() { runPolicies.set('run', { id: 'balanced' }); return structuredClone(graph) },
    ensureRuntimeReady: async () => {}, executionInputs, activeExecutions,
    now: () => 0, repository: { listEvents: () => [], getRunGraph() {
      if (failReadAfterSpawn && spawnCount > 0) throw error
      return structuredClone(graph)
    } }, resultsByNode,
    runPolicies, runRouteResolvers,
    pumpUntil: async predicate => { if (failPump) throw error; assert.equal(predicate(), true) },
    runFinalizer: { finalize() { if (failFinalize) throw error; graph.run.status = 'completed' } },
    spawnChild: async () => {
      spawnCount += 1
      if (spawnCount === failSpawn) throw error
      const nodeId = `node_${spawnCount}`, attemptId = `attempt_${spawnCount}`
      graph.nodes.push({ id: nodeId, status: 'completed' })
      graph.attempts.push({ id: attemptId, nodeId })
      executionInputs.set(nodeId, { task: { injected_context: 'Retained task context' },
        contextPacket: { ancestry: ['root', nodeId] }, workspaceAttempts: new Map([[attemptId, {}]]) })
      resultsByNode.set(nodeId, { summary: 'Child result' })
      if (active) {
        const ownedExecution = execution.then(() => {
          assert.equal(executionInputs.has(nodeId), true, 'inputs must survive execution settlement')
          resultsByNode.set(nodeId, { summary: 'Settled child result' })
          settled = true
        }).finally(() => activeExecutions.delete(attemptId))
        activeExecutions.set(attemptId, ownedExecution)
        activeExecutions.set('unrelated_attempt', new Promise(() => {}))
      }
      if (failAfterAdmission) throw error
      return { nodeId, attemptId }
    },
  })
  const run = () => execute({ projectId: 'p', threadId: 't', turnId: 'turn', abortSignal,
    tasks: Array.from({ length: failSpawn || 1 }, () => ({ task: {}, role: {} })),
    childRouteResolver: () => {} })
  const assertReleased = () => {
    assert.deepEqual([executionInputs.size, resultsByNode.size, runPolicies.size, runRouteResolvers.size, listeners.size],
      [0, 0, 0, 0, 0])
  }
  return { run, error, assertReleased, executionInputs, resultsByNode, release, cancellation,
    counts: () => ({ stopCount, revokeCount, settled }) }
}

test('second spawn failure cancels admitted work and releases run caches and abort listener', async () => {
  const f = fixture({ failSpawn: 2 })
  await assert.rejects(f.run(), error => error === f.error)
  f.assertReleased()
  assert.deepEqual(f.counts(), { stopCount: 1, revokeCount: 1, settled: false })
})

test('failed run waits for its active execution before releasing input and ignores unrelated executions', async () => {
  const f = fixture({ failSpawn: 2, active: true })
  let returned = false
  const result = f.run().catch(error => { returned = true; return error })
  // Yield to the failure handler without a timer or native/provider dependency.
  for (let index = 0; index < 20; index += 1) await Promise.resolve()
  assert.equal(returned, false, 'failure must wait for active execution settlement')
  await f.cancellation
  assert.equal(f.executionInputs.size, 1)
  assert.equal(f.resultsByNode.size, 1)
  f.release()
  assert.equal(await result, f.error)
  f.assertReleased()
  assert.deepEqual(f.counts(), { stopCount: 1, revokeCount: 1, settled: true })
})

for (const [stage, option] of [['pump', 'failPump'], ['finalization', 'failFinalize']]) {
  test(`${stage} failure releases run state and preserves the original error`, async () => {
    const f = fixture({ [option]: true })
    await assert.rejects(f.run(), error => error === f.error)
    f.assertReleased()
    assert.deepEqual(f.counts(), { stopCount: 1, revokeCount: 1, settled: false })
  })
}

test('cleanup failures preserve the original error and still release run state', async () => {
  const f = fixture({ failSpawn: 2, failCleanup: true })
  await assert.rejects(f.run(), error => error === f.error)
  f.assertReleased()
  assert.deepEqual(f.counts(), { stopCount: 1, revokeCount: 1, settled: false })
})

test('successful execution returns child results and releases caches without cancellation', async () => {
  const f = fixture()
  const result = await f.run()
  assert.equal(result.status, 'completed')
  assert.equal(result.results[0].providerResult.summary, 'Child result')
  assert.equal(Object.hasOwn(result.results[0], 'subagentActivity'), false)
  f.assertReleased()
  assert.deepEqual(f.counts(), { stopCount: 0, revokeCount: 0, settled: false })
})

test('storage failure after admission releases caches omitted from the last readable graph', async () => {
  const f = fixture({ failReadAfterSpawn: true })
  const unrelated = { contextPacket: { ancestry: ['other_root', 'other_node'] }, workspaceAttempts: new Map() }
  f.executionInputs.set('other_node', unrelated)
  f.resultsByNode.set('other_node', { summary: 'Unrelated run' })
  await assert.rejects(f.run(), error => error === f.error)
  assert.equal(f.executionInputs.has('node_1'), false)
  assert.equal(f.resultsByNode.has('node_1'), false)
  assert.equal(f.executionInputs.get('other_node'), unrelated)
  assert.equal(f.resultsByNode.get('other_node').summary, 'Unrelated run')
  f.executionInputs.delete('other_node')
  f.resultsByNode.delete('other_node')
  f.assertReleased()
})

test('storage failure settles an admitted execution even when spawn never returns its identity', async () => {
  const f = fixture({ failReadAfterSpawn: true, failAfterAdmission: true, active: true })
  let returned = false
  const result = f.run().catch(error => { returned = true; return error })
  await f.cancellation
  for (let index = 0; index < 20; index += 1) await Promise.resolve()
  assert.equal(returned, false)
  assert.equal(f.executionInputs.size, 1)
  f.release()
  assert.equal(await result, f.error)
  f.assertReleased()
  assert.deepEqual(f.counts(), { stopCount: 1, revokeCount: 1, settled: true })
})
