import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { executeCouncil, resolveCouncilMembers } from '../../src/main/moa/council-mode.mjs'

const roles = [
  { id: 'role_a', name: 'Security Reviewer', providerId: 'openai', model: 'gpt-5.4' },
  { id: 'role_b', name: 'Architecture Reviewer', providerId: 'moonshot', model: 'kimi-k2' },
]

const extendedRoles = [
  ...roles,
  { id: 'role_c', name: 'Performance Reviewer', providerId: 'openai', model: 'gpt-5.4-mini' },
  { id: 'role_d', name: 'Documentation Writer', providerId: 'openai', model: 'gpt-5.4-mini' },
]

const userDataPath = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-council-hardening-'))
process.env.ADDOM_USER_DATA_PATH = userDataPath

test.after(() => {
  try { fs.rmSync(userDataPath, { recursive: true, force: true }) } catch { /* best-effort test cleanup */ }
})

test('executeCouncil returns aborted when the signal is already aborted', async () => {
  const controller = new AbortController()
  controller.abort()

  const result = await executeCouncil({
    instruction: 'Review the architecture.',
    moaRoles: roles,
    projectFolder: process.cwd(),
    abortSignal: controller.signal,
    executeDelegationFn: async () => {
      throw new Error('should not execute')
    },
  })

  assert.equal(result.ok, false)
  assert.equal(result.error, 'aborted')
})

test('resolveCouncilMembers prefers a bounded scored subset by default', () => {
  const members = resolveCouncilMembers(extendedRoles, {
    instruction: 'Run a council review of the auth and permission model.',
  })

  assert.equal(members.length, 3)
  assert.equal(members.some((role) => role.id === 'role_a'), true)
  assert.equal(members.some((role) => role.id === 'role_d'), false)
})

test('resolveCouncilMembers keeps explicit role selections bounded and stable', () => {
  const members = resolveCouncilMembers(extendedRoles, {
    councilRoleIds: ['role_d', 'role_b', 'role_a', 'role_c'],
    maxMembers: 3,
  })

  assert.deepEqual(members.map((role) => role.id), ['role_a', 'role_b', 'role_c'])
})

test('executeCouncil returns aborted when the signal is aborted after delegation completes', async () => {
  const controller = new AbortController()

  const result = await executeCouncil({
    instruction: 'Review the architecture.',
    moaRoles: roles,
    projectFolder: process.cwd(),
    abortSignal: controller.signal,
    executeDelegationFn: async () => {
      controller.abort()
      return {
        results: [
          { roleId: 'role_a', roleName: 'Security Reviewer', agentOutput: 'Finding A', status: 'completed' },
          { roleId: 'role_b', roleName: 'Architecture Reviewer', agentOutput: 'Finding B', status: 'completed' },
        ],
      }
    },
  })

  assert.equal(result.ok, false)
  assert.equal(result.error, 'aborted')
})

test('executeCouncil accepts modern delegation envelopes that return agents instead of results', async () => {
  let delegationContext = null
  const result = await executeCouncil({
    instruction: 'Review the project architecture.',
    moaRoles: roles,
    projectFolder: process.cwd(),
    projectId: 'project_01',
    threadId: 'thread_01',
    turnId: 'turn_01',
    executeDelegationFn: async (_tasks, _roles, _vault, _folder, _emit, _signal, context) => {
      delegationContext = context
      return {
      agents: [
        { roleId: 'role_a', role: 'Security Reviewer', output: 'Finding A', status: 'completed' },
        { roleId: 'role_b', role: 'Architecture Reviewer', output: 'Finding B', status: 'completed' },
      ],
      }
    },
  })

  assert.equal(result.ok, true)
  assert.equal(result.successfulOutputs, 2)
  assert.equal(Array.isArray(result.memberOutputs), true)
  assert.deepEqual(result.memberOutputs.map((row) => row.roleId).sort(), ['role_a', 'role_b'])
  assert.match(String(result.synthesisPrompts?.userPrompt || ''), /Finding A/)
  assert.equal(delegationContext.projectId, 'project_01')
  assert.equal(delegationContext.threadId, 'thread_01')
  assert.equal(delegationContext.turnId, 'turn_01')
})

test('executeCouncil excludes non-completed members even if they produced partial output', async () => {
  const result = await executeCouncil({
    instruction: 'Review the project architecture.',
    moaRoles: roles,
    projectFolder: process.cwd(),
    executeDelegationFn: async () => ({
      agents: [
        { roleId: 'role_a', role: 'Security Reviewer', output: 'Finding A', status: 'completed' },
        { roleId: 'role_b', role: 'Architecture Reviewer', output: 'Partial failure text', status: 'timeout' },
      ],
    }),
  })

  assert.equal(result.ok, true)
  assert.equal(result.successfulOutputs, 1)
  assert.equal(result.memberOutputs.length, 2)
  assert.match(String(result.synthesisPrompts?.userPrompt || ''), /Finding A/)
  assert.doesNotMatch(String(result.synthesisPrompts?.userPrompt || ''), /Partial failure text/)
})
