import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { executeTool } from '../../src/main/tools/fs-tool-executor.mjs'
import { runViewFileRange, VIEW_RANGE_MAX_OUTPUT_BYTES } from '../../src/main/tools/file-tools-history-and-find.mjs'

async function fixture(t, files) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'addom-range-read-'))
  t.after(() => fs.rm(root, { recursive: true, force: true, maxRetries: 5 }))
  for (const [name, content] of Object.entries(files)) await fs.writeFile(path.join(root, name), content)
  const fileRevisionContext = new Map()
  return { root, call: (name, input) => executeTool(root, name, input, { fileRevisionContext }).then(output => output?.result ?? output) }
}

const numberedLines = (count) => Array.from({ length: count }, (_, index) => `line ${index + 1} ${'x'.repeat(40)}`).join('\n')

test('a range of a file over 2 MB is read, and its revision lets a later write through', async t => {
  const content = numberedLines(60_000)
  assert.ok(Buffer.byteLength(content) > 2_097_152)
  const { call } = await fixture(t, { 'big.log': content })
  const view = await call('read_file', { path: 'big.log', start_line: 30_000, end_line: 30_002 })
  assert.equal(view, `big.log (lines 30000-30002 of 60000)\n30000\tline 30000 ${'x'.repeat(40)}\n30001\tline 30001 ${'x'.repeat(40)}\n30002\tline 30002 ${'x'.repeat(40)}`)
  await assert.rejects(call('read_file', { path: 'big.log' }),
    { message: 'File too large to read (> 1 MB): big.log. Use read_file with start_line and end_line to read it in line ranges.' })
  // The write guard compares the streamed revision; it neither refuses as unread nor as over a limit.
  assert.match(await call('write_file', { path: 'big.log', content: 'short\n' }), /big\.log/)
})

test('a range stops at the output limit and names the continuation', async t => {
  const content = Array.from({ length: 400 }, (_, index) => `${index + 1}`.padEnd(1000, '.')).join('\n')
  const { call } = await fixture(t, { 'wide.txt': content })
  const view = await call('read_file', { path: 'wide.txt', start_line: 1, end_line: 400 })
  // Header and note count toward the limit, so whole lines stop short of it.
  const shown = Number(view.match(/^wide\.txt \(lines 1-(\d+) of 400\)\n/)[1])
  assert.ok(view.length <= VIEW_RANGE_MAX_OUTPUT_BYTES && view.length > VIEW_RANGE_MAX_OUTPUT_BYTES - 1_100)
  assert.ok(view.endsWith(`[Stopped at line ${shown}: a range returns at most 501 lines and ${VIEW_RANGE_MAX_OUTPUT_BYTES} characters here. Continue with start_line=${shown + 1}.]`))
  const capped = await call('read_file', { path: 'wide.txt', start_line: 1, end_line: 2 })
  assert.doesNotMatch(capped, /Stopped at line/)
})

test('a very long line is cut at a character boundary and continues at the next column', async t => {
  const long = '€'.repeat(60_000)
  const { call } = await fixture(t, { 'min.js': `${long}\nafter\n` })
  const view = await call('read_file', { path: 'min.js', start_line: 1, end_line: 3 })
  const [header, first, note] = view.split('\n')
  assert.equal(header, 'min.js (lines 1-1 of 2)')
  const shown = first.slice('1\t'.length)
  assert.ok(!shown.includes('�'))
  assert.equal(Buffer.byteLength(shown) % 3, 0)
  assert.ok(view.length <= VIEW_RANGE_MAX_OUTPUT_BYTES)
  assert.equal(note, `[Line 1 continues: start_line=1 start_column=${shown.length + 1}. The line has 60000 characters.]`)
  const rest = await call('read_file', { path: 'min.js', start_line: 1, end_line: 3, start_column: shown.length + 1 })
  assert.equal(rest, `min.js (lines 1-2 of 2, line 1 from column ${shown.length + 1})\n1\t${'€'.repeat(60_000 - shown.length)}\n2\tafter`)
})

test('a multibyte character split across read chunks stays intact, and broken UTF-8 is refused', async t => {
  // Chunks are 64 KiB: the euro sign's three bytes straddle the first chunk edge.
  const { call } = await fixture(t, {
    'edge.txt': `${'a'.repeat(65_535)}€\nsecond`,
    'broken.txt': Buffer.concat([Buffer.from('ok\n'), Buffer.from([0xE2, 0x82])]),
  })
  const view = await call('read_file', { path: 'edge.txt', start_line: 1, end_line: 2 })
  assert.equal(view, `edge.txt (lines 1-2 of 2)\n1\t${'a'.repeat(65_535)}€\n2\tsecond`)
  await assert.rejects(call('read_file', { path: 'broken.txt', start_line: 1, end_line: 1 }), { code: 'file_not_text' })
})

test('a file that changes during the read is scanned again, and never recorded while it keeps changing', async t => {
  const { root } = await fixture(t, { 'live.log': 'one\ntwo\n' })
  const abs = path.join(root, 'live.log')
  const run = async (changesLeft) => {
    const recorded = []
    const watchedFs = {
      open: async (target, flags) => {
        const handle = await fs.open(target, flags)
        let reads = 0
        return {
          stat: () => handle.stat(),
          close: () => handle.close(),
          read: async (...args) => {
            const result = await handle.read(...args)
            if (reads++ === 0 && changesLeft-- > 0) await fs.appendFile(abs, 'more\n')
            return result
          },
        }
      },
    }
    const result = await runViewFileRange({
      fs: watchedFs, projectRoot: root, filePath: 'live.log', startLineInput: 1, endLineInput: 2,
      onRead: (_, scan) => recorded.push(scan.revision),
      helpers: {
        safePath: (projectRoot, filePath) => path.join(projectRoot, filePath),
        ensureNoSymlinkSegments: async () => {},
        statIfExists: (target) => fs.stat(target).catch(() => null),
      },
    })
    return { result, recorded }
  }

  const once = await run(1)
  assert.equal(once.recorded.length, 1)
  assert.doesNotMatch(once.result, /changed while it was read/)

  const always = await run(5)
  assert.deepEqual(always.recorded, [])
  assert.match(always.result, /\n\[The file changed while it was read, so this view may be inconsistent and no revision was recorded\. Read it again before editing it\.\]$/)
})

test('apply_patch refuses a file over 1 MB after a range read, and a patch delete still removes one', async t => {
  const content = numberedLines(60_000)
  const { root, call } = await fixture(t, { 'big.log': content, 'old.log': content })
  await call('read_file', { path: 'big.log', start_line: 1, end_line: 1 })
  const patch = ['*** Begin Patch', '*** Update File: big.log', '@@', `-line 1 ${'x'.repeat(40)}`, '+changed', '*** End Patch'].join('\n')
  await assert.rejects(call('apply_patch', { patch }), {
    code: 'apply_patch_file_too_large',
    message: `apply_patch refused big.log: the file is ${Buffer.byteLength(content)} bytes and patching is limited to 1 MB. Use read_file with start_line and end_line to inspect it. No files were changed.`,
  })
  assert.equal(await fs.readFile(path.join(root, 'big.log'), 'utf8'), content)
  await call('read_file', { path: 'old.log', start_line: 1, end_line: 1 })
  await call('apply_patch', { patch: '*** Begin Patch\n*** Delete File: old.log\n*** End Patch' })
  await assert.rejects(fs.stat(path.join(root, 'old.log')), { code: 'ENOENT' })
})

test('ranged read does not count a POSIX trailing newline as an extra empty line', async t => {
  const hundred = `${Array.from({ length: 100 }, (_, i) => `line ${i + 1}`).join('\n')}\n`
  const withBlankFinal = `${hundred}\n`
  const { call } = await fixture(t, { 'hundred.txt': hundred, 'blank-end.txt': withBlankFinal, 'single-nl.txt': '\n' })

  const partial = await call('read_file', { path: 'hundred.txt', start_line: 1, end_line: 20 })
  assert.match(partial, /^hundred\.txt \(lines 1-20 of 100\)\n1\tline 1\n/)

  const pastEnd = await call('read_file', { path: 'hundred.txt', start_line: 101, end_line: 105 })
  assert.equal(pastEnd, 'hundred.txt has 100 line(s); start_line 101 is past the end.')

  // Reading lines 1-100 of a 100-line file ending in '\n' covers the full file and authorizes write_file.
  const full = await call('read_file', { path: 'hundred.txt', start_line: 1, end_line: 100 })
  assert.match(full, /^hundred\.txt \(lines 1-100 of 100\)\n/)
  assert.match(full, /\n100\tline 100$/)
  assert.match(await call('write_file', { path: 'hundred.txt', content: 'replaced\n' }), /hundred\.txt/)

  // Two trailing newlines represent a genuine trailing blank line (101 lines, not 102).
  const blankEnd = await call('read_file', { path: 'blank-end.txt', start_line: 99, end_line: 105 })
  assert.equal(blankEnd, 'blank-end.txt (lines 99-101 of 101)\n99\tline 99\n100\tline 100\n101\t')

  // A 1-byte file containing only '\n' has 1 empty line, not 2.
  const singleNl = await call('read_file', { path: 'single-nl.txt', start_line: 1, end_line: 5 })
  assert.equal(singleNl, 'single-nl.txt (lines 1-1 of 1)\n1\t')
})
