import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { executeTool } from '../../src/main/tools/fs-tool-executor.mjs'
import { searchCode } from '../../src/main/tools/file-tools.mjs'
import { budgetToolResultForModel, resolveRouteToolResultBudgetChars } from '../../src/main/tools/tool-result-budget.mjs'
import { resolveProviderPromptBudgetProfile } from '../../src/main/chat/provider-prompt-budget-profile.mjs'
import { agentToolResultBudgetChars } from '../../src/main/moa/agent-tool-results.mjs'
import { resolveToolFailureDiagnostics } from '../../src/main/chat/tool-failure-classifier.mjs'
import { buildExplorationToolCallBatchSignature } from '../../src/main/chat/repeated-tool-call-guard.mjs'
import { disposeFileToolWorker } from '../../src/main/tools/file-tools-worker-runner.mjs'

test.after(() => disposeFileToolWorker())

async function fixture(t, files) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'addom-large-file-'))
  t.after(() => fs.rm(root, { recursive: true, force: true, maxRetries: 5 }))
  for (const [name, content] of Object.entries(files)) {
    await fs.mkdir(path.dirname(path.join(root, name)), { recursive: true })
    await fs.writeFile(path.join(root, name), content)
  }
  const fileRevisionContext = new Map()
  const call = (name, input, options = {}) => executeTool(root, name, input, { fileRevisionContext, ...options })
    .then(output => output?.result ?? output)
  return { root, call }
}

const ROUTE = { providerId: 'anthropic', model: 'claude-sonnet-4-6' }

test('a range read fits the route budget, so the budget never cuts it', async t => {
  const budget = resolveRouteToolResultBudgetChars({ ...ROUTE, toolName: 'read_file' })
  assert.equal(budget, 40_000)
  const content = Array.from({ length: 600 }, (_, index) => `${index + 1} ${'y'.repeat(98)}`).join('\n')
  const { call } = await fixture(t, { 'wide.txt': content })
  const view = await call('read_file', { path: 'wide.txt', start_line: 1, end_line: 600 }, { toolResultBudgetChars: budget })
  const shown = Number(view.match(/^wide\.txt \(lines 1-(\d+) of 600\)/)[1])
  assert.ok(shown > 350 && shown < 450)
  assert.ok(view.endsWith(`Continue with start_line=${shown + 1}.]`))
  const budgeted = budgetToolResultForModel({
    ...ROUTE,
    toolName: 'read_file',
    result: view,
    promptBudgetProfile: resolveProviderPromptBudgetProfile({ providerId: ROUTE.providerId, modelId: ROUTE.model }),
  })
  assert.equal(budgeted.omittedChars, 0)
  assert.equal(budgeted.resultText, view)
})

test('helper runs pass their route budget to range reads only inside an owned result scope', () => {
  assert.equal(agentToolResultBudgetChars({ agentToolResultScope: { projectRoot: '.' } }, { ...ROUTE, toolName: 'read_file' }), 40_000)
  assert.equal(agentToolResultBudgetChars({}, { ...ROUTE, toolName: 'read_file' }), 0)
})

test('a long line is paged by start_column until it ends, without losing a character', async t => {
  const line = Array.from({ length: 3_000 }, (_, index) => (index % 7 === 0 ? '😀' : String.fromCharCode(97 + (index % 26)))).join('')
  const { call } = await fixture(t, { 'min.js': `${line}\nafter` })
  let column = 1
  let joined = ''
  for (let page = 0; page < 10; page += 1) {
    const view = await call('read_file', { path: 'min.js', start_line: 1, end_line: 1, start_column: column }, { toolResultBudgetChars: 1_000 })
    assert.ok(view.length <= 1_000 - 200)
    const [, body] = view.split('\n')
    joined += body.slice('1\t'.length)
    const next = view.match(/\[Line 1 continues: start_line=1 start_column=(\d+)\. The line has 3000 characters\.\]$/)
    if (!next) break
    column = Number(next[1])
  }
  assert.equal(joined, line)
  assert.match(await call('read_file', { path: 'min.js', start_line: 1, end_line: 1, start_column: 3_001 }),
    /^min\.js line 1 has 3000 character\(s\); start_column 3001 is past its end\.$/)
})

test('start_column counts characters across a read chunk edge', async t => {
  // Read chunks are 64 KiB: the emoji's four bytes straddle the first edge.
  const { call } = await fixture(t, { 'edge.txt': `${'a'.repeat(65_534)}😀bc\nnext` })
  assert.equal(await call('read_file', { path: 'edge.txt', start_line: 1, end_line: 2, start_column: 65_535 }),
    'edge.txt (lines 1-2 of 2, line 1 from column 65535)\n1\t😀bc\n2\tnext')
  assert.equal(await call('read_file', { path: 'edge.txt', start_line: 1, end_line: 1, start_column: 65_536 }),
    'edge.txt (lines 1-1 of 2, line 1 from column 65536)\n1\tbc')
})

test('paging one line by column is not a repeated read', () => {
  const read = column => buildExplorationToolCallBatchSignature([{ name: 'read_file', input: { path: 'a.js', start_line: 1, end_line: 1, start_column: column } }])
  assert.notEqual(read(1), read(801))
  assert.notEqual(read(801), read(1_601))
})

test('grep_file streams a file over 2 MB, cuts long lines and keeps context', async t => {
  const lines = Array.from({ length: 60_000 }, (_, index) => `line ${index + 1} ${'x'.repeat(40)}`)
  lines[49_999] = `${'z'.repeat(5_000)}needle`
  const { call } = await fixture(t, { 'big.log': lines.join('\n') })
  const output = await call('grep_file', { path: 'big.log', pattern: 'needle', context_lines: 1 })
  assert.equal(output, [
    '1 match(es) for "needle" in big.log:',
    `  49999\tline 49999 ${'x'.repeat(40)}`,
    `> 50000\t${'z'.repeat(2_000)} [line cut at 2000 of 5006 characters; first match: read_file start_line=50000 start_column=5001]`,
    `  50001\tline 50001 ${'x'.repeat(40)}`,
  ].join('\n'))
})

test('grep_file and search_code match each line whole, whatever its length', async t => {
  // Each line is longer than a read chunk and than the old 1 MiB match window.
  const { root, call } = await fixture(t, {
    'src/anchor.js': `${'a'.repeat(1_100_000)}z\n`,
    'src/span.js': `a${'x'.repeat(1_100_000)}z\n`,
    'src/start.js': `a${'x'.repeat(2_200_000)}\n`,
  })
  const grep = (file, pattern) => call('grep_file', { path: file, pattern })
  const regexNote = 'The pattern was read as a regular expression; set literal=true to match it as plain text.'
  assert.equal(await grep('src/anchor.js', 'a$'), ['No matches for "a$" in src/anchor.js', regexNote].join('\n'))
  assert.equal(await grep('src/start.js', '^x'), ['No matches for "^x" in src/start.js', regexNote].join('\n'))
  // Plain text gets no such note, and a dot still matches a dot.
  assert.equal(await call('grep_file', { path: 'src/start.js', pattern: 'absent.word' }), 'No matches for "absent.word" in src/start.js')
  assert.equal(await call('grep_file', { path: 'src/start.js', pattern: 'f(x)', literal: true }), 'No matches for "f(x)" in src/start.js')
  assert.match(await grep('src/span.js', 'a.*z'),
    /^1 match\(es\) for "a\.\*z" in src\/span\.js:\n> 1\tax{1999} \[line cut at 2000 of 1100002 characters; rest: /)
  assert.match(await searchCode(root, { query: 'a.*z' }), /^src\/span\.js:1: /m)
  assert.doesNotMatch(await searchCode(root, { query: 'a$' }), /anchor\.js/)
  assert.doesNotMatch(await searchCode(root, { query: '^x' }), /start\.js/)
})

test('a line too long to match whole is named as not searched, never as no match', async t => {
  const { root, call } = await fixture(t, { 'src/huge.js': `short\n${'x'.repeat(17 * 1_048_576)}needle\nneedle\n` })
  const note = '[1 line over 16 MB not searched, the first at line 2; read it with read_file start_line=2.]'
  assert.equal(await call('grep_file', { path: 'src/huge.js', pattern: 'needle' }),
    ['1 match(es) for "needle" in src/huge.js:', '> 3\tneedle', note].join('\n'))
  assert.equal(await call('grep_file', { path: 'src/huge.js', pattern: 'absent' }),
    ['No matches for "absent" in src/huge.js', note].join('\n'))
  const output = await searchCode(root, { query: 'needle' })
  assert.match(output, /^src\/huge\.js:3: needle$/m)
  assert.match(output, /Skipped: 1 line over 16 MB \(grep_file names them\)\./)
})

test('grep_file stops at 100 matches and names where more follow', async t => {
  const { call } = await fixture(t, { 'many.txt': Array.from({ length: 150 }, (_, index) => `hit ${index + 1}`).join('\n') })
  const output = await call('grep_file', { path: 'many.txt', pattern: 'hit' })
  assert.match(output, /^100 match\(es\) for "hit" in many\.txt:\n> 1\thit 1\n/)
  assert.ok(output.endsWith('[Stopped at 100 matches; more follow from line 101. Narrow the pattern, or read on with read_file start_line=101.]'))
})

function assertFitsRouteBudget(toolName, output) {
  const budgeted = budgetToolResultForModel({
    ...ROUTE,
    toolName,
    result: output,
    promptBudgetProfile: resolveProviderPromptBudgetProfile({ providerId: ROUTE.providerId, modelId: ROUTE.model }),
  })
  assert.equal(budgeted.omittedChars, 0)
  assert.equal(budgeted.resultText, output)
}

test('grep_file fits the route budget and names where the next matches are', async t => {
  const budget = resolveRouteToolResultBudgetChars({ ...ROUTE, toolName: 'grep_file' })
  assert.equal(budget, 24_000)
  const lines = Array.from({ length: 240 }, (_, index) => (index % 2 ? `hit ${index + 1} ${'h'.repeat(300)}` : `gap ${index + 1}`))
  lines[0] = `${'w'.repeat(5_000)} hit`
  const { call } = await fixture(t, { 'wide.log': lines.join('\n') })
  const output = await call('grep_file', { path: 'wide.log', pattern: 'hit', context_lines: 1 }, { toolResultBudgetChars: budget })
  assert.ok(output.length <= budget - 200, String(output.length))
  assert.match(output, /^> 1\tw{2000} \[line cut at 2000 of 5004 characters; first match: read_file start_line=1 start_column=5002\]$/m)
  const [, shown, from] = output.match(/\[Stopped at (\d+) matches to fit the result limit; more follow from line (\d+)\. Narrow the pattern, or read on with read_file start_line=\d+\.\]$/)
  assert.ok(Number(shown) > 3 && Number(shown) < 100)
  assert.match(output, new RegExp(`^${shown} match\\(es\\)`))
  assert.ok(Number(from) > 6)
  assertFitsRouteBudget('grep_file', output)
  // On the smallest budget the first match is cut shorter, so it and the note still fit.
  const smallest = await call('grep_file', { path: 'wide.log', pattern: 'hit', context_lines: 1 }, { toolResultBudgetChars: 1_000 })
  assert.ok(smallest.length <= 800, String(smallest.length))
  const cutAt = Number(smallest.match(/^> 1\tw+ \[line cut at (\d+) of 5004 characters/m)[1])
  assert.ok(cutAt >= 100 && cutAt < 2_000)
  assert.match(smallest, /\[Stopped at 1 match to fit the result limit; more follow from line 2\./)
})

test('search_code fits the route budget and keeps its continuation', async t => {
  const budget = resolveRouteToolResultBudgetChars({ ...ROUTE, toolName: 'search_code' })
  assert.equal(budget, 24_000)
  const files = Object.fromEntries(Array.from({ length: 90 }, (_, index) => [`src/f${String(index).padStart(2, '0')}.js`, `const needle = "${'n'.repeat(400)}"\n`]))
  files['src/a-wide.js'] = `${'w'.repeat(5_000)}needle\n`
  const { call } = await fixture(t, files)
  const output = await call('search_code', { query: 'needle' }, { toolResultBudgetChars: budget })
  assert.ok(output.length <= budget - 200, String(output.length))
  assert.match(output, /^src\/a-wide\.js:1: w+ \[line cut at \d+ of 5006 characters; first match: read_file start_line=1 start_column=5001\]$/m)
  const shown = Number(output.match(/^Showing (\d+) match\(es\)/)[1])
  assert.ok(shown > 3 && shown < 91)
  const hint = JSON.parse(output.match(/\[More matches available\. Re-run search_code with (\{.*\})\]$/)[1])
  assert.equal(hint.offset, shown)
  assertFitsRouteBudget('search_code', output)
})

test('grep_file refuses only files over the 128 MB inspection limit', async t => {
  const { root, call } = await fixture(t, { 'huge.log': '' })
  await fs.truncate(path.join(root, 'huge.log'), 129 * 1_048_576)
  await assert.rejects(call('grep_file', { path: 'huge.log', pattern: 'x' }),
    { code: 'file_too_large', message: 'File too large to search (> 128 MB): huge.log' })
})

test('search_code searches files over 512 KB and cuts long matching lines', async t => {
  const { root } = await fixture(t, {
    'src/big.js': `${'x'.repeat(600_000)}\nneedle here\n`,
    'src/wide.js': `${'w'.repeat(3_000)}needle\n`,
  })
  const output = await searchCode(root, { query: 'needle' })
  assert.match(output, /^src\/big\.js:2: needle here$/m)
  assert.match(output, new RegExp(`^src/wide\\.js:1: ${'w'.repeat(2_000)} \\[line cut at 2000 of 3006 characters; first match: read_file start_line=1 start_column=3001\\]$`, 'm'))
  assert.doesNotMatch(output, /Skipped/)
})

test('file-tool failures carry typed codes and next steps', async t => {
  const { root, call } = await fixture(t, { 'dir/inner.txt': 'x', 'a.txt': 'a', 'b.txt': 'b', 'big.txt': 'q'.repeat(1_100_000) })
  await assert.rejects(call('edit_file', { path: 'dir', old_text: 'x', new_text: 'y' }),
    { code: 'path_is_directory', message: '"dir" is a directory, not a file. Use list_directory for this path.' })
  await assert.rejects(call('write_file', { path: 'dir', content: 'x' }), { code: 'path_is_directory', message: /Use list_directory/ })
  await call('read_file', { path: 'big.txt', start_line: 1, end_line: 1 })
  await assert.rejects(call('edit_file', { path: 'big.txt', old_text: 'q', new_text: 'r' }),
    { code: 'file_too_large', message: /^File too large for edit_file \(> 1 MB\): big\.txt\. Read it with read_file using start_line and end_line\./ })
  await assert.rejects(call('rename_file', { old_path: 'a.txt', new_path: 'b.txt' }), { code: 'destination_exists' })
  await assert.rejects(call('read_file', { path: 'missing.txt', start_line: 1, end_line: 1 }), { code: 'file_not_found' })
  await assert.rejects(call('read_file', { path: '../outside.txt' }), { code: 'invalid_path' })
  // search_code runs in a worker; its typed error crosses back intact.
  await assert.rejects(call('search_code', { query: 'x', path: 'nowhere' }), { code: 'directory_not_found' })
  await assert.rejects(call('list_directory', { path: 'a.txt' }), { code: 'path_not_directory' })
  assert.ok(root)
})

test('typed failure codes reach diagnostics instead of executor_failed', () => {
  for (const [toolName, code] of [
    ['apply_patch', 'apply_patch_file_too_large'],
    ['edit_file', 'path_is_directory'],
    ['grep_file', 'file_too_large'],
    ['rename_file', 'destination_exists'],
    ['read_file', 'file_not_found'],
    ['write_file', 'symlink_refused'],
    ['read_file', 'invalid_path'],
  ]) {
    const diagnostics = resolveToolFailureDiagnostics({ toolName, isError: true, result: 'Tool error', toolErrorCode: code })
    assert.deepEqual([diagnostics.failureStage, diagnostics.failureReasonCode], ['execution', code], `${toolName} ${code}`)
  }
})
