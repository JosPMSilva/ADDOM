import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { createAgentStagedOverlay } from '../../src/main/agents/workspaces/agent-staged-overlay.mjs'
import { createManagedRuntimeShutdown } from '../../src/main/agents/agent-managed-runtime-shutdown.mjs'

function scratch(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-ws-retention-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  return root
}

test('a duplicate overlay preparation fails without deleting the existing workspace', async (t) => {
  const root = scratch(t)
  const projectRoot = path.join(root, 'project')
  fs.mkdirSync(projectRoot)
  fs.writeFileSync(path.join(projectRoot, 'a.txt'), 'a')
  const overlay = createAgentStagedOverlay({ storageRoot: path.join(root, 'ws') })

  const first = await overlay.create({ workspaceId: 'w1', projectRoot })
  fs.writeFileSync(path.join(first.workspaceRoot, 'agent-work.txt'), 'precious')

  await assert.rejects(overlay.create({ workspaceId: 'w1', projectRoot }), { code: 'EEXIST' })
  assert.equal(fs.readFileSync(path.join(first.workspaceRoot, 'agent-work.txt'), 'utf8'), 'precious')
})

test('a failed first preparation still cleans up its own partial copy', async (t) => {
  const root = scratch(t)
  const projectRoot = path.join(root, 'project')
  fs.mkdirSync(projectRoot)
  fs.writeFileSync(path.join(projectRoot, 'a.txt'), 'a')
  const overlay = createAgentStagedOverlay({ storageRoot: path.join(root, 'ws') })
  await assert.rejects(overlay.create({ workspaceId: 'w2', projectRoot: path.join(root, 'missing') }))
  assert.equal(fs.existsSync(path.join(root, 'ws', 'w2')), false)
})

function shutdownHarness({ settles }) {
  const calls = { cleaned: [], captured: [], interrupted: [] }
  const workspace = { id: 'w1', runId: 'r1', attemptId: 'a1' }
  const execution = settles ? Promise.resolve() : new Promise(() => {})
  const shutdown = createManagedRuntimeShutdown({
    activeExecutions: new Map([['a1', execution]]),
    controlService: { stopRun() {} },
    workspaceCleanup: { cleanupWorkspace: async (id) => { calls.cleaned.push(id) } },
    workspaceManager: {
      beginShutdown: async () => ({ discardedWorkspaceIds: [] }),
      list: () => [workspace],
      captureArtifacts: async ({ workspaceId }) => { calls.captured.push(workspaceId) },
      markTerminal: () => ({ id: 'w1', status: 'interrupted' }),
      markInterrupted: ({ workspaceId, reason }) => { calls.interrupted.push({ workspaceId, reason }) },
    },
  })
  return { shutdown, calls }
}

test('shutdown keeps workspaces whose execution is still running after the timeout', async () => {
  const { shutdown, calls } = shutdownHarness({ settles: false })
  const result = await shutdown({ timeoutMs: 20 })
  assert.equal(result.timedOut, true)
  assert.deepEqual(calls.cleaned, [])
  assert.equal(calls.interrupted[0].workspaceId, 'w1')
})

test('shutdown still cleans up workspaces once their executions have settled', async () => {
  const { shutdown, calls } = shutdownHarness({ settles: true })
  const result = await shutdown({ timeoutMs: 1000 })
  assert.equal(result.timedOut, false)
  assert.deepEqual(calls.cleaned, ['w1'])
})
