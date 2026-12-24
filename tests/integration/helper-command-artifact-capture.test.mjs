// A helper's commands run in its workspace, so what they leave there (dependency, build and
// cache trees, git-ignored files) must never become staged changes, while the helper's edits still do.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import Database from 'better-sqlite3'

import { runMigrations } from '../../src/main/memory/db-migrations.mjs'
import { seedAgentWorkspace } from '../helpers/agent-runtime-fixtures.mjs'
import { createManagedAgentRuntime } from '../../src/main/agents/agent-managed-runtime.mjs'
import { createAgentProviderRegistry } from '../../src/main/agents/providers/agent-provider-registry.mjs'
import { createAddomManagedAgentAdapter } from '../../src/main/agents/providers/addom-managed-agent-adapter.mjs'

const write = (root, relative, content) => {
  fs.mkdirSync(path.dirname(path.join(root, relative)), { recursive: true })
  fs.writeFileSync(path.join(root, relative), content)
}

async function captureAfterHelper({ git }) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-helper-capture-'))
  const projectFolder = path.join(root, 'project')
  write(projectFolder, 'src/app.js', 'export const value = 1\n')
  write(projectFolder, 'build/config.js', 'export const tracked = 1\n')
  if (git) {
    write(projectFolder, '.gitignore', 'logs/\n*.cache\n')
    const gitRun = (...args) => execFileSync('git', ['-c', 'user.email=test@example.invalid', '-c', 'user.name=Test', ...args], { cwd: projectFolder, stdio: 'pipe' })
    gitRun('init', '-q')
    gitRun('add', '.')
    gitRun('commit', '-q', '-m', 'base')
  }
  const db = new Database(':memory:')
  db.pragma('foreign_keys=ON')
  runMigrations(db)
  seedAgentWorkspace(db)
  const adapters = createAgentProviderRegistry()
  adapters.register(createAddomManagedAgentAdapter({ runSingleAgentFn: async (_task, _role, _key, workspace) => {
    // The helper's edits.
    write(workspace, 'src/app.js', 'export const value = 2\n')
    write(workspace, 'src/new.js', 'export const added = true\n')
    if (git) write(workspace, 'build/config.js', 'export const tracked = 2\n')
    // What its commands left behind.
    write(workspace, 'node_modules/pkg/index.js', 'module.exports = 1\n')
    write(workspace, 'dist/bundle.js', 'bundle\n')
    write(workspace, '.venv/lib/site.py', 'x = 1\n')
    write(workspace, 'src/__pycache__/app.pyc', 'pyc')
    write(workspace, 'build/output.js', 'generated\n')
    write(workspace, 'logs/run.log', 'log line\n')
    write(workspace, 'src/data.cache', 'cached\n')
    return { status: 'completed', output: 'Done.', usage: null }
  } }))
  const runtime = createManagedAgentRuntime({ db, adapterRegistry: adapters, workspaceStorageRoot: path.join(root, 'workspaces') })
  try {
    await runtime.executeTaskGraph({
      projectId: 'project_01', threadId: 'thread_01', turnId: `capture-${git ? 'git' : 'plain'}`, rootTaskSummary: 'Capture',
      tasks: [{
        task: { task_id: 'capture-task', instruction: 'Edit and build.', injected_context: '', expected_output_format: 'text' },
        role: { id: 'worker', name: 'worker', providerId: 'deepseek', model: 'fixture', canWriteFiles: true },
        apiKey: '',
        projectFolder,
      }],
    })
    const [workspace] = runtime.workspaceManager.list({ status: 'reviewable' })
    const artifacts = await runtime.workspaceManager.captureArtifacts({ workspaceId: workspace.id })
    return { mode: workspace.mode, paths: artifacts.map((artifact) => artifact.path).sort() }
  } finally {
    await runtime.shutdown({ timeoutMs: 20 })
    db.close()
    fs.rmSync(root, { recursive: true, force: true })
  }
}

test('an overlay helper captures its source edits and none of the dependency or build trees its commands left', async () => {
  const { mode, paths } = await captureAfterHelper({ git: false })
  assert.equal(mode, 'local_overlay')
  // logs/ and *.cache are not excluded without git ignore rules; only the named trees are.
  assert.deepEqual(paths, ['logs/run.log', 'src/app.js', 'src/data.cache', 'src/new.js'])
})

test('a worktree helper also leaves git-ignored files out, and still captures an edit to a tracked file in build/', async () => {
  const { mode, paths } = await captureAfterHelper({ git: true })
  assert.equal(mode, 'local_worktree')
  assert.deepEqual(paths, ['build/config.js', 'src/app.js', 'src/new.js'])
})
