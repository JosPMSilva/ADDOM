import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '..', '..')

function sourceFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) return sourceFiles(full)
    return /\.(mjs|cjs|js)$/.test(entry.name) ? [full] : []
  })
}

// "Ask before delegating" covers the agents the assistant decides to start
//. Pipelines and the council start only from a command the user typed,
// so that command is the user's own start and shows no card. If a model tool
// ever reaches these runners, it must go through the start card first.
test('pipelines and the council start only from the user\'s own command', () => {
  const runners = new Set(['pipeline-executor.mjs', 'council-mode.mjs'])
  const callers = sourceFiles(path.join(root, 'src', 'main'))
    .filter((file) => !runners.has(path.basename(file)))
    .filter((file) => /moa\/(pipeline-executor|council-mode)\.mjs['"]/.test(fs.readFileSync(file, 'utf8')))
    .map((file) => path.relative(root, file).split(path.sep).join('/'))
    .sort()
  // required-command.mjs runs them for the user's /pipeline, /review or /council send.
  assert.deepEqual(callers, ['src/main/chat/required-command.mjs'])
})
