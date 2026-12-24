// update_instructions: the model changes an instruction file it was given, with the user's approval outside Full access.
import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const scratch = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'addom-update-instructions-')))
process.env.ADDOM_USER_DATA_PATH = path.join(scratch, 'profile')
fs.mkdirSync(process.env.ADDOM_USER_DATA_PATH, { recursive: true })

const { executeTool } = await import('../../src/main/tools/fs-tool-executor.mjs')
const { noteProjectContextSeen, projectContextHash, projectContextSeen } = await import('../../src/main/chat/project-context.mjs')
const { resolveToolApprovalForStep } = await import('../../src/main/chat/chat-tool-approval.mjs')
const { resolveToolWriteArtifactMeta } = await import('../../src/main/chat/chat-tool-step-artifact-meta.mjs')
const { resolveModeCapability } = await import('../../src/main/chat/turn-mode.mjs')
const { closeDb } = await import('../../src/main/memory/db.mjs')

test.after(() => { closeDb(); fs.rmSync(scratch, { recursive: true, force: true }) })

function project(name, { git = false } = {}) {
  const folder = path.join(scratch, name)
  fs.mkdirSync(folder, { recursive: true })
  if (git) {
    execFileSync('git', ['init', '-q'], { cwd: folder })
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '--allow-empty', '-m', 'init'], { cwd: folder })
  }
  return folder
}
// What a turn start records: the model has each file as it is now.
const seeAll = (threadId, folder) => {
  for (const [key, file] of [['agents', path.join(folder, 'AGENTS.md')], ['project', path.join(folder, 'ADDOM.md')],
    ['global', path.join(process.env.ADDOM_USER_DATA_PATH, 'ADDOM.md')]]) {
    noteProjectContextSeen(threadId, key, fs.existsSync(file) ? projectContextHash(fs.readFileSync(file, 'utf8')) : null)
  }
}
const run = (folder, threadId, input) => executeTool(folder, 'update_instructions', { reason: 'Asked by the user.', ...input }, { threadId, turnId: 'turn_1' })

test('a targeted edit, then a second edit in the same turn, both land', async () => {
  const folder = project('edits')
  fs.writeFileSync(path.join(folder, 'AGENTS.md'), '# Notes\n\nRun tests with npm test.\n')
  seeAll('t-edits', folder)
  const first = await run(folder, 't-edits', { target: 'agents', old_text: 'npm test', new_text: 'bun test' })
  assert.match(first.result, /Changed AGENTS\.md/)
  assert.equal(first.instructionUpdate.relativePath, 'AGENTS.md')
  await run(folder, 't-edits', { target: 'agents', append: 'Install with bun install.' })
  assert.equal(fs.readFileSync(path.join(folder, 'AGENTS.md'), 'utf8'), '# Notes\n\nRun tests with bun test.\nInstall with bun install.\n')
})

test('a file changed since the thread saw it is refused with its current text, then the retry lands', async () => {
  const folder = project('stale')
  fs.writeFileSync(path.join(folder, 'AGENTS.md'), 'Use npm.\n')
  seeAll('t-stale', folder)
  fs.writeFileSync(path.join(folder, 'AGENTS.md'), 'Use pnpm.\n')
  await assert.rejects(run(folder, 't-stale', { target: 'agents', content: 'Use bun.\n' }),
    error => error.code === 'instruction_file_changed' && /Use pnpm\./.test(error.message))
  assert.equal(fs.readFileSync(path.join(folder, 'AGENTS.md'), 'utf8'), 'Use pnpm.\n', 'the newer file is kept')
  await run(folder, 't-stale', { target: 'agents', content: 'Use bun.\n' })
  assert.equal(fs.readFileSync(path.join(folder, 'AGENTS.md'), 'utf8'), 'Use bun.\n')
  // A thread with no turn start in this process (after a restart) gets the text first, too.
  await assert.rejects(run(folder, 't-fresh', { target: 'agents', content: 'Use yarn.\n' }), { code: 'instruction_file_changed' })
  assert.equal(projectContextSeen('t-fresh').agents, projectContextHash('Use bun.\n'))
})

test('bad input is refused before anything is written', async () => {
  const folder = project('input')
  fs.writeFileSync(path.join(folder, 'AGENTS.md'), 'a\na\n')
  seeAll('t-input', folder)
  await assert.rejects(run(folder, 't-input', { target: 'agents', old_text: 'a', new_text: 'b' }), { code: 'old_text_not_unique' })
  await assert.rejects(run(folder, 't-input', { target: 'agents', old_text: 'zz', new_text: 'b' }), { code: 'old_text_not_found' })
  await assert.rejects(run(folder, 't-input', { target: 'agents', content: 'x', append: 'y' }), { code: 'invalid_input' })
  await assert.rejects(run(folder, 't-input', { target: '../secrets', content: 'x' }), /target must be one of/)
  assert.equal(fs.readFileSync(path.join(folder, 'AGENTS.md'), 'utf8'), 'a\na\n')
})

test('creating the project ADDOM.md keeps it out of git; the global file goes to the data folder', async () => {
  const folder = project('create', { git: true })
  seeAll('t-create', folder)
  const created = await run(folder, 't-create', { target: 'project', content: 'Private rule.\n' })
  assert.match(created.result, /Created ADDOM\.md \(this project, private\)\. It is kept out of git \(\/ADDOM\.md/)
  assert.match(execFileSync('git', ['check-ignore', '-v', 'ADDOM.md'], { cwd: folder, encoding: 'utf8' }), /exclude/)
  const global = await run(folder, 't-create', { target: 'global', append: 'Answer briefly.' })
  assert.equal(fs.readFileSync(path.join(process.env.ADDOM_USER_DATA_PATH, 'ADDOM.md'), 'utf8'), 'Answer briefly.\n')
  assert.equal(global.instructionUpdate.relativePath, '', 'the global file is outside the project')
})

async function approve(folder, input, permissionMode) {
  const asked = []
  const result = await resolveToolApprovalForStep({
    sender: null, wid: 1, tc: { id: 'call_u', name: 'update_instructions', input }, toolInput: input, toolEventInput: input,
    stepId: 'step_1', stepSequence: 1, stepStartedAt: Date.now(), activeThreadId: 't-approve', activeTurnId: 'turn_1',
    projectFolder: folder, loop: {}, settings: { permissionMode, commandSafety: {} }, hostFullAccessApprovedForTurn: true,
    send: () => {}, persistTimelineEvent: () => {},
    requestApprovalFn: async (...args) => {
      asked.push(args)
      return { decision: 'approved', approvalMeta: { restOfTurn: true } }
    },
  })
  return { result, asked }
}

test('outside full access each change shows the diff ADDOM computed and asks again; full access applies it', async () => {
  const folder = project('approve')
  fs.writeFileSync(path.join(folder, 'AGENTS.md'), 'Run tests with npm test.\n')
  seeAll('t-approve', folder)
  const input = { target: 'agents', reason: 'The project moved to bun.', old_text: 'npm', new_text: 'bun' }
  for (const mode of ['ask', 'autonomy']) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const { result, asked } = await approve(folder, input, mode)
      assert.equal(result.approvalPromptShown, true, `${mode} asks, attempt ${attempt + 1}`)
      const card = JSON.stringify(asked[0])
      assert.match(card, /Run tests with bun test/, 'the card carries the new text')
      assert.match(card, /AGENTS\.md \(this project, shared\)/)
      assert.match(card, /"restOfTurn":false/, 'no rest-of-turn grant is offered')
    }
  }
  const full = await approve(folder, input, 'full_access')
  assert.equal(full.result.approvalPromptShown, false)
  assert.equal(full.result.decision, 'approved')
})

test('plan turns can change instruction files; thinking turns cannot', () => {
  assert.equal(resolveModeCapability('update_instructions', 'plan').allowed, true)
  assert.equal(resolveModeCapability('update_instructions', 'thinking').allowed, false)
  assert.equal(resolveModeCapability('update_instructions', 'execute').allowed, true)
})

test('a project file change is recorded for the turn\'s changes, with its diff', async () => {
  const folder = project('record')
  fs.writeFileSync(path.join(folder, 'AGENTS.md'), 'one\n')
  seeAll('t-record', folder)
  const execResult = await run(folder, 't-record', { target: 'agents', content: 'one\ntwo\n' })
  const change = await resolveToolWriteArtifactMeta({ tc: { name: 'update_instructions' }, projectFolder: folder,
    toolInput: { target: 'agents' }, execResult, threadId: 't-record', turnId: 'turn_1' })
  assert.equal(change.filePath, 'AGENTS.md')
  assert.equal(change.addedLines, 1)
  assert.equal(change.changeType, 'edited')
  assert.ok(change.newRevId, 'a revision the Changes view can undo')
})

test('a call that cannot apply is refused before any card, with the reason for the model', async () => {
  const { buildDeniedToolCallResult } = await import('../../src/main/chat/chat-stream-rounds-tool-batch-helpers.mjs')
  const folder = project('precheck')
  fs.writeFileSync(path.join(folder, 'AGENTS.md'), 'Use npm.\n')
  seeAll('t-approve', folder)
  const missing = await approve(folder, { target: 'agents', reason: 'r', old_text: 'yarn', new_text: 'bun' }, 'ask')
  assert.equal(missing.result.approvalPromptShown, false, 'no card for old_text that is not there')
  assert.equal(missing.result.decision, 'denied')
  const text = buildDeniedToolCallResult({ toolName: 'update_instructions', denyReason: missing.result.denyReason, approvalPolicy: missing.result.approvalPolicy })
  assert.match(text.result, /did not run\. old_text is not in the file/)
  assert.equal(text.toolErrorCode, 'old_text_not_found')
  fs.writeFileSync(path.join(folder, 'AGENTS.md'), 'Use pnpm.\n')
  const stale = await approve(folder, { target: 'agents', reason: 'r', content: 'Use bun.\n' }, 'ask')
  assert.equal(stale.result.approvalPromptShown, false, 'no card for a file changed since the thread saw it')
  assert.match(buildDeniedToolCallResult({ toolName: 'update_instructions', denyReason: stale.result.denyReason,
    approvalPolicy: stale.result.approvalPolicy }).result, /Use pnpm\./, 'the model gets the current text')
  const redone = await approve(folder, { target: 'agents', reason: 'r', content: 'Use bun.\n' }, 'ask')
  assert.equal(redone.result.approvalPromptShown, true, 'the redone call against the current text asks')
  assert.equal(fs.readFileSync(path.join(folder, 'AGENTS.md'), 'utf8'), 'Use pnpm.\n', 'approval alone writes nothing')
})

test('blank lines before an appended block: none on a new file, at most one below existing text', async () => {
  const folder = project('append-gaps')
  seeAll('t-gaps', folder)
  await run(folder, 't-gaps', { target: 'agents', append: '\n\n## Fallbacks\n- Fail loudly.' })
  const file = path.join(folder, 'AGENTS.md')
  assert.equal(fs.readFileSync(file, 'utf8'), '## Fallbacks\n- Fail loudly.\n')
  await run(folder, 't-gaps', { target: 'agents', append: '\n\n\n## Tests\n- Test first.\n' })
  assert.equal(fs.readFileSync(file, 'utf8'), '## Fallbacks\n- Fail loudly.\n\n## Tests\n- Test first.\n')
  await run(folder, 't-gaps', { target: 'agents', append: '- One job per module.' })
  assert.equal(fs.readFileSync(file, 'utf8'), '## Fallbacks\n- Fail loudly.\n\n## Tests\n- Test first.\n- One job per module.\n', 'an append without blank lines stays tight')
})

test('empty or null unused fields count as not given', async () => {
  const folder = project('optionals')
  fs.writeFileSync(path.join(folder, 'AGENTS.md'), 'a\n')
  seeAll('t-opt', folder)
  await run(folder, 't-opt', { target: 'agents', content: '', append: 'b', old_text: null, new_text: null })
  assert.equal(fs.readFileSync(path.join(folder, 'AGENTS.md'), 'utf8'), 'a\nb\n')
  await assert.rejects(run(folder, 't-opt', { target: 'agents', content: '' }), { code: 'invalid_input' }, 'emptying a file is left to the user')
})

test('helpers are not offered update_instructions', async () => {
  const { resolveAgentRuntimeTooling } = await import('../../src/main/moa/agent-runtime-tooling.mjs')
  for (const canWriteFiles of [false, true]) {
    const { agentTools } = resolveAgentRuntimeTooling({ id: 'r', canWriteFiles }, {})
    assert.equal('update_instructions' in agentTools, false)
  }
})

test('a call that changes nothing runs without a card and writes nothing', async () => {
  const folder = project('noop')
  fs.writeFileSync(path.join(folder, 'AGENTS.md'), 'Use bun.\n')
  seeAll('t-approve', folder)
  const same = await approve(folder, { target: 'agents', reason: 'r', old_text: 'bun', new_text: 'bun' }, 'ask')
  assert.equal(same.result.approvalPromptShown, false)
  assert.equal(same.result.decision, 'approved')
  const result = await run(folder, 't-approve', { target: 'agents', old_text: 'bun', new_text: 'bun' })
  assert.match(String(result.result), /already says this/)
})

test('the card names git state only for the private file, and says when a large change is cut', async () => {
  const { instructionGitNote, instructionChangeLines } = await import('../../src/renderer/components/instruction-approval-view.mjs')
  const note = input => instructionGitNote(input)?.[1] ?? null
  assert.equal(note({ target: 'project', git_state: 'untracked', file_exists: false }), 'ADDOM will keep it out of git.')
  assert.equal(note({ target: 'project', git_state: 'ignored', file_exists: true }), 'Kept out of git.')
  assert.equal(note({ target: 'project', git_state: 'tracked', file_exists: true }), 'Git tracks this file, so the change can be committed.')
  assert.equal(note({ target: 'project', git_state: 'untracked', file_exists: true }), 'Git does not ignore this file.')
  assert.equal(note({ target: 'project', git_state: 'no_repository', file_exists: false }), null)
  assert.equal(note({ target: 'project', git_state: 'unknown', file_exists: true }), null)
  assert.equal(note({ target: 'agents', git_state: 'tracked', file_exists: true }), null, 'AGENTS.md promises nothing about git')
  assert.equal(note({ target: 'global' }), null)

  const small = instructionChangeLines('a\nb\n', 'a\nc\n')
  assert.equal(small.partial, false)
  assert.deepEqual(small.lines, [{ type: 'removed', text: 'b' }, { type: 'added', text: 'c' }])
  const many = n => Array.from({ length: n }, (_, i) => `line ${i}`).join('\n')
  const large = instructionChangeLines(many(1000), many(1000).replaceAll('line', 'row'))
  assert.equal(large.partial, true, 'a cut diff says so')
})

test('a re-include rule refuses a new private file before any card', async () => {
  const { execFileSync } = await import('node:child_process')
  const folder = project('reinclude')
  execFileSync('git', ['init', '-q'], { cwd: folder })
  fs.writeFileSync(path.join(folder, '.gitignore'), '!ADDOM.md\n')
  seeAll('t-approve', folder)
  const refused = await approve(folder, { target: 'project', reason: 'r', content: 'Private.\n' }, 'ask')
  assert.equal(refused.result.approvalPromptShown, false)
  assert.match(String(refused.result.approvalPolicy?.hints?.[0] || ''), /includes it again/)
  assert.equal(fs.existsSync(path.join(folder, 'ADDOM.md')), false)
  assert.doesNotMatch(fs.readFileSync(path.join(folder, '.git', 'info', 'exclude'), 'utf8'), /ADDOM\.md/, 'no entry left behind')
})
