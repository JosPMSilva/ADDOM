import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { executeTool } from '../../src/main/tools/fs-tool-executor.mjs'
import { executeApprovedToolStep } from '../../src/main/chat/chat-stream-tool-execution.mjs'
import { executeOpenAILocalRuntimeTool, isOpenAILocalRuntimeToolName } from '../../src/main/api-clients/openai-local-runtime-tools.mjs'
import { writeFileAtomic } from '../../src/main/tools/file-tools-path-utils.mjs'
import { resolveToolFailureDiagnostics } from '../../src/main/chat/tool-failure-classifier.mjs'

async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'addom-revision-'))
  t.after(() => fs.rm(root, { recursive: true, force: true, maxRetries: 5 }))
  const fileRevisionContext = new Map()
  return { root, fileRevisionContext,
    call: (name, input, context = fileRevisionContext) => executeTool(root, name, input, { fileRevisionContext: context }) }
}

test('two turns cannot overwrite an unread or stale file; re-reading allows the retry', async t => {
  const { root, call } = await fixture(t)
  const b = new Map()
  await call('write_file', { path: 'race.txt', content: 'A1\n' })
  await call('read_file', { path: './race.txt' })
  await assert.rejects(call('write_file', { path: 'race.txt', content: 'B1\nB2\n' }, b), /prior read_file/)
  await call('read_file', { path: 'race.txt' }, b)
  await call('write_file', { path: 'race.txt', content: 'B1\nB2\n' }, b)
  await assert.rejects(call('write_file', { path: 'race.txt', content: 'A1\nA2\n' }), /changed since you read it.*re-read/i)
  assert.equal(await fs.readFile(path.join(root, 'race.txt'), 'utf8'), 'B1\nB2\n')
  await call('read_file', { path: 'race.txt' })
  await call('write_file', { path: 'race.txt', content: 'B1\nB2\nA2\n' })
})

for (const tool of ['write_file', 'edit_file', 'apply_patch']) {
  test(`${tool} advances only its loop's revision to the committed bytes`, async t => {
    const { root, call } = await fixture(t)
    const target = path.join(root, 'file.txt')
    await fs.writeFile(target, 'one\r\ntwo\r\n')
    const otherLoop = new Map()
    await call('read_file', { path: 'file.txt' })
    await call('read_file', { path: 'file.txt' }, otherLoop)
    const input = tool === 'apply_patch'
      ? { patch: '*** Begin Patch\n*** Update File: file.txt\n@@\n-one\n+ONE\n*** End Patch' }
      : tool === 'edit_file' ? { path: 'file.txt', old_text: 'one\ntwo', new_text: 'ONE\ntwo' }
        : { path: 'file.txt', content: 'ONE\ntwo\n' }
    await call(tool, input)
    await call('edit_file', { path: 'file.txt', old_text: 'two', new_text: 'três' })
    assert.equal(await fs.readFile(target, 'utf8'), 'ONE\r\ntrês\r\n')
    await assert.rejects(call('write_file', { path: 'file.txt', content: 'other' }, otherLoop), /changed since you read it/)
    await fs.writeFile(target, 'ONE\r\ntrês\r\nexternal\r\n')
    await assert.rejects(call('edit_file', { path: 'file.txt', old_text: 'ONE', new_text: 'one' }), /changed since you read it/)
    assert.equal(await fs.readFile(target, 'utf8'), 'ONE\r\ntrês\r\nexternal\r\n')
  })

  test(`${tool} refuses an external change even when patch context still matches`, async t => {
    const { root, call } = await fixture(t)
    const target = path.join(root, 'file.txt')
    await fs.writeFile(target, 'one\ntwo\n')
    await call('read_file', { path: 'file.txt', start_line: 1, end_line: 1 })
    await fs.writeFile(target, 'one\ntwo\nexternal\n')
    const input = tool === 'apply_patch'
      ? { patch: '*** Begin Patch\n*** Update File: file.txt\n@@\n-one\n+ONE\n*** End Patch' }
      : tool === 'edit_file' ? { path: 'file.txt', old_text: 'one', new_text: 'ONE' }
        : { path: 'file.txt', content: 'ONE\ntwo\n' }
    await assert.rejects(call(tool, input), /changed since you read it.*re-read/i)
    assert.equal(await fs.readFile(target, 'utf8'), 'one\ntwo\nexternal\n')
  })
}

test('a loop can edit its own newly created file without a redundant read', async t => {
  const { root, call } = await fixture(t)
  await call('write_file', { path: 'created.txt', content: 'created\n' })
  await call('apply_patch', { patch: '*** Begin Patch\n*** Update File: created.txt\n@@\n-created\n+updated\n*** End Patch' })
  await call('edit_file', { path: 'created.txt', old_text: 'updated', new_text: 'final' })
  assert.equal(await fs.readFile(path.join(root, 'created.txt'), 'utf8'), 'final\n')
})

test('a failed edit does not advance the inspection to unknown external bytes', async t => {
  const { root, call } = await fixture(t)
  const target = path.join(root, 'file.txt')
  await fs.writeFile(target, 'one\n')
  await call('read_file', { path: 'file.txt' })
  await assert.rejects(call('edit_file', { path: 'file.txt', old_text: 'absent', new_text: 'two' }), /old_text not found/)
  await call('edit_file', { path: 'file.txt', old_text: 'one', new_text: 'two' })
  await fs.writeFile(target, 'external\n')
  await assert.rejects(call('write_file', { path: 'file.txt', content: 'wrong' }), /changed since you read it/)
  await assert.rejects(call('write_file', { path: 'file.txt', content: 'wrong again' }), /changed since you read it/)
  assert.equal(await fs.readFile(target, 'utf8'), 'external\n')
})

test('a multi-file patch checks all existing targets before making any change', async t => {
  const { root, call } = await fixture(t)
  await fs.writeFile(path.join(root, 'one.txt'), 'one\n')
  await fs.writeFile(path.join(root, 'two.txt'), 'two\n')
  await call('read_file', { path: 'one.txt' })
  const patch = '*** Begin Patch\n*** Update File: one.txt\n@@\n-one\n+ONE\n*** Update File: two.txt\n@@\n-two\n+TWO\n*** End Patch'
  await assert.rejects(call('apply_patch', { patch }), /prior read_file/)
  assert.equal(await fs.readFile(path.join(root, 'one.txt'), 'utf8'), 'one\n')
})

test('overlapping patch blocks are rejected before any write', async t => {
  const { root, call } = await fixture(t)
  await fs.writeFile(path.join(root, 'one.txt'), 'one\n')
  await call('read_file', { path: 'one.txt' })
  const patch = '*** Begin Patch\n*** Update File: one.txt\n@@\n-one\n+two\n*** Update File: ./one.txt\n@@\n-two\n+three\n*** End Patch'
  await assert.rejects(call('apply_patch', { patch }), /overlapping file targets/)
  assert.equal(await fs.readFile(path.join(root, 'one.txt'), 'utf8'), 'one\n')
})

test('invalid later patch hunks leave earlier targets unchanged', async t => {
  const { root, call } = await fixture(t)
  for (const name of ['one', 'two']) {
    await fs.writeFile(path.join(root, `${name}.txt`), `${name}\n`)
    await call('read_file', { path: `${name}.txt` })
  }
  const patch = '*** Begin Patch\n*** Update File: one.txt\n@@\n-one\n+ONE\n*** Update File: two.txt\n@@\n-wrong\n+TWO\n*** End Patch'
  await assert.rejects(call('apply_patch', { patch }), /did not match/)
  assert.equal(await fs.readFile(path.join(root, 'one.txt'), 'utf8'), 'one\n')
})

test('concurrent tool writes to the same inspected revision cannot both succeed', async t => {
  const { root, call } = await fixture(t)
  await fs.writeFile(path.join(root, 'file.txt'), 'base')
  const a = new Map(), b = new Map()
  await Promise.all([call('read_file', { path: 'file.txt' }, a), call('read_file', { path: 'file.txt' }, b)])
  const results = await Promise.allSettled([
    call('write_file', { path: 'file.txt', content: 'a' }, a),
    call('write_file', { path: 'file.txt', content: 'b' }, b),
  ])
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1)
  assert.match(results.find(r => r.status === 'rejected').reason.message, /changed since you read it/)
})

test('read hashes represent exact disk bytes, including CRLF, and invalid UTF-8 is never read as text', async t => {
  const { root, call } = await fixture(t)
  const target = path.join(root, 'file.txt')
  await fs.writeFile(target, Buffer.from('a\r\nb\r\n'))
  await call('read_file', { path: 'file.txt' })
  // Same lines with other line endings; only the actual byte hash catches this.
  await fs.writeFile(target, Buffer.from('a\nb\n'))
  await assert.rejects(call('write_file', { path: 'file.txt', content: 'replacement' }), /changed since you read it/)
  // Two invalid sequences would decode to the same replacement text, so such bytes are refused outright.
  await fs.writeFile(target, Buffer.from([0x61, 0x0d, 0x0a, 0x80]))
  await assert.rejects(call('read_file', { path: 'file.txt' }), /not valid UTF-8 text/)
  await assert.rejects(call('write_file', { path: 'file.txt', content: 'replacement' }), /not valid UTF-8 text/)
  assert.deepEqual(await fs.readFile(target), Buffer.from([0x61, 0x0d, 0x0a, 0x80]))
})

test('patch add, delete and move cannot overwrite unread targets or erase a stale source', async t => {
  const { root, call } = await fixture(t)
  await fs.writeFile(path.join(root, 'one.txt'), 'one\n')
  await fs.writeFile(path.join(root, 'two.txt'), 'two\n')
  await assert.rejects(call('apply_patch', { patch: '*** Begin Patch\n*** Add File: two.txt\n+replace\n*** End Patch' }), /prior read_file/)
  await call('read_file', { path: 'one.txt' })
  await assert.rejects(call('apply_patch', { patch: '*** Begin Patch\n*** Update File: one.txt\n*** Move to: two.txt\n*** End Patch' }), /prior read_file/)
  await fs.writeFile(path.join(root, 'one.txt'), 'external\n')
  await assert.rejects(call('apply_patch', { patch: '*** Begin Patch\n*** Delete File: one.txt\n*** End Patch' }), /changed since you read it/)
  assert.equal(await fs.readFile(path.join(root, 'two.txt'), 'utf8'), 'two\n')
  assert.equal(await fs.readFile(path.join(root, 'one.txt'), 'utf8'), 'external\n')
})

test('missing files can be created, but an inspected file removed externally cannot be recreated silently', async t => {
  const { root, call } = await fixture(t)
  await call('apply_patch', { patch: '*** Begin Patch\n*** Add File: new.txt\n+created\n*** End Patch' })
  await call('read_file', { path: 'new.txt' })
  await fs.unlink(path.join(root, 'new.txt'))
  await assert.rejects(call('write_file', { path: 'new.txt', content: 'replacement' }), error => {
    assert.equal(error.code, 'file_revision_stale')
    assert.match(error.message, /was deleted since you read it and is no longer on disk/)
    assert.match(error.message, /Retry write_file directly/)
    assert.doesNotMatch(error.message, /re-read it with read_file/i)
    return true
  })
})

test('atomic write checks immediately before commit and removes its temporary file on conflict', async t => {
  const { root } = await fixture(t)
  const target = path.join(root, 'file.txt')
  await fs.writeFile(target, 'external')
  await assert.rejects(writeFileAtomic(fs, target, 'replacement', { beforeCommit: () => { throw new Error('stale') } }), /stale/)
  assert.equal(await fs.readFile(target, 'utf8'), 'external')
  assert.deepEqual(await fs.readdir(root), ['file.txt'])
})

test('failed reads do not authorize overwrites and externally enlarged files are rejected', async t => {
  const { root, call } = await fixture(t)
  const target = path.join(root, 'file.txt')
  await fs.writeFile(target, 'x'.repeat(2_097_153))
  await assert.rejects(call('read_file', { path: 'file.txt' }), /too large/)
  await assert.rejects(call('write_file', { path: 'file.txt', content: 'wrong' }), /prior read_file/)
  await fs.writeFile(target, 'base')
  await call('read_file', { path: 'file.txt' })
  await fs.writeFile(target, 'x'.repeat(2_097_153))
  await assert.rejects(call('write_file', { path: 'file.txt', content: 'wrong' }), /changed since you read it/)
  assert.equal((await fs.stat(target)).size, 2_097_153)
})

test('revision diagnostics use structured error codes independently of message wording', () => {
  for (const code of ['file_revision_stale', 'file_inspection_required']) {
    const diagnostics = resolveToolFailureDiagnostics({ toolName: 'write_file', isError: true,
      result: 'O ficheiro mudou.', fileRevisionError: { code } })
    assert.equal(diagnostics.failureStage, 'pre_execution_guard')
    assert.equal(diagnostics.failureReasonCode, code)
  }
})

for (const providerId of ['deepseek', 'openai']) {
  test(`${providerId} root tool steps retain inspection only inside their own loop, including native patches`, async t => {
    const { root } = await fixture(t)
    await fs.writeFile(path.join(root, 'file.txt'), 'one\n')
    const loop = { abortController: new AbortController() }
    let artifactCalls = 0
    const call = (name, input, owner = loop) => executeApprovedToolStep({
      tc: { name }, toolInput: input, projectFolder: root, providerId, loop: owner,
      helpers: { executeTool, executeOpenAILocalRuntimeTool, isOpenAILocalRuntimeToolName,
        resolveToolWriteArtifactMeta: async () => { artifactCalls++; return null }, isAbortError: () => false },
    })
    await call('read_file', { path: 'file.txt' })
    const freshLoop = { abortController: new AbortController() }
    const unread = await call('write_file', { path: 'file.txt', content: 'wrong' }, freshLoop)
    assert.equal(unread.isError, true)
    assert.match(unread.result, /prior read_file/)
    const patch = '*** Begin Patch\n*** Update File: file.txt\n@@\n-one\n+ONE\n*** End Patch'
    assert.equal((await call('apply_patch', { patch })).isError, false)
    assert.equal((await call('write_file', { path: 'file.txt', content: 'owned\n' })).isError, false)
    await fs.writeFile(path.join(root, 'file.txt'), 'external\n')
    const before = artifactCalls
    const stale = await call('write_file', { path: 'file.txt', content: 'wrong' })
    assert.equal(stale.isError, true)
    assert.deepEqual(stale.fileRevisionError, { code: 'file_revision_stale' })
    assert.match(stale.result, /changed since you read it/)
    assert.equal(artifactCalls, before)
    assert.equal(await fs.readFile(path.join(root, 'file.txt'), 'utf8'), 'external\n')
  })
}

test('delete_file and external unlink do not deadlock write_file recreation, and rename_file transfers revision', async t => {
  const { root, call } = await fixture(t)
  await fs.writeFile(path.join(root, 'temp.txt'), 'v1\n')
  await call('read_file', { path: 'temp.txt' })
  await call('delete_file', { path: 'temp.txt' })
  // Recreating after our own delete_file succeeds immediately.
  await call('write_file', { path: 'temp.txt', content: 'v2\n' })
  assert.equal(await fs.readFile(path.join(root, 'temp.txt'), 'utf8'), 'v2\n')

  // External unlink alerts once with file_revision_stale naming deletion (not asking for read_file),
  // then records missing so immediate write_file retry succeeds without a wasted read_file round.
  await fs.unlink(path.join(root, 'temp.txt'))
  await assert.rejects(call('write_file', { path: 'temp.txt', content: 'v3\n' }), error => {
    assert.equal(error.code, 'file_revision_stale')
    assert.match(error.message, /was deleted since you read it/)
    assert.doesNotMatch(error.message, /re-read it with read_file/i)
    return true
  })
  await call('write_file', { path: 'temp.txt', content: 'v3\n' })
  assert.equal(await fs.readFile(path.join(root, 'temp.txt'), 'utf8'), 'v3\n')

  // rename_file transfers the revision to the destination and marks the old path missing.
  await call('rename_file', { old_path: 'temp.txt', new_path: 'moved.txt' })
  await call('edit_file', { path: 'moved.txt', old_text: 'v3', new_text: 'v4' })
  assert.equal(await fs.readFile(path.join(root, 'moved.txt'), 'utf8'), 'v4\n')
  await call('write_file', { path: 'temp.txt', content: 'recreated\n' })
  assert.equal(await fs.readFile(path.join(root, 'temp.txt'), 'utf8'), 'recreated\n')

  // Reading a missing file records missing so subsequent write_file creation succeeds.
  await assert.rejects(call('read_file', { path: 'absent.txt' }), { code: 'file_not_found' })
  await call('write_file', { path: 'absent.txt', content: 'fresh\n' })
  assert.equal(await fs.readFile(path.join(root, 'absent.txt'), 'utf8'), 'fresh\n')
})

test('partial reads allow edit_file but require a full read_file before write_file overwrite, and compaction bumps write_file epoch', async t => {
  const { bumpThreadFileRevisionCompactionEpoch, getThreadFileRevisionContext, clearThreadFileRevisionContextsForTests }
    = await import('../../src/main/tools/file-revision-context.mjs')
  clearThreadFileRevisionContextsForTests()
  const { root } = await fixture(t)
  const target = path.join(root, 'multi.txt')
  await fs.writeFile(target, Array.from({ length: 10 }, (_, i) => `line ${i + 1}`).join('\n') + '\n')

  const threadCtx = getThreadFileRevisionContext('epoch-thread')
  await executeTool(root, 'read_file', { path: 'multi.txt', start_line: 1, end_line: 3 }, { fileRevisionContext: threadCtx })

  // Targeted partial read authorizes edit_file, NOT whole-file write_file overwrite.
  await executeTool(root, 'edit_file', { path: 'multi.txt', old_text: 'line 2', new_text: 'LINE TWO' }, { fileRevisionContext: threadCtx })
  await assert.rejects(
    executeTool(root, 'write_file', { path: 'multi.txt', content: 'replaced\n' }, { fileRevisionContext: threadCtx }),
    (err) => err?.code === 'file_inspection_required' && /full file/i.test(err.message),
  )

  // Full read_file unlocks write_file.
  await executeTool(root, 'read_file', { path: 'multi.txt' }, { fileRevisionContext: threadCtx })
  await executeTool(root, 'write_file', { path: 'multi.txt', content: 'full rewrite\n' }, { fileRevisionContext: threadCtx })
  assert.equal(await fs.readFile(target, 'utf8'), 'full rewrite\n')

  // After a compaction epoch bump, edit_file still works on unchanged disk bytes, while write_file requires a fresh full read.
  bumpThreadFileRevisionCompactionEpoch('epoch-thread')
  await assert.rejects(
    executeTool(root, 'write_file', { path: 'multi.txt', content: 'post-compact rewrite\n' }, { fileRevisionContext: threadCtx }),
    (err) => err?.code === 'file_inspection_required' && /pre-compaction/i.test(err.message),
  )
  await executeTool(root, 'edit_file', { path: 'multi.txt', old_text: 'full rewrite', new_text: 'targeted post-compact' }, { fileRevisionContext: threadCtx })
  assert.equal(await fs.readFile(target, 'utf8'), 'targeted post-compact\n')
  clearThreadFileRevisionContextsForTests()
})
