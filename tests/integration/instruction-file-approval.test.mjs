// Changing the project's AGENTS.md or ADDOM.md with a file tool asks every time outside Full access.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { resolveToolApprovalForStep } from '../../src/main/chat/chat-tool-approval.mjs'

const project = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'addom-instruction-approval-')))
fs.writeFileSync(path.join(project, 'AGENTS.md'), 'Run tests with npm test.\n')
fs.writeFileSync(path.join(project, 'notes.md'), 'x\n')
test.after(() => fs.rmSync(project, { recursive: true, force: true }))

async function approve(name, input, { permissionMode = 'ask', turnId = 'turn_1', hostFullAccessApprovedForTurn = false } = {}) {
  const asked = []
  const result = await resolveToolApprovalForStep({
    sender: null, wid: 1, tc: { id: `call_${name}`, name, input }, toolInput: input, toolEventInput: input,
    stepId: 'step_1', stepSequence: 1, stepStartedAt: Date.now(), activeThreadId: 'thread_rules', activeTurnId: turnId,
    projectFolder: project, loop: {}, settings: { permissionMode, commandSafety: {} }, hostFullAccessApprovedForTurn,
    send: () => {}, persistTimelineEvent: () => {},
    requestApprovalFn: async (...args) => {
      asked.push(args.find(arg => arg && typeof arg === 'object' && 'grantOptions' in arg)?.grantOptions)
      // The user picks "allow for the rest of the turn" wherever the card offers it.
      return { decision: 'approved', approvalMeta: { grant: { scope: 'turn' }, restOfTurn: true } }
    },
  })
  return { result, asked }
}

const writes = [
  ['write_file', { path: 'AGENTS.md', content: 'Run tests with bun test.\n' }],
  ['edit_file', { path: 'agents.md', old_text: 'npm', new_text: 'bun' }],
  ['write_file', { path: './sub/../ADDOM.md', content: 'private\n' }],
  ['rename_file', { old_path: 'notes.md', new_path: 'Addom.md' }],
  ['delete_file', { path: 'AGENTS.md' }],
]

for (const permissionMode of ['ask', 'autonomy']) {
  test(`${permissionMode}: every write to an instruction file asks, and offers no grant`, async () => {
    for (const [name, input] of writes) {
      const first = await approve(name, input, { permissionMode })
      assert.equal(first.result.approvalPromptShown, true, `${name} ${JSON.stringify(input)} asks`)
      assert.equal(first.result.approvalPolicy.instructionFileWrite, true)
      assert.deepEqual(first.asked[0], { restOfTurn: false, alwaysAllowCommand: false }, 'no rest-of-turn or always-allow option')
      // Approving once grants nothing: the same write in the same turn asks again.
      const again = await approve(name, input, { permissionMode, hostFullAccessApprovedForTurn: true })
      assert.equal(again.result.approvalPromptShown, true, `${name} asks again after an approval`)
    }
  })
}

test('full access changes instruction files directly; other files keep their usual rule', async () => {
  for (const [name, input] of writes) {
    const { result } = await approve(name, input, { permissionMode: 'full_access' })
    assert.equal(result.approvalPromptShown, false, `${name} runs directly in full access`)
    assert.equal(result.decision, 'approved')
  }
  const other = await approve('write_file', { path: 'README.md', content: 'x' }, { permissionMode: 'autonomy' })
  assert.equal(other.result.approvalPromptShown, false, 'an ordinary project file in autonomy runs directly')
  assert.equal(other.result.approvalPolicy.instructionFileWrite, undefined)
  const read = await approve('read_file', { path: 'AGENTS.md' }, { permissionMode: 'ask' })
  assert.equal(read.result.approvalPromptShown, false, 'reading an instruction file never asks')
})
