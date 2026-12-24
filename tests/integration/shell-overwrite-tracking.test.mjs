import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-shell-overwrite-'))
process.env.ADDOM_USER_DATA_PATH = path.join(root, 'profile')
const { closeDb } = await import('../../src/main/memory/db.mjs')
const { getRevision, recordWrite } = await import('../../src/main/memory/artifact-store.mjs')
const { takeShellWriteSnapshot, detectShellWriteArtifactChanges } = await import('../../src/main/chat/chat-tool-step.mjs')
const { buildApprovalPolicyForTool, attachSubmittedTerminalCommand } = await import('../../src/main/chat/run-command-approval-policy.mjs')
const { executeApprovedToolStep } = await import('../../src/main/chat/chat-stream-tool-execution.mjs')
const { resolveToolApprovalPromptDecision } = await import('../../src/main/chat/tool-approval-rules.mjs')
test.after(() => { closeDb(); fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }) })

test('copy, move and truncation targets capture the exact overwritten content for undo', async () => {
  for (const command of ['cp source.txt notes.txt', 'copy source.txt notes.txt', 'copy nul notes.txt',
    'mv -f source.txt notes.txt', 'Copy-Item -Force source.txt notes.txt', 'New-Item -Force notes.txt',
    'New-Item -ItemType File -Force -Path notes.txt', 'type nul > notes.txt']) {
    const projectFolder = fs.mkdtempSync(path.join(root, 'project-'))
    const before = 'user canary\r\nkeep exactly\r\n'
    fs.writeFileSync(path.join(projectFolder, 'notes.txt'), before)
    fs.writeFileSync(path.join(projectFolder, 'source.txt'), 'replacement')
    const beforeSnapshot = await takeShellWriteSnapshot(projectFolder, { commandText: command })
    fs.writeFileSync(path.join(projectFolder, 'notes.txt'), command.includes('nul') || command.startsWith('New-Item') ? '' : 'replacement')
    if (command.startsWith('mv ')) fs.unlinkSync(path.join(projectFolder, 'source.txt'))
    const outcome = await detectShellWriteArtifactChanges({ projectFolder, beforeSnapshot, commandText: command, threadId: '', turnId: '' })
    assert.equal(outcome.diagnostics.status, 'hydrated', command)
    const changed = outcome.changes.find(change => change.filePath === 'notes.txt')
    assert.ok(changed?.prevRevId, command)
    assert.equal(getRevision(changed.prevRevId).content, before, command)
    assert.ok(changed.newRevId, command)
    if (command.startsWith('mv ')) {
      const removed = outcome.changes.find(change => change.filePath === 'source.txt')
      assert.equal(getRevision(removed.prevRevId).content, 'replacement')
    }
  }
})

test('Ask reviews overwrites whose pre-image cannot be tracked safely', async () => {
  const projectFolder = fs.mkdtempSync(path.join(root, 'untrackable-'))
  fs.writeFileSync(path.join(projectFolder, 'binary.bin'), Buffer.from([0, 1, 2]))
  fs.writeFileSync(path.join(projectFolder, 'large.txt'), 'x'.repeat(1_048_577))
  fs.mkdirSync(path.join(projectFolder, 'notes'))
  for (const command of ['cp source.txt binary.bin', 'copy source.txt large.txt', 'cp source.txt notes', 'copy source.txt notes', 'cp source.txt *.txt']) {
    const toolInput = { command, cwd: '.' }
    const approvalPolicy = await buildApprovalPolicyForTool({ toolName: 'run_command', toolInput, projectFolder, permissionMode: 'ask' })
    assert.equal(resolveToolApprovalPromptDecision({ toolName: 'run_command', toolInput, projectFolder, permissionMode: 'ask', approvalPolicy }).action, 'prompt', command)
  }
})

test('quoted data cannot invent writes or artifact pre-images', async () => {
  const projectFolder = fs.mkdtempSync(path.join(root, 'data-'))
  fs.writeFileSync(path.join(projectFolder, 'notes.txt'), 'unchanged')
  const snapshot = await takeShellWriteSnapshot(projectFolder, { commandText: 'Write-Output "copy nul notes.txt"' })
  assert.equal(snapshot.candidateStates.has('notes.txt'), false)
})

test('empty files and UTF-8 BOM/CRLF pre-images remain exact and undoable', async () => {
  for (const before of ['', '\uFEFFcanary\r\n']) {
    const projectFolder = fs.mkdtempSync(path.join(root, 'exact-'))
    fs.writeFileSync(path.join(projectFolder, 'notes.txt'), before)
    const commandText = 'copy source.txt notes.txt'
    const beforeSnapshot = await takeShellWriteSnapshot(projectFolder, { commandText })
    fs.writeFileSync(path.join(projectFolder, 'notes.txt'), 'changed')
    const outcome = await detectShellWriteArtifactChanges({ projectFolder, beforeSnapshot, commandText })
    assert.ok(outcome.changes[0].prevRevId)
    assert.equal(getRevision(outcome.changes[0].prevRevId).content, before)
  }
})

test('same-size overwrites with unchanged timestamps still retain their pre-image', async () => {
  const projectFolder = fs.mkdtempSync(path.join(root, 'same-stat-'))
  const file = path.join(projectFolder, 'notes.txt')
  fs.writeFileSync(file, 'before')
  fs.utimesSync(file, 100, 100)
  const commandText = 'copy source.txt notes.txt'
  const beforeSnapshot = await takeShellWriteSnapshot(projectFolder, { commandText })
  fs.writeFileSync(file, 'after!')
  fs.utimesSync(file, 100, 100)
  const outcome = await detectShellWriteArtifactChanges({ projectFolder, beforeSnapshot, commandText })
  assert.equal(outcome.diagnostics.status, 'hydrated')
  assert.equal(getRevision(outcome.changes[0].prevRevId).content, 'before')
})

test('an older LF or staged revision cannot replace an observed CRLF pre-image', async () => {
  for (const source of ['ai_write', 'ai_suggestion']) {
    const projectFolder = fs.mkdtempSync(path.join(root, 'previous-revision-'))
    recordWrite({ project: projectFolder, filePath: 'notes.txt', newContent: 'one\n', source })
    fs.writeFileSync(path.join(projectFolder, 'notes.txt'), 'one\r\n')
    const commandText = 'copy source.txt notes.txt'
    const beforeSnapshot = await takeShellWriteSnapshot(projectFolder, { commandText })
    fs.writeFileSync(path.join(projectFolder, 'notes.txt'), 'replacement')
    const outcome = await detectShellWriteArtifactChanges({ projectFolder, beforeSnapshot, commandText })
    assert.equal(getRevision(outcome.changes[0].prevRevId).content, 'one\r\n')
  }
})

test('copy and move backup options ask rather than overwrite an untracked backup file', async () => {
  const projectFolder = fs.mkdtempSync(path.join(root, 'backup-'))
  for (const file of ['notes.txt', 'notes.txt~', 'source.txt']) fs.writeFileSync(path.join(projectFolder, file), 'canary')
  for (const command of ['cp --backup=simple source.txt notes.txt', 'mv --backup source.txt notes.txt', 'cp -fb source.txt notes.txt', 'cp -S.old source.txt notes.txt']) {
    const toolInput = { command, shell: 'bash' }
    const approvalPolicy = await buildApprovalPolicyForTool({ toolName: 'run_command', toolInput, projectFolder, permissionMode: 'ask' })
    assert.equal(resolveToolApprovalPromptDecision({ toolName: 'run_command', toolInput, projectFolder, permissionMode: 'ask', approvalPolicy }).action, 'prompt', command)
    const snapshot = await takeShellWriteSnapshot(projectFolder, { commandText: command, shell: 'bash' })
    const outcome = await detectShellWriteArtifactChanges({ projectFolder, beforeSnapshot: snapshot, commandText: command })
    assert.equal(outcome.diagnostics.status, 'suppressed')
    assert.deepEqual(outcome.diagnostics.reasonCodes, ['unbounded_path_set'])
  }
})

test('terminal overwrites ask because terminal submissions have no tracked pre-image', () => {
  const projectFolder = fs.mkdtempSync(path.join(root, 'terminal-'))
  fs.writeFileSync(path.join(projectFolder, 'notes.txt'), 'user canary')
  for (const command of ['copy source.txt notes.txt', 'Copy-Item -Force source.txt notes.txt']) {
    const approvalPolicy = attachSubmittedTerminalCommand({ policyDecision: 'allow', action: 'write', actor: 'model' }, {
      toolInput: { data: command, submit: true }, projectFolder, permissionMode: 'ask',
    })
    assert.equal(approvalPolicy.submittedCommand.command, command)
    assert.equal(approvalPolicy.submittedCommand.commandClass, 'unknown_or_high_risk')
    assert.equal(resolveToolApprovalPromptDecision({ toolName: 'terminal_session_write', projectFolder, permissionMode: 'ask', approvalPolicy }).action, 'prompt')
  }
})

test('native argv execution tracks the actual shell, working directory and overwritten file', async () => {
  const projectFolder = fs.mkdtempSync(path.join(root, 'native-'))
  fs.mkdirSync(path.join(projectFolder, 'notes'))
  fs.writeFileSync(path.join(projectFolder, 'notes', 'report.txt'), 'user canary')
  const result = await executeApprovedToolStep({ tc: { name: 'local_shell' }, providerId: 'openai',
    toolInput: { action: { type: 'exec', command: ['powershell', '-Command', 'Copy-Item -Force source.txt report.txt'], workingDirectory: 'notes' } },
    projectFolder, loop: { abortController: new AbortController(), cancelled: false },
    helpers: { takeShellWriteSnapshot, detectShellWriteArtifactChanges,
      isOpenAILocalRuntimeToolName: () => true,
      executeOpenAILocalRuntimeTool: async () => { fs.writeFileSync(path.join(projectFolder, 'notes', 'report.txt'), 'replacement'); return { result: 'copied' } },
      resolveToolWriteArtifactMeta: async () => null, buildMissingDependencyInstallHint: () => '', isAbortError: () => false,
    },
  })
  assert.equal(result.isError, false)
  assert.equal(result.shellWriteDiagnostics.status, 'hydrated')
  assert.equal(result.writeArtifactChanges[0].filePath, 'notes/report.txt')
  assert.equal(getRevision(result.writeArtifactChanges[0].prevRevId).content, 'user canary')
})
