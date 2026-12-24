import '../helpers/network-guard.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { fork } from 'node:child_process'
import Database from 'better-sqlite3'
import { createManagedAgentRuntime } from '../../src/main/agents/agent-managed-runtime.mjs'
import { createAgentProviderRegistry } from '../../src/main/agents/providers/agent-provider-registry.mjs'
import { createAddomManagedAgentAdapter } from '../../src/main/agents/providers/addom-managed-agent-adapter.mjs'

const worker = fileURLToPath(new URL('../fixtures/managed-agent-capture-crash/worker.mjs', import.meta.url))
const guard = fileURLToPath(new URL('../helpers/network-guard.mjs', import.meta.url))

test('a provider result that completed before the process died during artifact capture survives the restart', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-capture-crash-'))
  const child = fork(worker, [root], { execArgv: ['--import', pathToFileURL(guard).href], stdio: ['ignore', 'ignore', 'pipe', 'ipc'] })
  let stderr = '', db, runtime
  child.stderr.on('data', data => { stderr += data })
  try {
    const checkpoint = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Checkpoint timeout: ' + stderr)), 15_000)
      child.once('message', message => { clearTimeout(timer); resolve(message) })
      child.once('exit', code => { clearTimeout(timer); reject(new Error(`Worker exited ${code}: ${stderr}`)) })
    })
    assert.equal(checkpoint.checkpoint, 'capture_pending')
    const exited = new Promise(resolve => child.once('exit', resolve))
    child.kill('SIGKILL')
    await exited
    db = new Database(path.join(root, 'runtime.db'))
    db.pragma('foreign_keys=ON')
    let providerCalls = 0
    const adapters = createAgentProviderRegistry()
    adapters.register(createAddomManagedAgentAdapter({ runSingleAgentFn: async () => { providerCalls++; throw new Error('Must not rerun') } }))
    runtime = createManagedAgentRuntime({ db, adapterRegistry: adapters, workspaceStorageRoot: path.join(root, 'workspaces') })
    await runtime.ready()
    const graph = runtime.repository.getRunGraph(checkpoint.attempt.run_id)
    const attempt = graph.attempts.find(row => row.id === checkpoint.attempt.id)
    assert.equal(attempt.status, 'completed')
    assert.equal(providerCalls, 0)
    const finals = graph.transcript.filter(row => row.kind === 'agent_final_message')
    assert.equal(finals.length, 1)
    assert.match(finals[0].payload.text, /Completed provider findings\./)
    assert.match(finals[0].payload.text, /artifact capture was interrupted/i)
    const [workspace] = runtime.workspaceManager.list({ runId: graph.run.id })
    assert.equal(finals[0].payload.artifactCaptureFailed, true)
    assert.equal(finals[0].payload.artifactWorkspaceId, workspace.id)
    assert.equal(fs.existsSync(path.join(workspace.projectViewRoot, 'draft.txt')), true)
    assert.deepEqual((await runtime.workspaceManager.captureArtifacts({ workspaceId: workspace.id })).map(row => row.path), ['draft.txt'])
    // A second restart finds nothing left to finish.
    await runtime.shutdown({ timeoutMs: 20 })
    runtime = createManagedAgentRuntime({ db, adapterRegistry: adapters, workspaceStorageRoot: path.join(root, 'workspaces') })
    await runtime.ready()
    assert.equal(runtime.repository.getRunGraph(graph.run.id).transcript.filter(row => row.kind === 'agent_final_message').length, 1)
  } finally {
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL')
    if (runtime) await runtime.shutdown({ timeoutMs: 20 })
    db?.close()
    fs.rmSync(root, { recursive: true, force: true })
  }
})
