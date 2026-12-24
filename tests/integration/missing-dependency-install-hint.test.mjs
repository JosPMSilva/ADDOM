import test from 'node:test'
import assert from 'node:assert/strict'
import { buildMissingDependencyInstallHint } from '../../src/main/chat/chat-error-hints.mjs'

test('an unknown executable gets consent guidance without a fake installation command', () => {
  const hint = buildMissingDependencyInstallHint({ command: 'unknown-tool --version' }, new Error('command not found: unknown-tool'))
  assert.match(hint, /Ask the user/)
  assert.doesNotMatch(hint, /appropriate package manager command|<package>|example:/)
  assert.match(hint, /unknown-tool --version/)
})

test('known dependency ecosystems retain concrete installation examples and consent', () => {
  const node = buildMissingDependencyInstallHint({ command: 'node app.mjs' }, new Error("Cannot find module 'example-dependency'"))
  const python = buildMissingDependencyInstallHint({ command: 'python app.py' }, new Error("ModuleNotFoundError: No module named 'example_dependency'"))
  assert.match(node, /npm install example-dependency/)
  assert.match(python, /python -m pip install example_dependency/)
  for (const hint of [node, python]) assert.match(hint, /If approved/)
  assert.equal(buildMissingDependencyInstallHint({}, 'some unrelated error'), '')
})

test('a missing local file is not reported as a dependency to install', () => {
  for (const message of ["Cannot find module './helper.mjs'", "Cannot find module '../lib/util'", "Cannot find module 'C:\\work\\app\\missing.js'", "Cannot find module '/srv/app/missing.js'"]) {
    assert.equal(buildMissingDependencyInstallHint({ command: 'node app.mjs' }, new Error(message)), '', message)
  }
  assert.equal(buildMissingDependencyInstallHint({ command: 'python app.py' }, new Error("No module named '.sibling'")), '')
})
