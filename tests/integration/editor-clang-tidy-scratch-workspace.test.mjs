import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createClangTidyScratchWorkspace } from '../../src/main/ipc-handlers/editor-format-scratch-workspaces.mjs'

const REAL_DATABASE = JSON.stringify([
  { directory: '@ROOT@', command: 'clang++ -c src/foo.cpp', file: 'src/foo.cpp' },
  { directory: '@ROOT@', command: 'clang++ -c src/bar.cpp', file: 'src/bar.cpp' },
], null, 2)

function makeProject(contextSegments = ['build']) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'addom-scratch-test-')))
  fs.mkdirSync(path.join(root, 'src'), { recursive: true })
  fs.writeFileSync(path.join(root, 'src', 'foo.cpp'), 'int main() { return 0; }\n')
  fs.writeFileSync(path.join(root, '.clang-tidy'), 'Checks: "-*,bugprone-*"\n')
  const contextRoot = path.join(root, ...contextSegments)
  fs.mkdirSync(contextRoot, { recursive: true })
  const dbPath = path.join(contextRoot, 'compile_commands.json')
  fs.writeFileSync(dbPath, REAL_DATABASE.replaceAll('@ROOT@', root.split(path.sep).join('/')))
  fs.writeFileSync(path.join(contextRoot, 'artifact.o'), 'object bytes')
  return { root, contextRoot, dbPath }
}

function snapshot(dir) {
  const out = {}
  const walk = (current) => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name)
      if (entry.isDirectory()) walk(full)
      else out[path.relative(dir, full)] = fs.readFileSync(full, 'utf8')
    }
  }
  walk(dir)
  return out
}

function runScratch(project) {
  const absPath = path.join(project.root, 'src', 'foo.cpp')
  return createClangTidyScratchWorkspace({
    projectRoot: project.root,
    relFilePath: 'src/foo.cpp',
    absPath,
    content: 'int main() { return 1; }\n',
    language: 'cpp',
    configRoot: project.root,
    compileContext: { kind: 'compile_commands', path: project.dbPath, root: project.contextRoot },
  })
}

for (const segments of [['build'], ['out', 'debug']]) {
  test(`clang-tidy scratch workspace never writes through to the real ${segments.join('/')} compilation database`, () => {
    const project = makeProject(segments)
    const before = snapshot(project.root)
    const scratch = runScratch(project)
    try {
      assert.deepEqual(snapshot(project.root), before)

      const scratchDb = path.join(scratch.scratchContextRoot, 'compile_commands.json')
      const parsed = JSON.parse(fs.readFileSync(scratchDb, 'utf8'))
      assert.equal(parsed.length, 1)
      assert.equal(parsed[0].file, scratch.scratchFilePath)

      // The scratch context directory must be real, not an alias of the project.
      assert.equal(fs.lstatSync(scratch.scratchContextRoot).isSymbolicLink(), false)
      assert.ok(fs.realpathSync(scratch.scratchContextRoot).startsWith(fs.realpathSync(scratch.scratchRoot)))
    } finally {
      scratch.cleanup()
      fs.rmSync(project.root, { recursive: true, force: true })
    }
  })
}

test('clang-tidy scratch workspace keeps other build outputs reachable from the scratch context', () => {
  const project = makeProject(['build'])
  const scratch = runScratch(project)
  try {
    assert.equal(fs.readFileSync(path.join(scratch.scratchContextRoot, 'artifact.o'), 'utf8'), 'object bytes')
  } finally {
    scratch.cleanup()
    fs.rmSync(project.root, { recursive: true, force: true })
  }
})

test('clang-tidy scratch cleanup leaves the project untouched', () => {
  const project = makeProject(['build'])
  const before = snapshot(project.root)
  const scratch = runScratch(project)
  scratch.cleanup()
  try {
    assert.deepEqual(snapshot(project.root), before)
    assert.equal(fs.existsSync(scratch.scratchRoot), false)
  } finally {
    fs.rmSync(project.root, { recursive: true, force: true })
  }
})
