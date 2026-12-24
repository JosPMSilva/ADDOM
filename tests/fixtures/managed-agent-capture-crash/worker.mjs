import fs, { promises as fsp } from 'node:fs'
import path from 'node:path'
import Database from 'better-sqlite3'
import { runMigrations } from '../../../src/main/memory/db-migrations.mjs'
import { seedAgentWorkspace } from '../../helpers/agent-runtime-fixtures.mjs'
import { createManagedAgentRuntime } from '../../../src/main/agents/agent-managed-runtime.mjs'
import { createAgentProviderRegistry } from '../../../src/main/agents/providers/agent-provider-registry.mjs'
import { createAddomManagedAgentAdapter } from '../../../src/main/agents/providers/addom-managed-agent-adapter.mjs'

// Runs one managed child to provider completion, then parks the artifact scan forever and
// reports the checkpoint, so the parent can kill this process mid-capture.
const root = path.resolve(process.argv[2])
const projectFolder = path.join(root, 'project'), storage = path.join(root, 'workspaces')
fs.mkdirSync(projectFolder, { recursive: true })
const db = new Database(path.join(root, 'runtime.db'))
db.pragma('journal_mode=WAL'); db.pragma('foreign_keys=ON')
runMigrations(db); seedAgentWorkspace(db)
let armed = false
const originalReadDir = fsp.readdir
fsp.readdir = async function(dir, ...args) {
  if (armed && path.resolve(String(dir)).startsWith(storage + path.sep)) {
    armed = false
    const attempt = db.prepare("SELECT id,run_id FROM agent_attempts WHERE status='running' LIMIT 1").get()
    process.send?.({ checkpoint: 'capture_pending', attempt })
    return new Promise(() => {})
  }
  return originalReadDir.call(fsp, dir, ...args)
}
const adapters = createAgentProviderRegistry()
adapters.register(createAddomManagedAgentAdapter({ runSingleAgentFn: async (_task, _role, _key, workspace) => {
  fs.writeFileSync(path.join(workspace, 'draft.txt'), 'Local draft')
  armed = true
  return { status: 'completed', output: 'Completed provider findings.', rawOutput: 'Completed provider findings.', usage: null }
} }))
const runtime = createManagedAgentRuntime({ db, adapterRegistry: adapters, workspaceStorageRoot: storage })
await runtime.executeTaskGraph({ projectId: 'project_01', threadId: 'thread_01', turnId: 'crash-turn', rootTaskSummary: 'Capture crash',
  tasks: [{ task: { task_id: 'crash-task', instruction: 'Inspect a local fixture.', injected_context: '', expected_output_format: 'text' },
    role: { id: 'worker', name: 'worker', providerId: 'deepseek', model: 'fixture', canWriteFiles: true }, apiKey: '', projectFolder }] })
process.send?.({ checkpoint: 'capture_finished' })
