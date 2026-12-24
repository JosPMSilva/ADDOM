import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

function readSource(relPath) {
  return fs.readFileSync(path.resolve(relPath), 'utf8')
}

test('clipboard helpers use the app bridge, then the modern clipboard API, without execCommand', () => {
  const helperSource = readSource('src/renderer/utils/clipboard-write.mjs')
  const copyBlockButtonSource = readSource('src/renderer/components/chat/CopyBlockButton.jsx')

  assert.match(helperSource, /window\.addom\?\.clipboard/)
  assert.match(helperSource, /navigator\?\.clipboard\?\.writeText/)
  assert.doesNotMatch(helperSource, /execCommand\('copy'\)/)
  assert.match(copyBlockButtonSource, /from '\.\.\/\.\.\/utils\/clipboard-write\.mjs'/)
  assert.doesNotMatch(copyBlockButtonSource, /execCommand\('copy'\)/)
})
