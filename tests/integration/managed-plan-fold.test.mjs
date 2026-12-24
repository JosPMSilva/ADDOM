// The side panel folds a plan's steps; the choice belongs to one plan, even when the view
// switches plans while it stays mounted.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { planFoldFor, planFoldIsCurrent, togglePlanFold } from '../../src/renderer/components/chat/managed-plan-fold.mjs'

test('a plan starts folded and unfolding holds for that plan', () => {
  const fold = planFoldFor('plan:fold-a')
  assert.equal(fold.expanded, false)
  const opened = togglePlanFold(fold, 'plan:fold-a')
  assert.deepEqual(opened, { planKey: 'plan:fold-a', expanded: true })
  assert.equal(planFoldFor('plan:fold-a').expanded, true)
  togglePlanFold(opened, 'plan:fold-a')
  assert.equal(planFoldFor('plan:fold-a').expanded, false)
})

test('switching from an unfolded plan to a folded one reads the new plan and toggles only it', () => {
  const planA = togglePlanFold(planFoldFor('plan:switch-a'), 'plan:switch-a')
  assert.equal(planA.expanded, true)
  // The mounted view keeps plan A's state object while its plan key moves to plan B.
  const shownForB = planFoldIsCurrent(planA, 'plan:switch-b')
  assert.deepEqual(shownForB, { planKey: 'plan:switch-b', expanded: false })
  const openedB = togglePlanFold(planA, 'plan:switch-b')
  assert.deepEqual(openedB, { planKey: 'plan:switch-b', expanded: true })
  assert.equal(planFoldFor('plan:switch-a').expanded, true)
  togglePlanFold(openedB, 'plan:switch-b')
  assert.equal(planFoldFor('plan:switch-b').expanded, false)
  assert.equal(planFoldFor('plan:switch-a').expanded, true)
})

test('the document view gives each plan its own progress component', () => {
  const view = fs.readFileSync(path.resolve('src/renderer/components/chat/DocumentCompanionView.jsx'), 'utf8')
  assert.match(view, /<ManagedPlanProgress key=\{view\?\.key\} documentState=\{documentState\} planKey=\{view\?\.key\} \/>/)
})
