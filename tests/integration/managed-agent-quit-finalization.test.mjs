import test from 'node:test'
import assert from 'node:assert/strict'
import Database from 'better-sqlite3'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createManagedAgentRuntime } from '../../src/main/agents/agent-managed-runtime.mjs'
import { createAddomManagedAgentAdapter } from '../../src/main/agents/providers/addom-managed-agent-adapter.mjs'
import { createAgentProviderRegistry } from '../../src/main/agents/providers/agent-provider-registry.mjs'
import { runMigrations } from '../../src/main/memory/db-migrations.mjs'
import { seedAgentWorkspace } from '../helpers/agent-runtime-fixtures.mjs'
import { executeDelegation } from '../../src/main/tools/agent-executor.mjs'
import { createChatRunRegistry } from '../../src/main/chat/chat-run-registry.mjs'
import { createTurnLifecycle } from '../../src/main/chat/turn-lifecycle.mjs'

test('quit reaches the real managed runtime with its reason and keeps the root interrupted', { timeout: 20_000 }, async () => {
  const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-quit-finalization-'))
  const db = new Database(':memory:')
  const project = path.join(fixture, 'project')
  fs.mkdirSync(project)
  const started = Promise.withResolvers()
  let runtime, execution
  const adapters = createAgentProviderRegistry()
  adapters.register(createAddomManagedAgentAdapter({ runSingleAgentFn: async (_task, _role, _key, _folder, _send, signal) => {
    started.resolve()
    await new Promise((resolve, reject) => {
      if (signal.aborted) return reject(new Error(String(signal.reason)))
      signal.addEventListener('abort', () => reject(new Error(String(signal.reason))), { once: true })
    })
  } }))
  const events = []
  const registry = createChatRunRegistry({ appendEvent: (_thread, event) => events.push(event),
    hasTerminal: () => events.some(event => ['turn_completed', 'turn_cancelled', 'turn_interrupted'].includes(event.kind)) })
  const loop = { loopKey: 'quit', projectId: 'project_01', threadId: 'thread_01', turnId: 'quit-turn', abortController: new AbortController() }
  const lifecycle = createTurnLifecycle({ loop, threadId: loop.threadId, turnId: loop.turnId,
    send: () => {}, persistTimelineEvent: (kind, event) => events.push({ ...event, kind }) })
  try {
    runMigrations(db)
    seedAgentWorkspace(db)
    db.prepare('UPDATE workspace_projects SET path=?').run(project)
    runtime = createManagedAgentRuntime({ db, adapterRegistry: adapters, workspaceStorageRoot: path.join(fixture, 'workspaces') })
    registry.register(loop)
    lifecycle.sendTurnState('started', { startedAt: Date.now() - 30_000 })
    execution = executeDelegation(
      [{ task_id: 'review', agent_role_id: 'reviewer', instruction: 'Review.', injected_context: 'Fixture.', expected_output_format: 'Summary' }],
      [{ id: 'reviewer', name: 'Reviewer', providerId: 'anthropic', model: 'fixture' }], () => 'fixture', project,
      () => {}, loop.abortController.signal,
      { projectId: loop.projectId, threadId: loop.threadId, turnId: loop.turnId, managedAgentRuntime: runtime,
        policy: { requireConfiguredApiKey: false } },
    ).finally(() => { lifecycle.sendCancelled(loop.cancelReason); registry.settle(loop.loopKey, loop) })
    await Promise.race([started.promise, execution.then((result) => assert.fail(`Agent did not start: ${result.debugText}`))])
    const results = await Promise.all([registry.interruptAndWait(), runtime.shutdown({ reason: 'application_quit' }), execution])
    assert.equal(results[0].timedOut, 0)
    const envelope = results[2]
    const graph = runtime.repository.getRunGraph(envelope.agentRunId)
    assert.equal(graph.run.completionReason, 'application_quit')
    assert.equal(graph.run.status, 'cancelled')
    assert.ok(graph.attempts.every((attempt) => attempt.stopReason === 'application_quit'))
    assert.equal(envelope.status, 'cancelled')
    assert.equal(envelope.summary.failed, 0)
    assert.equal(envelope.agents[0].status, 'aborted')
    assert.deepEqual(events.map((event) => event.kind), ['turn_started', 'turn_interrupted'])
  } finally {
    loop.abortController.abort('application_quit')
    await runtime?.shutdown({ reason: 'application_quit' })
    await execution
    db.close()
    assert.equal(path.dirname(path.resolve(fixture)), path.resolve(os.tmpdir()))
    assert.match(path.basename(fixture), /^addom-quit-finalization-/)
    fs.rmSync(fixture, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  }
})
