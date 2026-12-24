import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { executeTool } from '../../src/main/tools/fs-tool-executor.mjs'
import { recordToolStepOutcome } from '../../src/main/chat/chat-turn-events.mjs'
import { executeApprovedToolStep } from '../../src/main/chat/chat-stream-tool-execution.mjs'
import { createRequestApprovalHandler } from '../../src/main/chat/approval-flow.mjs'
import { modelToolEvidence, snapshotModelToolMessage } from '../../src/main/chat/persisted-tool-history.mjs'
import { buildToolResultMessage } from '../../src/main/api-clients/ai-provider.mjs'

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-continuity-producers-'))
process.env.ADDOM_USER_DATA_PATH = profile
const { closeDb } = await import('../../src/main/memory/db.mjs')
const { registerProject } = await import('../../src/main/workspace/workspace-store.mjs')
const { createCanonicalRootEventWriter } = await import('../../src/main/chat/canonical-root-event-writer.mjs')
const { readContinuitySources } = await import('../../src/main/chat/continuity/recorded-source-store.mjs')
test.after(() => { closeDb(); fs.rmSync(profile, { recursive: true, force: true }) })

test('git commit producer records the actual hook-modified subject and complete committed paths through execution and persistence', async () => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-continuity-git-'))
  const git = (...args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8', windowsHide: true })
  try {
    git('init'); git('config', 'user.name', 'Test'); git('config', 'user.email', 'test@example.invalid')
    fs.writeFileSync(path.join(repo, 'first.txt'), 'first')
    fs.writeFileSync(path.join(repo, '.git/hooks/pre-commit'), '#!/bin/sh\nprintf extra > extra.txt\ngit add extra.txt\n', { mode: 0o755 })
    fs.writeFileSync(path.join(repo, '.git/hooks/commit-msg'), '#!/bin/sh\nprintf "Actual subject from hook\\n" > "$1"\n', { mode: 0o755 })
    const project = registerProject(repo), threadId = project.activeThread.id
    const tc = { id: 'commit-call', name: 'git_commit' }, toolInput = { message: 'Requested subject', paths: ['first.txt'] }
    const execution = await executeApprovedToolStep({ tc, toolInput, projectFolder: repo, activeThreadId: threadId, activeTurnId: 'commit',
      loop: { abortController: new AbortController(), cancelled: false }, helpers: {
        takeShellWriteSnapshot: async () => null, detectShellWriteArtifactChanges: async () => [],
        isOpenAILocalRuntimeToolName: () => false, executeTool, resolveToolWriteArtifactMeta: async () => null,
        buildMissingDependencyInstallHint: () => '', isAbortError: () => false } })
    assert.equal(execution.isError, false)
    assert.equal(execution.executionFacts.length, 1)
    const evidence = execution.executionFacts[0].payload
    assert.equal(evidence.oid, git('rev-parse', 'HEAD').trim())
    assert.equal(evidence.subject, 'Actual subject from hook')
    assert.deepEqual(evidence.changedPaths.sort(), ['extra.txt', 'first.txt'])
    const writer = createCanonicalRootEventWriter({ threadId, turnId: 'commit' })
    recordToolStepOutcome({ ...execution, tc, toolInput, toolEventInput: toolInput, decision: 'approved', threadId,
      turnId: 'commit', projectFolder: repo, buildToolResultMessage, persistTimelineEvent: writer.persistTimelineEvent })
    assert.equal(readContinuitySources({ threadId }).sources.find(s => s.kind === 'tool_result').meta.executionFacts[0].payload.oid, evidence.oid)
    assert.equal(readContinuitySources({ threadId }).sources.find(s => s.kind === 'tool_result').meta.contextEvidence.message.role, 'tool')
  } finally { fs.rmSync(repo, { recursive: true, force: true }) }
})

const decisions = threadId => readContinuitySources({ threadId }).sources.filter(s => s.kind === 'approval_decision')

test('explicit Allow/Deny is persisted once, wrong-sender responses never record consent, and scopes remain bounded', async () => {
  const threadId = registerProject(path.join(profile, 'approvals')).activeThread.id
  for (const decision of ['approved', 'denied']) {
    const ipc = new EventEmitter(), sender = new EventEmitter(), stranger = new EventEmitter()
    const request = createRequestApprovalHandler({ ipcMainRef: ipc, getToolMetaFn: () => ({}), sendVersionedFn: () => {}, toVersionedChannelFn: channel => channel })
    const promise = request(sender, decision, 'run_command', { command: 'example' }, '/repo', null, null, () => {},
      { threadId, turnId: 'decision', policy: { confirmEachTime: true } })
    ipc.emit(`tool:approval-response:${decision}`, { sender: stranger }, { decision })
    assert.equal(decisions(threadId).length, decision === 'approved' ? 0 : 1)
    ipc.emit(`tool:approval-response:${decision}`, { sender }, { decision, approvalMeta: { grant: { scope: 'rest_of_turn' } } })
    assert.equal((await promise).decision, decision)
  }
  const recorded = decisions(threadId)
  assert.equal(recorded.length, 2)
  assert.deepEqual(recorded.map(s => s.meta.scope), ['once', 'once'])
  assert.deepEqual(recorded.map(s => s.meta.decision), ['approved', 'denied'])
})

test('durable text evidence exceeds the native replay cap without persisting binary output', () => {
  const message = { role: 'tool', content: [{ type: 'tool-result', toolName: 'read_file', toolCallId: 'large', output: { type: 'text', value: 'x'.repeat(300000) } }] }
  assert.equal(snapshotModelToolMessage(message), null)
  assert.equal(modelToolEvidence(message).message.content[0].output.value.length, 300000)
})
