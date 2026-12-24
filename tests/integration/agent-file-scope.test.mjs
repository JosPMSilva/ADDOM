import assert from 'node:assert/strict'
import test from 'node:test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import Database from 'better-sqlite3'
import { makeAgentNode, seedAgentWorkspace } from '../helpers/agent-runtime-fixtures.mjs'
import { validateAgentNode } from '../../src/common/agents/agent-node-contract.mjs'
import { createManagedAgentRuntime } from '../../src/main/agents/agent-managed-runtime.mjs'
import { createAgentProviderRegistry } from '../../src/main/agents/providers/agent-provider-registry.mjs'
import { createAddomManagedAgentAdapter } from '../../src/main/agents/providers/addom-managed-agent-adapter.mjs'
import { projectAgentEvent, projectAgentNode } from '../../src/main/agents/agent-run-renderer-projection.mjs'
import { createAgentRunQueryService } from '../../src/main/agents/agent-run-query-service.mjs'
import { runMigrations } from '../../src/main/memory/db-migrations.mjs'
import { resolveAgentRuntimeTooling } from '../../src/main/moa/agent-runtime-tooling.mjs'
import { applyAgentEventBatch, createAgentRunState } from '../../src/renderer/store/agents/agent-run-reducer.mjs'

const writePolicy = { agentWriteAccessEnabled: true, agentWriteMode: 'staged' }

test('file scope matches the actual helper write-tool gate, including every narrowing condition', () => {
  const cases = [
    [{}, {}, 'read_only'],
    [{ canWriteFiles: true }, { policy: writePolicy }, 'staged_changes'],
    [{ canWriteFiles: true }, { policy: { ...writePolicy, agentWriteAccessEnabled: false } }, 'read_only'],
    [{ canWriteFiles: false }, { policy: writePolicy }, 'read_only'],
    [{ canWriteFiles: true }, { policy: writePolicy, agentWriteAccessRequested: false }, 'read_only'],
    ...['local_overlay', 'local_worktree', 'local_shared_read', 'remote_provider_workspace', 'opaque_no_write_surface'].map(mode => [
      { canWriteFiles: true }, { policy: writePolicy, agentWorkspace: { mode } },
      ['local_overlay', 'local_worktree'].includes(mode) ? 'staged_changes' : 'read_only',
    ]),
  ]
  for (const [role, runtime, expected] of cases) {
    const tooling = resolveAgentRuntimeTooling(role, runtime)
    assert.equal(tooling.fileScope, expected)
    for (const name of ['write_file', 'apply_patch', 'create_directory']) {
      assert.equal(Boolean(tooling.agentTools[name]), expected === 'staged_changes', name)
    }
  }
})

test('file scope is bounded, optional for old nodes, and never inferred from permissions or prose', () => {
  const old = makeAgentNode({ taskSummary: 'You may write files.', metadata: { fileScope: 'staged_changes' } })
  assert.equal(Object.hasOwn(validateAgentNode(old), 'fileScope'), false)
  assert.equal(projectAgentNode(old).fileScope, null)
  for (const fileScope of ['read_only', 'staged_changes', null]) {
    const node = validateAgentNode({ ...old, fileScope })
    assert.equal(projectAgentNode(node).fileScope, fileScope)
  }
  for (const fileScope of ['all', 'read_write', 'constructor', {}, ['staged_changes']]) {
    assert.throws(() => validateAgentNode({ ...old, fileScope }), /fileScope/)
    assert.equal(projectAgentNode({ ...old, fileScope }).fileScope, null)
  }
})

test('managed file scopes survive committed events, renderer state and recreated snapshot queries', async () => {
  const db = new Database(':memory:')
  runMigrations(db); seedAgentWorkspace(db)
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-file-scope-'))
  const projectFolder = path.join(folder, 'project')
  fs.mkdirSync(projectFolder)
  const registry = createAgentProviderRegistry()
  const observed = new Map()
  registry.register(createAddomManagedAgentAdapter({ runSingleAgentFn: async (task, role, _key, _folder, _emit, _signal, runtime) => {
    const tools = resolveAgentRuntimeTooling(role, runtime)
    observed.set(task.task_id, tools.agentTools.write_file ? 'staged_changes' : 'read_only')
    return { status: 'completed', output: 'Fixture findings.', usage: null, stagedChanges: [] }
  } }))
  const runtime = createManagedAgentRuntime({ db, adapterRegistry: registry, workspaceStorageRoot: path.join(folder, 'workspaces') })
  const live = []
  runtime.eventStore.subscribe(events => live.push(...events.map(projectAgentEvent)))
  try {
    const cases = [
      ['writer', true, { policy: writePolicy }],
      ['reader', false, { policy: writePolicy }],
      ['policy_disabled', true, { policy: { ...writePolicy, agentWriteAccessEnabled: false } }],
      ['task_disabled', true, { policy: writePolicy, agentWriteAccessRequested: false }],
    ]
    const result = await runtime.executeTaskGraph({ projectId: 'project_01', threadId: 'thread_01', turnId: 'scope',
      rootTaskSummary: 'Inspect scope.', tasks: cases.map(([id, canWriteFiles, agentRuntime]) => ({
        task: { task_id: id, instruction: 'Inspect scope.' }, role: { id, name: id, providerId: 'anthropic', model: 'fixture', canWriteFiles },
        apiKey: '', projectFolder, agentRuntime,
      })) })
    const graph = runtime.repository.getRunGraph(result.runId)
    const state = applyAgentEventBatch(createAgentRunState(), live)
    const query = () => createAgentRunQueryService({ db, repository: runtime.repository }).getRun({
      projectId: 'project_01', threadId: 'thread_01', runId: result.runId,
    })
    const saved = query()
    assert.deepEqual(query(), saved)
    for (const entry of result.results) {
      assert.equal(entry.providerResult.status, 'completed')
      const node = graph.nodes.find(node => node.id === entry.node.id)
      const expected = node.taskId === 'writer' ? 'staged_changes' : 'read_only'
      assert.equal(observed.get(node.taskId), expected)
      assert.equal(node.fileScope, expected)
      assert.equal(state.nodesById[node.id].fileScope, expected)
      assert.equal(saved.nodes.find(item => item.id === node.id).fileScope, expected)
      const created = live.find(event => event.payload?.node?.id === node.id)
      assert.equal(created.payload.node.fileScope, expected, 'scope exists from admission, before the final event')
    }
    assert.equal(saved.nodes.find(node => !node.parentNodeId).fileScope, null, 'root permission mode is not a helper file scope')
  } finally {
    await runtime.shutdown()
    db.close()
    fs.rmSync(folder, { recursive: true, force: true })
  }
})
