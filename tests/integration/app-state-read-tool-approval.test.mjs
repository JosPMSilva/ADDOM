import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveToolApprovalPromptDecision } from '../../src/main/chat/tool-approval-rules.mjs'

test('reading the agent catalog never asks for approval, while network and file deletes still do', () => {
  for (const permissionMode of ['ask', 'autonomy', 'full_access']) {
    const decision = resolveToolApprovalPromptDecision({ toolName: 'agent_catalog', projectFolder: '/project', permissionMode, toolInput: {} })
    assert.equal(decision.action, 'approve', permissionMode)
  }
  assert.equal(resolveToolApprovalPromptDecision({ toolName: 'list_curated_skills', projectFolder: '/project', permissionMode: 'ask', toolInput: {} }).action, 'prompt')
  assert.equal(resolveToolApprovalPromptDecision({ toolName: 'delete_file', projectFolder: '/project', permissionMode: 'ask', toolInput: { path: 'a.js' } }).action, 'prompt')
})

test('asking the user a question never shows an approval card first', () => {
  for (const permissionMode of ['ask', 'autonomy', 'full_access']) {
    const decision = resolveToolApprovalPromptDecision({ toolName: 'question_user', projectFolder: '/project', permissionMode, toolInput: { question: 'EUR or USD?' } })
    assert.equal(decision.action, 'approve', permissionMode)
  }
})
