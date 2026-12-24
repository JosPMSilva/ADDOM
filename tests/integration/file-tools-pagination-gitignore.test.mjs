import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'fs'
import os from 'os'
import path from 'path'

import { grepFile, listDirectory, searchCode } from '../../src/main/tools/file-tools.mjs'

async function withTempProject(fn) {
  const projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-file-tools-'))
  try {
    return await fn(projectRoot)
  } finally {
    fs.rmSync(projectRoot, { recursive: true, force: true })
  }
}

function write(projectRoot, relPath, content = '') {
  const abs = path.join(projectRoot, relPath)
  fs.mkdirSync(path.dirname(abs), { recursive: true })
  fs.writeFileSync(abs, content, 'utf8')
}

function normalizeSlashes(text) {
  return String(text || '').replace(/\\/g, '/')
}

test('listDirectory respects .gitignore and supports depth/pagination', async () => {
  await withTempProject(async (projectRoot) => {
    write(projectRoot, '.gitignore', 'coverage/\ncustom-out/\n*.secret\n')
    write(projectRoot, 'src/app.js', 'console.log("ok")\n')
    write(projectRoot, 'src/deep/inner.js', 'export const x = 1\n')
    write(projectRoot, 'keep/readme.md', '# keep\n')
    write(projectRoot, 'coverage/skip.js', 'console.log("skip")\n')
    write(projectRoot, 'custom-out/build.js', 'console.log("skip")\n')
    write(projectRoot, 'root.secret', 'hidden\n')

    const rootListing = await listDirectory(projectRoot, { path: '.' })
    const rootNorm = normalizeSlashes(rootListing)
    assert.match(rootNorm, /\[dir\] keep/)
    assert.match(rootNorm, /\[dir\] src/)
    assert.doesNotMatch(rootNorm, /coverage/)
    assert.doesNotMatch(rootNorm, /custom-out/)
    assert.doesNotMatch(rootNorm, /root\.secret/)

    const nestedListing = await listDirectory(projectRoot, { path: '.', depth: 3, limit: 50 })
    const nestedNorm = normalizeSlashes(nestedListing)
    assert.match(nestedNorm, /\[dir\] src\/deep/)
    assert.match(nestedNorm, /\[file\] src\/app\.js/)
    assert.match(nestedNorm, /\[file\] src\/deep\/inner\.js/)

    const page1 = await listDirectory(projectRoot, { path: '.', depth: 2, limit: 2, offset: 0 })
    const page1Norm = normalizeSlashes(page1)
    assert.match(page1Norm, /Showing 2 entries from offset 0/)
    assert.match(page1Norm, /More entries available/)
    assert.match(page1Norm, /"offset":2/)

    const page2 = await listDirectory(projectRoot, { path: '.', depth: 2, limit: 2, offset: 2 })
    const page2Norm = normalizeSlashes(page2)
    assert.match(page2Norm, /Showing \d+ entries from offset 2/)
  })
})

test('listDirectory returns explicit output for empty directories', async () => {
  await withTempProject(async (projectRoot) => {
    const rootListing = await listDirectory(projectRoot, { path: '.' })
    assert.equal(rootListing, '0 entries: 0 folders, 0 files.\nDirectory is empty.')

    const pagedListing = await listDirectory(projectRoot, { path: '.', depth: 2, limit: 10 })
    assert.match(pagedListing, /Showing 0 entries from offset 0/)
    assert.match(pagedListing, /Directory is empty\./)
  })
})

test('searchCode respects .gitignore filtering for directories and files', async () => {
  await withTempProject(async (projectRoot) => {
    write(projectRoot, '.gitignore', 'coverage/\n*.secret\n')
    write(projectRoot, 'src/visible.js', 'const marker = "NEEDLE_TOKEN";\n')
    write(projectRoot, 'coverage/hidden.js', 'const marker = "NEEDLE_TOKEN";\n')
    write(projectRoot, 'notes.secret', 'NEEDLE_TOKEN\n')

    const output = normalizeSlashes(await searchCode(projectRoot, { query: 'NEEDLE_TOKEN' }))
    assert.match(output, /visible\.js:1:/)
    assert.doesNotMatch(output, /coverage\/hidden\.js/)
    assert.doesNotMatch(output, /notes\.secret/)
  })
})

test('searchCode supports pagination/continuation with offset and limit', async () => {
  await withTempProject(async (projectRoot) => {
    write(projectRoot, '.gitignore', '')
    for (let i = 0; i < 6; i += 1) {
      write(projectRoot, `src/f${String(i).padStart(2, '0')}.js`, `const needle_${i} = "PAGINATE_ME";\n`)
    }

    const first = normalizeSlashes(await searchCode(projectRoot, { query: 'PAGINATE_ME', limit: 3, offset: 0 }))
    assert.match(first, /Showing 3 match\(es\) .* offset 0 \(limit=3\)/)
    assert.match(first, /More matches available/)
    assert.match(first, /"offset":3/)
    assert.match(first, /src\/f00\.js:1:/)
    assert.match(first, /src\/f02\.js:1:/)
    assert.doesNotMatch(first, /src\/f03\.js:1:/)

    const second = normalizeSlashes(await searchCode(projectRoot, { query: 'PAGINATE_ME', limit: 3, offset: 3 }))
    assert.match(second, /Showing 3 match\(es\) .* offset 3 \(limit=3\)/)
    assert.match(second, /src\/f03\.js:1:/)
    assert.match(second, /src\/f05\.js:1:/)
    assert.doesNotMatch(second, /src\/f00\.js:1:/)
    assert.doesNotMatch(second, /More matches available/)
  })
})

test('searchCode rejects potentially catastrophic regex patterns', async () => {
  await withTempProject(async (projectRoot) => {
    write(projectRoot, '.gitignore', '')
    write(projectRoot, 'src/sample.js', 'const sample = "aaaaaaaaaaaaaaaaaaaaaaaa";\n')

    await assert.rejects(
      () => searchCode(projectRoot, { query: '(a+)+$', path: '.' }),
      /Unsafe regex for query/i,
    )
  })
})

test('grepFile rejects potentially catastrophic regex patterns', async () => {
  await withTempProject(async (projectRoot) => {
    write(projectRoot, 'src/sample.js', 'const sample = "aaaaaaaaaaaaaaaaaaaaaaaa";\n')

    await assert.rejects(
      () => grepFile(projectRoot, { path: 'src/sample.js', pattern: '(a+)+$' }),
      /Unsafe regex for pattern/i,
    )
  })
})

test('searchCode searches extensionless build files and selects them by name', async () => {
  await withTempProject(async (projectRoot) => {
    write(projectRoot, 'Dockerfile', 'FROM needle\n')
    write(projectRoot, 'Makefile', 'build: needle\n')
    write(projectRoot, 'code.js', 'const needle = 1\n')
    write(projectRoot, 'config/production.env', 'NEEDLE_URL=needle\n')

    const output = normalizeSlashes(await searchCode(projectRoot, { query: 'needle' }))
    assert.match(output, /Dockerfile:1: FROM needle/)
    assert.match(output, /Makefile:1: build: needle/)
    assert.match(output, /code\.js:1:/)
    assert.match(output, /config\/production\.env:1: NEEDLE_URL=needle/)

    const byName = normalizeSlashes(await searchCode(projectRoot, { query: 'needle', file_extensions: ['Dockerfile'] }))
    assert.match(byName, /Dockerfile:1:/)
    assert.doesNotMatch(byName, /code\.js/)
  })
})

test('searchCode refuses a file path and names grep_file for it', async () => {
  await withTempProject(async (projectRoot) => {
    write(projectRoot, 'code.js', 'const needle = 1\n')
    await assert.rejects(
      () => searchCode(projectRoot, { query: 'needle', path: 'code.js' }),
      /search_code needs a directory; "code\.js" is a file\. Use grep_file with path="code\.js"\./,
    )
  })
})

test('searchCode reports its scope and skipped files when nothing matches', async () => {
  await withTempProject(async (projectRoot) => {
    write(projectRoot, 'src/small.js', 'nothing here\n')
    fs.writeFileSync(path.join(projectRoot, 'src/latin1.js'), Buffer.from([0x6E, 0x65, 0x65, 0x64, 0x6C, 0x65, 0xE9, 0x0A]))

    const output = await searchCode(projectRoot, { query: 'needle' })
    assert.match(output, /^No matches found for: needle/)
    assert.match(output, /Searched: recognized source, config and build files in the project; ignored paths and hidden \(dot\) entries are not searched\./)
    assert.match(output, /Skipped: 1 file not UTF-8 text\./)
  })
})

test('searchCode continuation keeps the extension filter and literal mode', async () => {
  await withTempProject(async (projectRoot) => {
    for (let i = 0; i < 3; i += 1) write(projectRoot, `src/f${i}.ts`, 'a.b\n')
    write(projectRoot, 'src/other.js', 'a.b\n')

    const first = await searchCode(projectRoot, { query: 'a.b', file_extensions: ['.ts'], literal: true, limit: 2 })
    const hint = JSON.parse(first.match(/Re-run search_code with (\{.*\})\]/)[1])
    assert.deepEqual(hint.file_extensions, ['.ts'])
    assert.equal(hint.literal, true)
    assert.equal(hint.offset, 2)
  })
})

test('searchCode and grepFile match literally on request and reject an invalid regex', async () => {
  await withTempProject(async (projectRoot) => {
    write(projectRoot, 'src/a.js', 'fooxbar\nfoo.bar\nlist[foo\n')

    const asRegex = normalizeSlashes(await searchCode(projectRoot, { query: 'foo.bar' }))
    assert.match(asRegex, /a\.js:1: fooxbar/)
    const asLiteral = normalizeSlashes(await searchCode(projectRoot, { query: 'foo.bar', literal: true }))
    assert.doesNotMatch(asLiteral, /a\.js:1:/)
    assert.match(asLiteral, /a\.js:2: foo\.bar/)

    await assert.rejects(
      () => searchCode(projectRoot, { query: '[foo' }),
      /Invalid JavaScript regex in query: .*set literal=true to search the text as written\./,
    )
    assert.match(await searchCode(projectRoot, { query: '[foo', literal: true }), /a\.js:3: list\[foo/)

    await assert.rejects(
      () => grepFile(projectRoot, { path: 'src/a.js', pattern: '[foo' }),
      /Invalid JavaScript regex in pattern/,
    )
    const grepLiteral = await grepFile(projectRoot, { path: 'src/a.js', pattern: 'foo.bar', literal: true })
    assert.match(grepLiteral, /^1 match\(es\)/)
    assert.match(grepLiteral, /> 2\tfoo\.bar/)
  })
})
