import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { buildRunCommandPolicySummary } from '../../src/main/tools/command-tools-core.mjs'

test('a bare name that links out of the project counts as a path outside it', (t) => {
  const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'addom-linked-name-')))
  t.after(() => fs.rmSync(base, { recursive: true, force: true }))
  const project = path.join(base, 'project')
  const outside = path.join(base, 'outside')
  for (const folder of [path.join(project, 'inside'), outside]) fs.mkdirSync(folder, { recursive: true })
  // A junction needs no special rights on Windows; elsewhere the type is ignored.
  fs.symlinkSync(outside, path.join(project, 'linked'), 'junction')
  fs.symlinkSync(path.join(project, 'inside'), path.join(project, 'near'), 'junction')
  const outsidePaths = (command, shell = 'powershell') => buildRunCommandPolicySummary(project, { command, shell }).pathRefs.resolvedExternalPaths

  for (const command of ['ls linked', 'ls ./linked', 'ls "linked"', 'cd linked']) {
    assert.deepEqual(outsidePaths(command).map((value) => value.toLowerCase()), [outside.toLowerCase()], command)
  }
  assert.equal(outsidePaths('ls linked', 'bash').length, 1)
  for (const command of ['ls near', 'ls inside', 'ls missing', 'echo linked', 'git status', 'ls nul']) {
    assert.deepEqual(outsidePaths(command), [], command)
  }
})
