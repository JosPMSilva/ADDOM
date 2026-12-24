import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveShortToolIdentity } from '../../src/renderer/components/chat/live-execution-stream-labels.mjs'

// The backslash in the pattern plan_document_write\( is not a folder separator. A query, pattern or
// url is shown as written; only a real path is shortened.
test('search patterns keep their backslashes and slashes', () => {
  assert.equal(resolveShortToolIdentity('search', 'pattern: plan_document_write\\('), 'plan_document_write\\(')
  assert.equal(resolveShortToolIdentity('search', 'pattern: \\bseal\\b'), '\\bseal\\b')
  assert.equal(resolveShortToolIdentity('search', 'query: foo/bar'), 'foo/bar')
  assert.equal(resolveShortToolIdentity('search', 'foo/bar'), 'foo/bar')
  assert.equal(resolveShortToolIdentity('web', 'url: https://example.com/docs/page'), 'https://example.com/docs/page')
})

// search_code can send the bare query \.append\( (no "query:" prefix). One leading backslash is a
// regex escape, not a path root, so the label keeps the whole pattern.
test('a bare pattern that starts with a backslash is not read as a path', () => {
  assert.equal(resolveShortToolIdentity('search', '\\.append\\('), '\\.append\\(')
  assert.equal(resolveShortToolIdentity('search', '\\bseal\\b'), '\\bseal\\b')
  assert.equal(resolveShortToolIdentity('search', '\\\\server\\share\\src'), 'src')
})

test('absolute search roots keep only their leaf name', () => {
  assert.equal(resolveShortToolIdentity('search', 'C:\\work\\project\\src'), 'src')
  assert.equal(resolveShortToolIdentity('search', 'path: /home/user/project/lib'), 'lib')
  assert.equal(resolveShortToolIdentity('search', '/srv/app/tests'), 'tests')
})
