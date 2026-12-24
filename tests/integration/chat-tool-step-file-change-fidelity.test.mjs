import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'

const userDataPath = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-chat-tool-step-fidelity-userdata-'))
process.env.ADDOM_USER_DATA_PATH = userDataPath

let executeTool = null
let buildPreviewableUnifiedDiff = null
let resolveToolWriteArtifactMeta = null
let recordWrite = null
let getRevision = null
let getTurnBaselineContent = null
let buildStagedArtifactNote = null
let closeDb = () => false
let importError = null

try {
  ;({ executeTool } = await import('../../src/main/tools/fs-tools.mjs'))
  ;({ buildPreviewableUnifiedDiff } = await import('../../src/main/tools/apply-patch-core.mjs'))
  ;({ resolveToolWriteArtifactMeta } = await import('../../src/main/chat/chat-tool-step.mjs'))
  ;({ recordWrite, getRevision, getTurnBaselineContent } = await import('../../src/main/memory/artifact-store.mjs'))
  ;({ buildStagedArtifactNote } = await import('../../src/main/tools/staged-artifact-note.mjs'))
  ;({ closeDb } = await import('../../src/main/memory/db.mjs'))
} catch (error) {
  importError = error
}

function isNativeDbLoadError(err) {
  const message = String(err?.message || '')
  return (
    String(err?.code || '') === 'ERR_DLOPEN_FAILED'
    || /NODE_MODULE_VERSION/i.test(message)
    || /better[-_ ]sqlite3/i.test(message)
  )
}

function skipIfNativeDbUnavailable(t) {
  if (!importError) return false
  if (isNativeDbLoadError(importError)) {
    t.skip('better-sqlite3 native binding is unavailable for this Node runtime')
    return true
  }
  throw importError
}

async function withArtifactDb(t, fn) {
  try {
    return await fn()
  } catch (error) {
    if (isNativeDbLoadError(error)) {
      t.skip('better-sqlite3 native binding is unavailable for this Node runtime')
      return undefined
    }
    throw error
  }
}

async function withTempProject(fn) {
  const projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-chat-tool-step-fidelity-project-'))
  try {
    return await fn(projectRoot)
  } finally {
    fs.rmSync(projectRoot, { recursive: true, force: true })
  }
}

function writeRaw(projectRoot, relPath, content = '') {
  const abs = path.join(projectRoot, relPath)
  fs.mkdirSync(path.dirname(abs), { recursive: true })
  fs.writeFileSync(abs, content, 'utf8')
}

function assertArtifactDbReady(projectRoot) {
  recordWrite({
    project: projectRoot,
    filePath: '__artifact-db-health__.txt',
    newContent: 'ok\n',
    prevContent: '',
    source: 'ai_write',
    note: 'artifact db health check',
  })
}

test.afterEach(() => {
  try { closeDb() } catch { /* best-effort test cleanup */ }
})

test.after(() => {
  try { closeDb() } catch { /* best-effort test cleanup */ }
  try { fs.rmSync(userDataPath, { recursive: true, force: true }) } catch { /* best-effort test cleanup */ }
})

test('resolveToolWriteArtifactMeta emits exact rollback_file diff, counts, and revisions', async (t) => {
  if (skipIfNativeDbUnavailable(t)) return

  await withArtifactDb(t, async () => {
    await withTempProject(async (projectRoot) => {
      assertArtifactDbReady(projectRoot)
      writeRaw(projectRoot, 'src/restore.txt', 'current content\n')
      const { prevRevId } = recordWrite({
        project: projectRoot,
        filePath: 'src/restore.txt',
        newContent: 'current content\n',
        prevContent: 'baseline content\n',
        source: 'ai_write',
        note: 'rollback fidelity fixture',
      })

      const execResult = await executeTool(projectRoot, 'rollback_file', {
        path: 'src/restore.txt',
        revision_id: prevRevId,
      })

      const fileChange = await resolveToolWriteArtifactMeta({
        tc: { name: 'rollback_file' },
        projectFolder: projectRoot,
        toolInput: {
          path: 'src/restore.txt',
          revision_id: prevRevId,
        },
        execResult,
      })

      assert.equal(fileChange?.filePath, 'src/restore.txt')
      assert.equal(fileChange?.changeType, 'rolled_back')
      assert.equal(fileChange?.source, 'rollback')
      assert.equal(fileChange?.addedLines, 1)
      assert.equal(fileChange?.removedLines, 1)
      assert.equal(
        fileChange?.diffText,
        buildPreviewableUnifiedDiff({
          previousContent: 'current content\n',
          nextContent: 'baseline content\n',
        }),
      )
      assert.ok(String(fileChange?.newRevId || '').trim())
      assert.ok(String(fileChange?.prevRevId || '').trim())
      assert.equal(getRevision(fileChange.newRevId)?.content, 'baseline content\n')
      assert.equal(getRevision(fileChange.prevRevId)?.content, 'current content\n')
    })
  })
})

test('resolveToolWriteArtifactMeta makes pure rename_file path-only but revision-backed', async (t) => {
  if (skipIfNativeDbUnavailable(t)) return

  await withArtifactDb(t, async () => {
    await withTempProject(async (projectRoot) => {
      assertArtifactDbReady(projectRoot)
      writeRaw(projectRoot, 'docs/old-name.md', '# docs\n')

      const execResult = await executeTool(projectRoot, 'rename_file', {
        old_path: 'docs/old-name.md',
        new_path: 'docs/new-name.md',
      })

      const fileChange = await resolveToolWriteArtifactMeta({
        tc: { name: 'rename_file' },
        projectFolder: projectRoot,
        toolInput: {
          old_path: 'docs/old-name.md',
          new_path: 'docs/new-name.md',
        },
        execResult,
      })

      assert.equal(fileChange?.filePath, 'docs/new-name.md')
      assert.equal(fileChange?.renamedFrom, 'docs/old-name.md')
      assert.equal(fileChange?.changeType, 'renamed')
      assert.equal(fileChange?.addedLines, 0)
      assert.equal(fileChange?.removedLines, 0)
      assert.equal(fileChange?.diffText, '')
      assert.ok(String(fileChange?.newRevId || '').trim())
      assert.equal(fileChange?.prevRevId, '')
      assert.equal(getRevision(fileChange.newRevId)?.content, '# docs\n')
    })
  })
})

test('resolveToolWriteArtifactMeta keeps rename_file preview exact when renamed content changes before metadata resolution', async (t) => {
  if (skipIfNativeDbUnavailable(t)) return

  await withArtifactDb(t, async () => {
    await withTempProject(async (projectRoot) => {
      assertArtifactDbReady(projectRoot)
      writeRaw(projectRoot, 'docs/source.md', 'before rename\n')

      const execResult = await executeTool(projectRoot, 'rename_file', {
        old_path: 'docs/source.md',
        new_path: 'docs/renamed.md',
      })
      fs.writeFileSync(path.join(projectRoot, 'docs', 'renamed.md'), 'after rename\n', 'utf8')

      const fileChange = await resolveToolWriteArtifactMeta({
        tc: { name: 'rename_file' },
        projectFolder: projectRoot,
        toolInput: {
          old_path: 'docs/source.md',
          new_path: 'docs/renamed.md',
        },
        execResult,
      })

      assert.equal(fileChange?.filePath, 'docs/renamed.md')
      assert.equal(fileChange?.renamedFrom, 'docs/source.md')
      assert.equal(fileChange?.changeType, 'renamed')
      assert.equal(fileChange?.addedLines, 1)
      assert.equal(fileChange?.removedLines, 1)
      assert.equal(
        fileChange?.diffText,
        buildPreviewableUnifiedDiff({
          previousContent: 'before rename\n',
          nextContent: 'after rename\n',
        }),
      )
      assert.equal(getRevision(fileChange.newRevId)?.content, 'after rename\n')
      assert.equal(fileChange?.prevRevId, '')
    })
  })
})

test('resolveToolWriteArtifactMeta emits exact delete_file diff, counts, and revisions', async (t) => {
  if (skipIfNativeDbUnavailable(t)) return

  await withArtifactDb(t, async () => {
    await withTempProject(async (projectRoot) => {
      assertArtifactDbReady(projectRoot)
      writeRaw(projectRoot, 'src/delete-me.txt', 'remove this line\n')

      const execResult = await executeTool(projectRoot, 'delete_file', {
        path: 'src/delete-me.txt',
      })

      const fileChange = await resolveToolWriteArtifactMeta({
        tc: { name: 'delete_file' },
        projectFolder: projectRoot,
        toolInput: {
          path: 'src/delete-me.txt',
        },
        execResult,
      })

      assert.equal(fileChange?.filePath, 'src/delete-me.txt')
      assert.equal(fileChange?.changeType, 'deleted')
      assert.equal(fileChange?.source, 'ai_write')
      assert.equal(fileChange?.addedLines, 0)
      assert.equal(fileChange?.removedLines, 1)
      assert.ok(String(fileChange?.newRevId || '').trim())
      assert.ok(String(fileChange?.prevRevId || '').trim())
      assert.equal(getRevision(fileChange.newRevId)?.content, '')
      assert.equal(getRevision(fileChange.prevRevId)?.content, 'remove this line\n')
    })
  })
})

test('a rename onto a path with older history counts against the source file', async (t) => {
  if (skipIfNativeDbUnavailable(t)) return

  await withArtifactDb(t, async () => {
    await withTempProject(async (projectRoot) => {
      assertArtifactDbReady(projectRoot)
      // An earlier rename away from this path left an empty revision under it.
      recordWrite({ project: projectRoot, filePath: 'scripts/a.js', newContent: '', prevContent: 'one\ntwo\n', source: 'ai_write' })
      writeRaw(projectRoot, 'scripts/b.js', 'one\ntwo\n')
      const toolInput = { old_path: 'scripts/b.js', new_path: 'scripts/a.js' }
      const execResult = await executeTool(projectRoot, 'rename_file', toolInput)
      const fileChange = await resolveToolWriteArtifactMeta({ tc: { name: 'rename_file' }, projectFolder: projectRoot, toolInput, execResult })
      assert.equal(fileChange?.changeType, 'renamed')
      assert.equal(fileChange?.addedLines, 0)
      assert.equal(fileChange?.removedLines, 0)
    })
  })
})

test('a Git restore is recorded as a revision with its line counts', async (t) => {
  if (skipIfNativeDbUnavailable(t)) return

  await withArtifactDb(t, async () => {
    await withTempProject(async (projectRoot) => {
      assertArtifactDbReady(projectRoot)
      const git = (args) => execFileSync('git', args, { cwd: projectRoot, stdio: 'pipe' })
      git(['init', '-q'])
      git(['config', 'user.email', 'fixture@addom.local'])
      git(['config', 'user.name', 'Fixture'])
      writeRaw(projectRoot, 'README.md', 'title\n')
      git(['add', '.'])
      git(['commit', '-q', '-m', 'baseline'])
      writeRaw(projectRoot, 'README.md', 'title\ntemporary note\n')

      const toolInput = { path: 'README.md' }
      const execResult = await executeTool(projectRoot, 'git_checkout_file', toolInput)
      assert.equal(execResult.prevContent, 'title\ntemporary note\n')
      const fileChange = await resolveToolWriteArtifactMeta({ tc: { name: 'git_checkout_file' }, projectFolder: projectRoot, toolInput, execResult })
      assert.equal(fileChange?.changeType, 'rolled_back')
      assert.equal(fileChange?.addedLines, 0)
      assert.equal(fileChange?.removedLines, 1)
      assert.match(getRevision(fileChange.newRevId)?.content, /^title\r?\n$/)

      // Restoring an unchanged file records nothing.
      const again = await executeTool(projectRoot, 'git_checkout_file', toolInput)
      assert.equal(await resolveToolWriteArtifactMeta({ tc: { name: 'git_checkout_file' }, projectFolder: projectRoot, toolInput, execResult: again }), null)
    })
  })
})

test('a restore that reverts the turn\'s own edit reports no net change for the turn', async (t) => {
  if (skipIfNativeDbUnavailable(t)) return

  await withArtifactDb(t, async () => {
    await withTempProject(async (projectRoot) => {
      assertArtifactDbReady(projectRoot)
      const git = (args) => execFileSync('git', args, { cwd: projectRoot, stdio: 'pipe' })
      git(['init', '-q'])
      git(['config', 'user.email', 'fixture@addom.local'])
      git(['config', 'user.name', 'Fixture'])
      writeRaw(projectRoot, 'README.md', 'title\nlast line')
      git(['add', '.'])
      git(['commit', '-q', '-m', 'baseline'])
      const turn = { threadId: 'thread-net', turnId: 'turn-net' }
      // This fixture restores the exact bytes, independently of global Git EOL settings.
      git(['config', 'core.autocrlf', 'false'])
      // The turn's edit, recorded as edit_file would record it.
      writeRaw(projectRoot, 'README.md', 'title\nlast line\n\nTemporary note.')
      recordWrite({ project: projectRoot, filePath: 'README.md', newContent: 'title\nlast line\n\nTemporary note.', prevContent: 'title\nlast line', source: 'ai_write', ...turn })

      const toolInput = { path: 'README.md' }
      const execResult = await executeTool(projectRoot, 'git_checkout_file', toolInput)
      const fileChange = await resolveToolWriteArtifactMeta({ tc: { name: 'git_checkout_file' }, projectFolder: projectRoot, toolInput, execResult, ...turn })
      assert.equal(fileChange?.turnNetFromBaseline, true)
      assert.equal(fileChange?.turnNetAddedLines, 0)
      assert.equal(fileChange?.turnNetRemovedLines, 0)
      assert.equal(fileChange?.turnNetUnchanged, true)
    })
  })
})

test('later edits in a turn report the net change from the file before the turn', async (t) => {
  if (skipIfNativeDbUnavailable(t)) return

  await withArtifactDb(t, async () => {
    await withTempProject(async (projectRoot) => {
      assertArtifactDbReady(projectRoot)
      const turn = { threadId: 'thread-edits', turnId: 'turn-edits' }
      writeRaw(projectRoot, 'money.js', 'a\nb\nc\n')
      const edit = async (oldText, newText) => {
        const toolInput = { path: 'money.js', old_text: oldText, new_text: newText }
        const fileRevisionContext = new Map()
        await executeTool(projectRoot, 'read_file', { path: toolInput.path }, { fileRevisionContext })
        const execResult = await executeTool(projectRoot, 'edit_file', toolInput, { fileRevisionContext })
        return resolveToolWriteArtifactMeta({ tc: { name: 'edit_file' }, projectFolder: projectRoot, toolInput, execResult, ...turn })
      }
      const first = await edit('b\n', 'b\nadded-1\nadded-2\n')
      assert.equal(first.addedLines, 2)
      assert.equal(first.turnNetAddedLines, 2)
      assert.equal(first.turnNetUnchanged, false)
      // The second edit rewrites a line the first one added: +1 -1 on its own, but the turn
      // still adds two lines to the original file.
      const second = await edit('added-2\n', 'added-2b\n')
      assert.equal(second.addedLines, 1)
      assert.equal(second.removedLines, 1)
      assert.equal(second.turnNetFromBaseline, true)
      assert.equal(second.turnNetAddedLines, 2)
      assert.equal(second.turnNetRemovedLines, 0)
      assert.equal(second.turnNetUnchanged, false)
      const restored = await edit('b\nadded-1\nadded-2b\n', 'b\n')
      assert.equal(restored.turnNetUnchanged, true)
      assert.equal(restored.turnNetAddedLines, 0)
      assert.equal(restored.turnNetRemovedLines, 0)
    })
  })
})

test('a file changed outside the app starts its next change from the disk content', async (t) => {
  if (skipIfNativeDbUnavailable(t)) return

  await withArtifactDb(t, async () => {
    await withTempProject(async (projectRoot) => {
      assertArtifactDbReady(projectRoot)
      const { getTurnBaselineContent } = await import('../../src/main/memory/artifact-store.mjs')
      // An older revision that no longer matches the disk (for example restored by Git since).
      recordWrite({ project: projectRoot, filePath: 'dates.js', newContent: 'old header\na\nb\nstale tail\n', prevContent: 'a\nb\n', source: 'ai_write' })
      writeRaw(projectRoot, 'dates.js', 'a\r\nb\r\n')
      const turn = { threadId: 'thread-outside', turnId: 'turn-outside' }
      const edit = async (oldText, newText) => {
        const toolInput = { path: 'dates.js', old_text: oldText, new_text: newText }
        const fileRevisionContext = new Map()
        await executeTool(projectRoot, 'read_file', { path: toolInput.path }, { fileRevisionContext })
        const execResult = await executeTool(projectRoot, 'edit_file', toolInput, { fileRevisionContext })
        return resolveToolWriteArtifactMeta({ tc: { name: 'edit_file' }, projectFolder: projectRoot, toolInput, execResult, ...turn })
      }
      await edit('a', 'a\r\n// Note A\r\n// Note B')
      const second = await edit('// Note B', '// Note B2')
      assert.equal(second.turnNetAddedLines, 2)
      assert.equal(second.turnNetRemovedLines, 0)
      assert.equal(getTurnBaselineContent(projectRoot, 'dates.js', turn.turnId), 'a\r\nb\r\n')
      assert.equal(getRevision(second.prevRevId)?.content.includes('stale tail'), false)
    })
  })
})

test('a disk copy differing only in line endings does not add a baseline revision', async (t) => {
  if (skipIfNativeDbUnavailable(t)) return

  await withArtifactDb(t, async () => {
    await withTempProject(async (projectRoot) => {
      assertArtifactDbReady(projectRoot)
      const first = recordWrite({ project: projectRoot, filePath: 'eol.txt', newContent: 'x\ny\n', prevContent: '', source: 'ai_write' })
      const next = recordWrite({ project: projectRoot, filePath: 'eol.txt', newContent: 'x\r\ny\r\nz\r\n', prevContent: 'x\r\ny\r\n', source: 'ai_write' })
      assert.equal(next.prevRevId, first.newRevId)
      assert.equal(next.rev, first.rev + 1)
    })
  })
})

for (const scenario of ['prior staged proposal', 'same-turn staged proposal', 'outside edit', 'applied agent revision']) {
  test(`restore counts use the pre-turn disk content after a ${scenario}`, async (t) => {
    if (skipIfNativeDbUnavailable(t)) return
    await withArtifactDb(t, async () => {
      await withTempProject(async (projectRoot) => {
        const git = (args) => execFileSync('git', args, { cwd: projectRoot, stdio: 'pipe' })
        git(['init', '-q'])
        git(['config', 'user.email', 'fixture@addom.local'])
        git(['config', 'user.name', 'Fixture'])
        git(['config', 'core.autocrlf', 'false'])
        writeRaw(projectRoot, 'README.md', 'title\n')
        git(['add', '.'])
        git(['commit', '-q', '-m', 'baseline'])
        const turn = { threadId: 'thread-disk-baseline', turnId: 'turn-disk-baseline' }
        recordWrite({ project: projectRoot, filePath: 'README.md', newContent: scenario === 'outside edit' ? 'title\n' : 'title\nUnapplied proposal.\n',
          prevContent: 'title\n', source: scenario === 'outside edit' ? 'ai_write' : 'ai_suggestion',
          threadId: turn.threadId, turnId: scenario === 'same-turn staged proposal' ? turn.turnId : 'older-turn' })
        if (scenario === 'outside edit') writeRaw(projectRoot, 'README.md', 'title\nOutside edit.\n')
        const agentApply = scenario === 'applied agent revision'
        const staged = agentApply ? recordWrite({ project: projectRoot, filePath: 'README.md', newContent: 'title\nTemporary edit.\n',
          prevContent: 'title\n', source: 'ai_suggestion', stagedBaseContent: 'title\n',
          note: buildStagedArtifactNote({ operationType: 'write_file', originalPath: 'README.md', targetPath: 'README.md', baseFileExists: true }) }) : null
        const toolName = agentApply ? 'apply_artifact_revision' : 'write_file'
        const writeInput = agentApply ? { revision_id: staged.newRevId } : { path: 'README.md', content: 'title\nTemporary edit.\n' }
        const fileRevisionContext = new Map()
        if (!agentApply) await executeTool(projectRoot, 'read_file', { path: writeInput.path }, { fileRevisionContext })
        const written = await executeTool(projectRoot, toolName, writeInput, { ...turn, fileRevisionContext })
        await resolveToolWriteArtifactMeta({ tc: { name: toolName }, projectFolder: projectRoot,
          toolInput: writeInput, execResult: written, ...turn })
        // Reopening the DB forces the restore to use persisted disk evidence.
        closeDb()
        const toolInput = { path: 'README.md' }
        const restored = await executeTool(projectRoot, 'git_checkout_file', toolInput)
        const net = await resolveToolWriteArtifactMeta({ tc: { name: 'git_checkout_file' }, projectFolder: projectRoot,
          toolInput, execResult: restored, ...turn })
        assert.equal(net.turnNetFromBaseline, true)
        assert.equal(net.turnNetAddedLines, 0)
        assert.equal(net.turnNetRemovedLines, scenario === 'outside edit' ? 1 : 0)
      })
    })
  })
}

test('applied creates and both sides of an applied move retain their disk baselines and execution origin', async (t) => {
  if (skipIfNativeDbUnavailable(t)) return
  await withArtifactDb(t, async () => {
    await withTempProject(async (projectRoot) => {
      const turn = { threadId: 'thread-apply-origin', turnId: 'turn-apply-origin' }
      writeRaw(projectRoot, 'old.txt', 'old content\n')
      for (const [operationType, originalPath, targetPath, base] of [
        ['create_file', 'created.txt', 'created.txt', ''], ['move_file', 'old.txt', 'moved.txt', 'old content\n'],
      ]) {
        const staged = recordWrite({ project: projectRoot, filePath: targetPath, newContent: 'new content\n',
          prevContent: base, source: 'ai_suggestion', stagedBaseContent: base,
          note: buildStagedArtifactNote({ operationType, originalPath, targetPath, baseFileExists: operationType !== 'create_file' }) })
        const applied = await executeTool(projectRoot, 'apply_artifact_revision', { revision_id: staged.newRevId }, turn)
        const revision = getRevision(applied.artifactApply.newRevId)
        assert.equal(revision.origin_thread_id, turn.threadId)
        assert.equal(revision.origin_turn_id, turn.turnId)
        assert.equal(getTurnBaselineContent(projectRoot, targetPath, turn.turnId), '')
      }
      assert.equal(getTurnBaselineContent(projectRoot, 'old.txt', turn.turnId), 'old content\n')
    })
  })
})
