import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { toAISDKTools } from '../../src/main/tools/tool-definitions.mjs'
import { applyUnifiedDiffToText, executeApplyPatchOperation, resolveApplyPatchPreview } from '../../src/main/tools/apply-patch-core.mjs'
import { readFile } from '../../src/main/tools/file-tools.mjs'
import { buildExecutionBriefPrompt } from '../../src/main/chat/execution-brief-prompt.mjs'
import { buildBlockedToolResult } from '../../src/main/chat/chat-stream-rounds-tool-batch-helpers.mjs'
import { OLLAMA_TOOL_FORMAT_PROMPT } from '../../src/main/chat/prompt-constants.mjs'
import { resolveToolFailureDiagnostics } from '../../src/main/chat/tool-failure-classifier.mjs'
import { resolveExactFileEdit } from '../../src/main/tools/file-exact-edit.mjs'

function withProject(files, run) {
  const root = mkdtempSync(path.join(tmpdir(), 'addom-edit-guidance-'))
  for (const [relativePath, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, relativePath)), { recursive: true })
    writeFileSync(path.join(root, relativePath), content)
  }
  return Promise.resolve(run(root)).finally(() => rmSync(root, { recursive: true, force: true }))
}

const descriptions = () => {
  const tools = toAISDKTools(true, false)
  return Object.fromEntries(['write_file', 'edit_file', 'apply_patch'].map((name) => [name, String(tools[name].description)]))
}

test('edit descriptions state scope and keep the revision rule without asking for re-reads after own writes', () => {
  const desc = descriptions()
  assert.match(desc.write_file, /^Create a file or replace its complete contents\. For a targeted change, prefer edit_file\./)
  assert.doesNotMatch(desc.write_file, /apply_patch/)
  assert.match(desc.write_file, /current revision in this thread; your own successful writes keep it current\.$/)
  assert.match(desc.edit_file, /^Replace one unique exact old_text match with new_text; empty new_text deletes it\. Preserve indentation and omit displayed line-number prefixes\./)
  assert.match(desc.edit_file, /in this thread; your own successful edits keep it current\.$/)
  assert.match(desc.apply_patch, /Use ADDOM patch syntax, not a unified diff\. Example:\n\*\*\* Begin Patch\n/)
  assert.match(desc.apply_patch, /Prefix unchanged context lines with a space, removed lines with -, added lines with \+\./)
  assert.match(desc.apply_patch, /in this thread; your own successful writes keep them current\.$/)
  for (const text of Object.values(desc)) assert.doesNotMatch(text, /re-read after changes/i)
})

test('the apply_patch description example passes the real parser and applies', async () => {
  const desc = descriptions().apply_patch
  const example = desc.slice(desc.indexOf('*** Begin Patch'), desc.indexOf('*** End Patch') + '*** End Patch'.length)
  await withProject({ 'src/a.js': 'keep\nold\n' }, (root) => {
    const preview = resolveApplyPatchPreview({ projectRoot: root, toolInput: { patch: example } })
    assert.equal(preview.relativePath, 'src/a.js')
    assert.equal(preview.nextContent, 'keep\nnew\n')
  })
})

test('a hunk mismatch names the file, hunk and kind, and changes no file', async () => {
  const patch = [
    '*** Begin Patch',
    '*** Update File: src/one.js',
    '@@',
    '-one',
    '+ONE',
    '*** Update File: src/two.js',
    '@@',
    '-alpha',
    '+ALPHA',
    '@@',
    ' context that moved',
    '-beta',
    '+BETA',
    '*** End Patch',
  ].join('\n')
  await withProject({ 'src/one.js': 'one\n', 'src/two.js': 'alpha\nbeta\n' }, async (root) => {
    await assert.rejects(
      executeApplyPatchOperation({ projectRoot: root, toolInput: { patch }, fileRevisionContext: new Map() }),
      (error) => error.code === 'apply_patch_hunk_mismatch' && error.hunkNumber === 2 && error.path === 'src/two.js'
        && error.message === 'Patch context did not match src/two.js, update hunk 2. Re-read that file and rebuild the hunk from its current text. No files were changed.',
    )
    assert.equal(readFileSync(path.join(root, 'src/one.js'), 'utf8'), 'one\n')
    assert.equal(readFileSync(path.join(root, 'src/two.js'), 'utf8'), 'alpha\nbeta\n')
  })
  const diagnostics = resolveToolFailureDiagnostics({ toolName: 'apply_patch', result: 'Tool error: Patch context did not match', isError: true,
    toolErrorCode: 'apply_patch_hunk_mismatch' })
  assert.equal(diagnostics.failureReasonCode, 'apply_patch_hunk_mismatch')
  assert.throws(() => applyUnifiedDiffToText('first\nsecond', '@@\n first\n-other'),
    { message: 'Patch removal did not match the current file content.', code: 'apply_patch_hunk_mismatch', hunkNumber: 1, mismatch: 'removal' })
})

test('the brief lists the patch rules only when apply_patch is listed', () => {
  const brief = (activeTools, recentContext = null) => buildExecutionBriefPrompt({
    mode: 'execute', permissionMode: 'ask', toolSurfaceKind: 'addom_native', activeTools, modelSupportsTools: true, recentContext,
  })
  const withoutPatch = brief({ read_file: {}, write_file: {}, edit_file: {}, rename_file: {}, delete_file: {} })
  assert.match(withoutPatch, /\n- Use edit_file for exact-text replacements, rename_file to move a file and delete_file to remove one\.\n/)
  assert.doesNotMatch(withoutPatch, /apply_patch/)
  const withPatch = brief({ read_file: {}, write_file: {}, edit_file: {}, apply_patch: {} })
  assert.match(withPatch, /- Use edit_file for exact-text replacements and apply_patch for targeted diffs, multi-file edits, or file moves\/deletes\./)
  assert.match(withPatch, /- When you use apply_patch, send one canonical patch string/)
  assert.match(withPatch, /- Never invoke apply_patch inside run_command/)

  const tools = { read_file: {}, write_file: {}, edit_file: {}, apply_patch: {} }
  // An inspection refusal keeps the mechanism; only a patch-syntax failure changes it.
  const inspection = brief(tools, { lastFilePath: 'src/a.js', lastFailedToolName: 'apply_patch', lastFailureClass: 'FILE_INSPECTION_REQUIRED' })
  assert.match(inspection, /Write strategy: edit_file_or_apply_patch_preferred/)
  const malformed = brief(tools, { lastFilePath: 'src/a.js', lastFailedToolName: 'apply_patch', lastFailureClass: 'MALFORMED_PATCH_SYNTAX' })
  assert.match(malformed, /Write strategy: prefer_edit_file_or_write_file/)
})

test('blocked-tool recovery names a known target and puts the targeted edit first', () => {
  const editBlocked = buildBlockedToolResult({ toolName: 'edit_file', blockedState: null, targetPath: 'src/a.js' })
  assert.equal(editBlocked.result,
    'Tool error: edit_file is blocked until a successful read_file of the target. Read src/a.js, then retry with unique exact old_text.')
  const noPath = buildBlockedToolResult({ toolName: 'edit_file', blockedState: null })
  assert.match(noPath.result, /Read the file, then retry with unique exact old_text\.$/)
})

test('read errors name the tool that works for the path', async () => {
  await withProject({ 'docs/readme.md': 'x\n', 'big.txt': 'a'.repeat(1_200_000) }, async (root) => {
    await assert.rejects(readFile(root, { path: 'docs' }, { fileRevisionContext: new Map() }),
      { message: '"docs" is a directory, not a file. Use list_directory for this path.' })
    await assert.rejects(readFile(root, { path: 'docs', start_line: 1, end_line: 5 }, { fileRevisionContext: new Map() }),
      { message: '"docs" is a directory, not a file. Use list_directory for this path.' })
    await assert.rejects(readFile(root, { path: 'big.txt' }, { fileRevisionContext: new Map() }),
      { message: 'File too large to read (> 1 MB): big.txt. Use read_file with start_line and end_line to read it in line ranges.' })
  })
})

test('the Ollama format block sends an unsure model to the definition, not to the user', () => {
  assert.match(OLLAMA_TOOL_FORMAT_PROMPT, /If tool syntax is unclear, inspect its definition or use tool_search\. Repair rejected calls using the returned hint\./)
  assert.doesNotMatch(OLLAMA_TOOL_FORMAT_PROMPT, /ask the user instead/)
})

test('read_file numbers lines with a tab, and an edit miss names the file line\'s indent', async () => {
  const root = mkdtempSync(path.join(tmpdir(), 'addom-indent-'))
  try {
    // One-space indent: with "N: " the separator space read as a second indent space.
    writeFileSync(path.join(root, 'main.tsx'), 'function App(){\n const bottom=useRef(null),textarea=useRef(null);\n}\n', 'utf8')
    const read = await readFile(root, { path: 'main.tsx', start_line: 2, end_line: 2 })
    assert.match(read, /\n2\t const bottom=/)
    const prev = readFileSync(path.join(root, 'main.tsx'), 'utf8')
    assert.throws(
      () => resolveExactFileEdit(prev, { path: 'main.tsx', old_text: '  const bottom=useRef(null),textarea=useRef(null);', new_text: 'x' }),
      /Line 2 of the file starts with 1 space; old_text's first line starts with 2 spaces\./,
    )
    // A real content mismatch gets no indent note.
    assert.throws(
      () => resolveExactFileEdit(prev, { path: 'main.tsx', old_text: ' const top=useRef(null);', new_text: 'x' }),
      (error) => !/starts with/.test(error.message),
    )
    // A line found more than once could be any of them, so none is named.
    const common = 'function a(){\n if (x) {\n  return 1\n }\n return 2\n}\n'
    assert.throws(
      () => resolveExactFileEdit(common, { path: 'a.js', old_text: '  }\n return 2', new_text: 'x' }),
      (error) => !/starts with/.test(error.message),
    )
    assert.throws(
      () => resolveExactFileEdit(common, { path: 'a.js', old_text: '  return 2', new_text: 'x' }),
      /Line 5 of the file starts with 1 space; old_text's first line starts with 2 spaces\./,
    )
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
