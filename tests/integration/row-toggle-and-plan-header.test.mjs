import test from 'node:test'
import assert from 'node:assert/strict'

import { shouldRowClickToggle } from '../../src/renderer/components/chat/row-toggle-click.mjs'
import {
  createDocumentCompanionView,
} from '../../src/renderer/components/chat/chat-companion-state.mjs'
import {
  findManagedPlanCompanionView,
  isPlanInProgress,
} from '../../src/renderer/components/chat/chat-companion-plan.mjs'

function fakeElement(name, ownControl = null) {
  return { name, closest: () => ownControl }
}

function rowClick({ target = null, currentTarget = null, ...rest } = {}) {
  const row = currentTarget || fakeElement('row')
  return { button: 0, defaultPrevented: false, target: target || fakeElement('text'), currentTarget: row, ...rest }
}

test('a plain click on a row toggles it', () => {
  assert.equal(shouldRowClickToggle(rowClick()), true)
})

test('a click on a control inside the row keeps that control\'s own action', () => {
  const stopButton = fakeElement('stop')
  assert.equal(shouldRowClickToggle(rowClick({ target: fakeElement('icon', stopButton) })), false)
})

test('a row that is itself a button still toggles', () => {
  const row = fakeElement('row')
  assert.equal(shouldRowClickToggle(rowClick({ currentTarget: row, target: fakeElement('label', row) })), true)
})

test('selecting text, modified clicks, other buttons and handled clicks do not toggle', () => {
  assert.equal(shouldRowClickToggle(rowClick(), { selectionText: 'npm run build' }), false)
  assert.equal(shouldRowClickToggle(rowClick(), { selectionText: '   ' }), true)
  for (const modifier of ['metaKey', 'ctrlKey', 'shiftKey', 'altKey']) {
    assert.equal(shouldRowClickToggle(rowClick({ [modifier]: true })), false, modifier)
  }
  assert.equal(shouldRowClickToggle(rowClick({ button: 1 })), false)
  assert.equal(shouldRowClickToggle(rowClick({ defaultPrevented: true })), false)
  assert.equal(shouldRowClickToggle(null), false)
})

function planView(threadId, planId) {
  return createDocumentCompanionView({ sourceKind: 'managed_plan', projectRoot: 'project', threadId, planId })
}

test('the thread\'s plan view is found by thread, with the implemented plan first', () => {
  const older = planView('t1', 'p1')
  const current = planView('t1', 'p2')
  const other = planView('t2', 'p3')
  const document = createDocumentCompanionView({ projectId: 'project', filePath: 'docs/plan.md' })
  const views = [older, document, current, other]
  assert.equal(findManagedPlanCompanionView(views, 't1', 'p2'), current)
  assert.equal(findManagedPlanCompanionView(views, 't1'), older)
  assert.equal(findManagedPlanCompanionView(views, 't2', 'missing'), other)
  assert.equal(findManagedPlanCompanionView([document], 't1'), null)
  assert.equal(findManagedPlanCompanionView(views, ''), null)
})

test('the plan view has its own key, apart from a project document', () => {
  const plan = planView('t1', 'p1')
  const document = createDocumentCompanionView({ projectId: 'project', filePath: 'managed-plan/p1.md' })
  assert.notEqual(plan.key, document.key)
})

test('a plan is in progress from review through implementation, not once dropped or done', () => {
  const document = { filePath: 'plan.md' }
  const steps = (...statuses) => statuses.map((status, index) => ({ content: `Step ${index + 1}`, status }))
  assert.equal(isPlanInProgress({ document, lifecycle: 'ready_for_review', tasks: [] }), true)
  assert.equal(isPlanInProgress({ document, lifecycle: 'revising', tasks: [] }), true)
  assert.equal(isPlanInProgress({ document, lifecycle: 'approved', tasks: steps('completed', 'in_progress') }), true)
  assert.equal(isPlanInProgress({ document, lifecycle: 'approved', tasks: steps('completed', 'completed') }), false)
  assert.equal(isPlanInProgress({ document, lifecycle: 'drafting', tasks: steps('pending') }), false)
  assert.equal(isPlanInProgress({ lifecycle: 'approved', tasks: steps('pending') }), false)
  assert.equal(isPlanInProgress({ document, lifecycle: 'exploring', tasks: steps('pending') }), false)
  assert.equal(isPlanInProgress({ document, lifecycle: 'superseded', tasks: steps('pending') }), false)
  assert.equal(isPlanInProgress(null), false)
})
