import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { createAgentWorkspaceArtifacts } from '../../src/main/agents/workspaces/agent-workspace-artifacts.mjs'

test('capture resumes a partially persisted workspace without replacing existing artifact identities', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'addom-artifact-recovery-'))
  const saved = []
  let id = 0
  let fail = false
  const workspace = { id: 'workspace', run_id: 'run', node_id: 'node', attempt_id: 'attempt',
    mode: 'local_overlay', project_view_root: root, base_revision: 'base', ownership_json: '{}' }
  const db = { prepare(sql) {
    if (sql.includes('FROM agent_workspaces')) return { get: () => workspace }
    if (sql.includes('FROM agent_artifact_projections')) return {
      all: () => saved.map(artifact => ({ projection_json: JSON.stringify(artifact) })),
    }
    if (sql.includes('FROM agent_workspace_base_files')) return { all: () => [] }
    throw new Error(`Unexpected SQL: ${sql}`)
  } }
  const eventStore = {
    append(draft) { saved.push(draft.payload.artifact) },
    appendMany(drafts) {
      if (fail) throw new Error('Storage unavailable')
      saved.push(...drafts.map(draft => draft.payload.artifact))
    },
  }
  const create = () => createAgentWorkspaceArtifacts({ db, eventStore, idFactory: () => `artifact_${++id}` })
  try {
    await fs.writeFile(path.join(root, 'first.txt'), 'first')
    const [first] = await create().capture('workspace')
    await fs.writeFile(path.join(root, 'second.txt'), 'second')
    fail = true
    await assert.rejects(create().capture('workspace'), /Storage unavailable/)
    assert.equal(saved.length, 1)
    fail = false
    const recovered = await create().capture('workspace')
    assert.deepEqual(recovered.map(artifact => artifact.path), ['first.txt', 'second.txt'])
    assert.equal(recovered[0].id, first.id)
    assert.equal(saved.length, 2)
    assert.deepEqual(await create().capture('workspace'), recovered)
  } finally {
    await fs.rm(root, { recursive: true, force: true })
  }
})
