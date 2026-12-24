import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createWorkspaceFileWatcher } from '../../src/main/workspace/file-watcher.mjs'
import { listProjectTree } from '../../src/main/ipc-handlers/file-tree-listing.mjs'

for (const allowRecursive of [true, false]) test(`internal staging files stay hidden (recursive=${allowRecursive})`, { timeout: 5_000 }, async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-save-visibility-'))
  let ready
  const readiness = new Promise(resolve => { ready = resolve })
  const events = [], watcher = createWorkspaceFileWatcher({ allowRecursive,
    onChange: event => events.push(event.filePath),
    onStatus: status => { if (!status.isScanning && status.watchedCount > 0) ready() },
  })
  t.after(async () => { await watcher.dispose(); fs.rmSync(root, { recursive: true, force: true }) })
  watcher.setProjectPath(root)
  await readiness
  const staging = '.doc.txt.addom-save-123-abcdef'
  fs.writeFileSync(path.join(root, staging), '')
  fs.writeFileSync(path.join(root, '.doc.txt.addom-save-not-generated'), 'user file')
  fs.writeFileSync(path.join(root, 'doc.txt'), 'real change')
  const tree = await listProjectTree(root)
  assert.deepEqual(tree.map(node => node.name).sort(), ['.doc.txt.addom-save-not-generated', 'doc.txt'])
  const deadline = Date.now() + 2_000
  while (!events.includes('doc.txt') && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 20))
  assert.ok(events.includes('doc.txt'))
  assert.ok(!events.includes(staging))
})
