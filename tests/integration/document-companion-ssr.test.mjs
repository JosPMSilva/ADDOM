import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'
import { inlineCodeCases, assertInlineCodeSpans } from '../helpers/inline-code-commonmark-fixtures.mjs'

let DocumentCompanionView = null
let planFold = null

before(async () => {
  const mod = await ssrLoadRendererModule('/components/chat/DocumentCompanionView.jsx')
  DocumentCompanionView = mod?.default || null
  planFold = await ssrLoadRendererModule('/components/chat/managed-plan-fold.mjs')
})

// A plan's steps start folded under their count; unfolding holds per plan for the session.
// Renders the plan folded, then unfolded, and folds it back so other tests start folded.
function renderPlanFoldedAndUnfolded(view) {
  const folded = renderToStaticMarkup(React.createElement(DocumentCompanionView, { view }))
  const unfoldedState = planFold.togglePlanFold(planFold.planFoldFor(view.key), view.key)
  assert.equal(unfoldedState.expanded, true)
  try {
    return { folded, unfolded: renderToStaticMarkup(React.createElement(DocumentCompanionView, { view })) }
  } finally {
    planFold.togglePlanFold(unfoldedState, view.key)
  }
}

after(async () => {
  await closeViteSsrLoader()
})

for (const entry of inlineCodeCases) {
  test(`document companion inline code: ${entry.name}`, () => {
    const html = renderToStaticMarkup(React.createElement(DocumentCompanionView, { view: {
      key: 'code-spans', filePath: 'docs/PLAN.md', initialDocument: { ok: true, content: entry.text },
    } }))
    assertInlineCodeSpans(html, entry.spans)
    if (entry.name === 'unequal runs without a matching closer are literal') assert.match(html, /`a``/)
    if (entry.name === 'unmatched trailing backtick is literal') assert.match(html, /then unmatched `/)
  })
}

test('approved plan shows recorded progress instead of implying every step is implemented', () => {
  const view = { key: 'progress', sourceKind: 'managed_plan', threadId: 'thread', planId: 'plan', initialDocument: {
    ok: true, lifecycle: 'approved', content: '# Plan', tasks: [
      { id: 'a', content: 'Build feature', status: 'completed' },
      { id: 'b', content: 'Verify feature', status: 'pending' },
    ],
  } }
  const { folded, unfolded } = renderPlanFoldedAndUnfolded(view)
  assert.match(folded, /1 of 2 steps completed/)
  assert.doesNotMatch(folded, /Step progress has not been recorded/)
  assert.match(folded, /data-ui="managed-plan-steps-toggle" aria-expanded="false"/)
  assert.doesNotMatch(folded, /data-ui="managed-plan-steps"/)
  assert.match(unfolded, /data-ui="managed-plan-steps-toggle" aria-expanded="true"/)
  assert.match(unfolded, /1 of 2 steps completed/)
  assert.match(unfolded, /aria-checked="true"[^>]*aria-label="Build feature"/)
  assert.match(unfolded, /aria-checked="false"[^>]*aria-label="Verify feature"/)
})

test('an approved plan says its progress is unrecorded until Execute writes its task list', () => {
  const view = { key: 'unrecorded', sourceKind: 'managed_plan', threadId: 'thread', planId: 'plan', initialDocument: {
    ok: true, lifecycle: 'approved', content: '# Plan', tasks: [],
  } }
  const html = renderToStaticMarkup(React.createElement(DocumentCompanionView, { view }))
  assert.match(html, /Approved for implementation\. Step progress has not been recorded\./)
  assert.doesNotMatch(html, /steps completed/)
  assert.doesNotMatch(html, /data-ui="managed-plan-steps"/)
})

test('a finished build keeps showing every step it completed', () => {
  const steps = ['Milestone 2', 'Milestone 3', 'Milestone 4', 'README line']
  const view = { key: 'finished', sourceKind: 'managed_plan', threadId: 'thread', planId: 'plan', initialDocument: {
    ok: true, lifecycle: 'approved', content: '# Plan', tasks: steps.map((content, index) => ({ id: `task_${index + 1}`, content, status: 'completed' })),
  } }
  const { folded, unfolded } = renderPlanFoldedAndUnfolded(view)
  assert.match(folded, /4 of 4 steps completed/)
  assert.match(folded, /aria-expanded="false"/)
  assert.match(unfolded, /4 of 4 steps completed/)
  for (const step of steps) assert.match(unfolded, new RegExp(`aria-checked="true"[^>]*aria-label="${step}"`))
  assert.doesNotMatch(unfolded, /aria-checked="false"/)
})

test('Document companion uses the final-answer Markdown presentation for rich plan content', () => {
  const html = renderToStaticMarkup(React.createElement(DocumentCompanionView, {
    view: {
      key: 'document:project_1:plan',
      type: 'document',
      projectId: 'project_1',
      filePath: 'docs/PLAN.md',
      label: 'PLAN.md',
      initialDocument: {
        ok: true,
        projectId: 'project_1',
        filePath: 'docs/PLAN.md',
        name: 'PLAN.md',
        content: '# Implementation Plan\n\n| Step | Status |\n| --- | --- |\n| Build | Ready |\n\n[Details](details.md)',
      },
    },
  }))

  assert.match(html, /data-ui="document-companion-view"/)
  assert.match(html, /data-document-reading-column="true"/)
  assert.match(html, /max-w-\[960px\]/)
  assert.match(html, /class="final-answer-heading final-answer-heading-1"/)
  assert.match(html, /class="final-answer-table"/)
  assert.match(html, />Details</)
  assert.match(html, /data-ui="document-companion-search"/)
  assert.match(html, /placeholder="Search document"/)
  assert.match(html, /focus-within:ring-2/)
  assert.doesNotMatch(html, />docs\/PLAN\.md</)
})

test('managed plan actions stay compact and gate editor access until approval', () => {
  const baseView = {
    key: 'document:managed-plan:thread_1:plan_1',
    type: 'document',
    sourceKind: 'managed_plan',
    projectRoot: 'C:/workspace/project',
    threadId: 'thread_1',
    planId: 'plan_1',
    label: 'Plan.md',
  }
  const readyHtml = renderToStaticMarkup(React.createElement(DocumentCompanionView, {
    view: {
      ...baseView,
      initialDocument: { ok: true, lifecycle: 'ready_for_review', revision: 1, content: '# Plan' },
    },
  }))
  const approvedHtml = renderToStaticMarkup(React.createElement(DocumentCompanionView, {
    view: {
      ...baseView,
      initialDocument: { ok: true, lifecycle: 'approved', revision: 1, content: '# Plan' },
    },
  }))

  assert.match(readyHtml, /data-ui="managed-plan-save-copy"/)
  assert.match(readyHtml, /data-icon="floppy-disk"/)
  assert.doesNotMatch(readyHtml, /data-ui="managed-plan-open-editor"/)
  assert.match(approvedHtml, /data-ui="managed-plan-open-editor"/)
})

test('a managed plan names its project copy in the header, and says above the plan when the copy is behind', async () => {
  const { documentHoverText, resolveDocumentShownPath } = await ssrLoadRendererModule('/components/chat/document-companion-path.mjs')
  // The hover card shows the name, then the file led by the path's own separator.
  assert.equal(documentHoverText('CSV output', 'C:\\workspace\\project\\.addom\\plans\\csv.md'), 'CSV output\n\\csv.md')
  assert.equal(documentHoverText('Notes', '/home/me/project/docs/notes.md'), 'Notes\n/notes.md')
  assert.equal(documentHoverText('Notes', ''), 'Notes')
  const render = (document) => renderToStaticMarkup(React.createElement(DocumentCompanionView, {
    view: {
      key: 'document:managed-plan:thread_1:plan_1', type: 'document', sourceKind: 'managed_plan',
      projectRoot: 'C:/workspace/project', threadId: 'thread_1', planId: 'plan_1', label: 'CSV output',
      initialDocument: { ok: true, lifecycle: 'ready_for_review', revision: 2, content: '# CSV output', document },
    },
  }))
  const managed = 'C:/profile/managed-plans/0123456789abcdef01234567-89abcdef0123456789abcdef/plan_1.md'
  const copy = '.addom/plans/2026-10-07-csv-output.md'
  const plan = { sourceKind: 'managed_plan', projectRoot: 'C:\\workspace\\project' }
  // The header shows and copies full paths: the project copy, or the managed file for a plan without one.
  assert.equal(resolveDocumentShownPath(plan, { filePath: managed, projectCopyPath: copy }), 'C:\\workspace\\project\\.addom\\plans\\2026-10-07-csv-output.md')
  assert.equal(resolveDocumentShownPath(plan, { filePath: managed }), managed)
  // A project document joins its project folder, with the folder's own separator.
  assert.equal(resolveDocumentShownPath({ projectId: 'p1', filePath: 'docs/notes.md' }, null, 'C:\\workspace\\project\\'), 'C:\\workspace\\project\\docs\\notes.md')
  assert.equal(resolveDocumentShownPath({ projectId: 'p1', filePath: 'docs/notes.md' }, null, '/home/me/project'), '/home/me/project/docs/notes.md')
  // An evidence file is already absolute.
  assert.equal(resolveDocumentShownPath({ projectId: 'evidence', filePath: 'C:/evidence/run.md' }, null, ''), 'C:/evidence/run.md')
  const saved = render({ filePath: managed, projectCopyPath: copy, projectCopySaved: true })
  // The path no longer takes a row above the document.
  assert.doesNotMatch(saved, /managed-plan-path|2026-10-07-csv-output/)
  assert.doesNotMatch(saved, /managed-plan-copy-behind/)

  const behind = render({ filePath: managed, projectCopyPath: copy, projectCopySaved: false })
  assert.match(behind, /data-ui="managed-plan-copy-behind"[^>]*>This revision isn(?:&#x27;|')t saved in the project copy\.</)
  assert.doesNotMatch(behind, /managed-plans/)

  const withoutCopy = render({ filePath: managed, projectCopySaved: false })
  assert.doesNotMatch(withoutCopy, /managed-plan-copy-behind/)
})

test('a document fades out under the toolbar and steps card once it scrolls', () => {
  const html = renderToStaticMarkup(React.createElement(DocumentCompanionView, {
    view: {
      key: 'document:managed-plan:thread_1:plan_1', type: 'document', sourceKind: 'managed_plan',
      projectRoot: 'C:/workspace/project', threadId: 'thread_1', planId: 'plan_1', label: 'Plan',
      initialDocument: { ok: true, lifecycle: 'ready_for_review', revision: 1, content: '# Plan' },
    },
  }))
  // First inside the scroller; the shared CSS rule shows it only after the first few pixels of scroll.
  assert.match(html, /overflow-auto px-5 py-5"[^>]*><div aria-hidden="true" class="pointer-events-none sticky h-0 z-\[1\] -top-5 -mx-5"><div class="[^"]*from-surface to-transparent" data-scroll-top-fade=""/)
})

test('changes waiting to be submitted are listed with the words they are about, each removable', async () => {
  const { default: PlanPendingChanges } = await ssrLoadRendererModule('/components/chat/PlanPendingChanges.jsx')
  const changes = [
    { id: 'a', blockText: 'Match against the sky now.', instruction: 'Name a landmark first.' },
    { id: 'b', blockText: '', instruction: 'Keep it on one page.' },
  ]
  const html = renderToStaticMarkup(React.createElement(PlanPendingChanges, { changes, onRemove: () => {} }))
  assert.match(html, /Match against the sky now\.<\/p><p[^>]*>Name a landmark first\./)
  assert.match(html, /Keep it on one page\./)
  assert.equal(html.match(/aria-label="Remove change"/g).length, 2)
  assert.doesNotMatch(html, / disabled=""/)
  assert.equal(renderToStaticMarkup(React.createElement(PlanPendingChanges, { changes: [] })), '')
})
