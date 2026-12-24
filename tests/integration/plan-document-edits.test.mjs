import assert from 'node:assert/strict'
import test from 'node:test'
import { applyPlanDocumentEdits, resolvePlanDocumentText } from '../../src/main/chat/plan-document-edits.mjs'

const plan = '# Plan\n\n## One\n\nKeep this exactly.\n\n## Two\n\nChange me.\n\n## Three\n\nAlso keep  this.\n'

test('only the targeted text changes, byte for byte', () => {
  const next = applyPlanDocumentEdits(plan, [{ old_text: 'Change me.', new_text: 'Changed.' }])
  assert.equal(next, plan.replace('Change me.', 'Changed.'))
})

test('several edits read the original document, in any order', () => {
  const next = applyPlanDocumentEdits(plan, [
    { old_text: 'Change me.', new_text: 'Keep this exactly. Twice.' },
    { old_text: 'Keep this exactly.', new_text: 'First.' },
  ])
  assert.equal(next, plan.replace('Keep this exactly.', 'First.').replace('Change me.', 'Keep this exactly. Twice.'))
})

test('a passage can be removed, and line endings are kept', () => {
  assert.equal(applyPlanDocumentEdits(plan, [{ old_text: '## Two\n\nChange me.\n\n', new_text: '' }]), plan.replace('## Two\n\nChange me.\n\n', ''))
  const windows = plan.replace(/\n/g, '\r\n')
  assert.equal(applyPlanDocumentEdits(windows, [{ old_text: 'Two\n\nChange me.', new_text: 'Two\n\nDone.' }]), windows.replace('Change me.', 'Done.'))
})

test('a bad edit changes nothing and says how to recover', () => {
  assert.throws(() => applyPlanDocumentEdits(plan, [{ old_text: 'Missing.', new_text: 'x' }]), /was not found.*Nothing was changed/)
  assert.throws(() => applyPlanDocumentEdits(plan, [{ old_text: 'keep', new_text: 'x' }, { old_text: '##', new_text: 'y' }]), /edits\[0\]\.old_text was not found|matches more than once/)
  assert.throws(() => applyPlanDocumentEdits(plan, [{ old_text: '## ', new_text: '# ' }]), /matches more than once \(lines 3 and 7\)/)
  assert.throws(() => applyPlanDocumentEdits(plan, [{ old_text: 'Change me.', new_text: 'a' }, { old_text: 'me.\n\n## Three', new_text: 'b' }]), /overlap/)
  assert.throws(() => applyPlanDocumentEdits(plan, [{ old_text: 'Change me.', new_text: 'Change me.' }]), /change nothing/)
  assert.throws(() => applyPlanDocumentEdits(plan, []), /at least one/)
  // One edit that changes nothing does not refuse the others.
  assert.equal(applyPlanDocumentEdits(plan, [{ old_text: '## Two', new_text: '## Two' }, { old_text: 'Change me.', new_text: 'Done.' }]),
    plan.replace('Change me.', 'Done.'))
})

test('edits that would leave the plan empty are refused', () => {
  assert.throws(() => resolvePlanDocumentText({ edits: [{ old_text: '# Plan', new_text: '' }] }, () => '# Plan'), /leave the plan empty/)
})
