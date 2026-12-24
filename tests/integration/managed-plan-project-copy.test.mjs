import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import {
  readManagedPlanDocument,
  savePlanDirection,
  selectPlanAuthoringProfile,
  writeManagedPlanDocument,
} from '../../src/main/chat/plan-runtime-state.mjs'
import { planDocumentFields, planDocumentTitle } from '../../src/main/chat/managed-plan-project-copy.mjs'

function setup(t) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-plan-copy-'))
  t.after(() => fs.rmSync(base, { recursive: true, force: true }))
  const projectRoot = path.join(base, 'project')
  fs.mkdirSync(projectRoot)
  return { base, projectRoot, userDataPath: path.join(base, 'profile') }
}

function draftPlan({ projectRoot, userDataPath }, threadId = 'thread-one') {
  const options = { threadId, userDataPath }
  const direction = savePlanDirection(projectRoot, { summary: 'Add CSV output.', expected_revision: 0 }, options)
  const selected = selectPlanAuthoringProfile(projectRoot, {
    selected_profile: 'implementation',
    expected_revision: direction.plan.revision,
    expected_direction_revision: direction.plan.direction.revision,
  }, options)
  return { options, revision: selected.plan.revision }
}


function write(f, draft, content, extra = {}) {
  return writeManagedPlanDocument(f.projectRoot, { content, expected_revision: draft.revision }, { ...draft.options, ...extra })
}

const copyOf = (f, written) => path.join(f.projectRoot, ...written.plan.document.projectCopyPath.split('/'))

test('a written plan is named by its title and saved under .addom/plans, which Git ignores', (t) => {
  const f = setup(t)
  const written = write(f, draftPlan(f), '# Add CSV `--format` output to the **invoice** CLI\n\n## Steps\n\n- Parse the flag')

  assert.equal(written.plan.document.title, 'Add CSV --format output to the invoice CLI')
  assert.match(written.plan.document.projectCopyPath, /^\.addom\/plans\/\d{4}-\d{2}-\d{2}-add-csv-format-output-to-the-invoice-cli\.md$/)
  assert.equal(written.document.projectCopySaved, true)
  assert.equal(fs.readFileSync(copyOf(f, written), 'utf8'), fs.readFileSync(written.plan.document.filePath, 'utf8'))
  assert.match(fs.readFileSync(path.join(f.projectRoot, '.addom', 'plans', '.gitignore'), 'utf8'), /^\*$/m)

  const read = readManagedPlanDocument(f.projectRoot, { threadId: 'thread-one', userDataPath: f.userDataPath })
  assert.equal(read.name, 'Add CSV --format output to the invoice CLI')
  assert.equal(read.document.projectCopySaved, true)
})

test('a revised plan updates the same project file even when its title changes', (t) => {
  const f = setup(t)
  const draft = draftPlan(f)
  const first = write(f, draft, '# CSV output\n\nFirst revision.')
  const revised = write(f, { ...draft, revision: first.plan.revision }, '# CSV and TSV output\n\nSecond revision.', {
    allowReadyForReviewRevision: true,
  })

  assert.equal(revised.plan.document.projectCopyPath, first.plan.document.projectCopyPath)
  assert.equal(revised.plan.document.title, 'CSV and TSV output')
  assert.equal(fs.readFileSync(copyOf(f, revised), 'utf8'), `# CSV and TSV output\n\nSecond revision.\n`)
  assert.deepEqual(fs.readdirSync(path.join(f.projectRoot, '.addom', 'plans')).sort(), ['.gitignore', path.basename(copyOf(f, first))])
})

test('a plan never replaces another plan or a file of the same name, nor a .gitignore the user changed', (t) => {
  const f = setup(t)
  const plansFolder = path.join(f.projectRoot, '.addom', 'plans')
  fs.mkdirSync(plansFolder, { recursive: true })
  fs.writeFileSync(path.join(plansFolder, '.gitignore'), '# tracked on purpose\n')
  const first = write(f, draftPlan(f, 'thread-one'), '# CSV output\n\nPlan one.')
  const second = write(f, draftPlan(f, 'thread-two'), '# CSV output\n\nPlan two.')

  assert.notEqual(second.plan.document.projectCopyPath, first.plan.document.projectCopyPath)
  assert.match(second.plan.document.projectCopyPath, /-csv-output-2\.md$/)
  assert.equal(fs.readFileSync(copyOf(f, first), 'utf8'), `# CSV output\n\nPlan one.\n`)
  assert.equal(fs.readFileSync(copyOf(f, second), 'utf8'), `# CSV output\n\nPlan two.\n`)
  assert.equal(fs.readFileSync(path.join(plansFolder, '.gitignore'), 'utf8'), '# tracked on purpose\n')
})

test('the managed plan is still written when the project copy cannot be', (t) => {
  const f = setup(t)
  // A copy folder linked outside the project is refused.
  const outside = path.join(f.base, 'outside')
  fs.mkdirSync(outside)
  fs.mkdirSync(path.join(f.projectRoot, '.addom'))
  fs.symlinkSync(outside, path.join(f.projectRoot, '.addom', 'plans'), 'junction')
  const linked = write(f, draftPlan(f), '# Linked plan\n\nBody.')
  assert.equal(linked.plan.lifecycle, 'ready_for_review')
  assert.equal(linked.document.projectCopySaved, false)
  assert.deepEqual(fs.readdirSync(outside), [])
  assert.equal(fs.readFileSync(linked.plan.document.filePath, 'utf8'), `# Linked plan\n\nBody.\n`)

  // A project folder that no longer exists gets no copy and no name for one.
  const gone = { ...f, projectRoot: path.join(f.base, 'missing-project') }
  const orphan = write(gone, draftPlan(gone), '# Orphan plan')
  assert.equal(orphan.plan.document.projectCopyPath, undefined)
  assert.equal(orphan.document.projectCopySaved, false)
  assert.equal(fs.existsSync(gone.projectRoot), false)
})

test('a .addom folder linked outside the project gains nothing, not even an empty plans folder', (t) => {
  const f = setup(t)
  const outside = path.join(f.base, 'outside')
  fs.mkdirSync(outside)
  fs.symlinkSync(outside, path.join(f.projectRoot, '.addom'), 'junction')
  const written = write(f, draftPlan(f), '# Linked plan\n\nBody.')

  assert.equal(written.document.projectCopySaved, false)
  assert.deepEqual(fs.readdirSync(outside), [])
  const read = readManagedPlanDocument(f.projectRoot, { threadId: 'thread-one', userDataPath: f.userDataPath })
  assert.equal(read.ok, true)
  assert.equal(read.document.projectCopySaved, false)
})

test('a copy folder that cannot be inspected never stops the plan from being written', (t) => {
  const f = setup(t)
  // A link that points to itself makes every path below it fail to resolve.
  fs.symlinkSync(path.join(f.projectRoot, '.addom'), path.join(f.projectRoot, '.addom'), 'junction')
  const draft = draftPlan(f)
  const written = write(f, draft, '# Looping folder\n\nBody.')
  assert.equal(written.plan.lifecycle, 'ready_for_review')
  assert.equal(written.document.projectCopySaved, false)
  assert.equal(fs.readFileSync(written.plan.document.filePath, 'utf8'), `# Looping folder\n\nBody.\n`)
  const revised = write(f, { ...draft, revision: written.plan.revision }, '# Looping folder\n\nRevised.', { allowReadyForReviewRevision: true })
  assert.equal(revised.document.projectCopySaved, false)
  const read = readManagedPlanDocument(f.projectRoot, { threadId: 'thread-one', userDataPath: f.userDataPath })
  assert.equal(read.ok, true)
  assert.match(read.content, /Revised/)
  assert.equal(read.document.projectCopySaved, false)
})

test('a revision never replaces a file it did not write at its copy name, and takes a free name instead', (t) => {
  const f = setup(t)
  const draft = draftPlan(f)
  // The first copy fails, so its name is only reserved; a file the user creates there later is theirs.
  fs.writeFileSync(path.join(f.projectRoot, '.addom'), 'user file')
  const first = write(f, draft, '# CSV output\n\nFirst.')
  assert.equal(first.document.projectCopySaved, false)
  fs.rmSync(path.join(f.projectRoot, '.addom'))
  fs.mkdirSync(path.join(f.projectRoot, '.addom', 'plans'), { recursive: true })
  fs.writeFileSync(copyOf(f, first), 'user notes\n')

  const second = write(f, { ...draft, revision: first.plan.revision }, '# CSV output\n\nSecond.', { allowReadyForReviewRevision: true })
  assert.equal(fs.readFileSync(copyOf(f, first), 'utf8'), 'user notes\n')
  assert.notEqual(second.plan.document.projectCopyPath, first.plan.document.projectCopyPath)
  assert.equal(second.document.projectCopySaved, true)
  assert.equal(fs.readFileSync(copyOf(f, second), 'utf8'), `# CSV output\n\nSecond.\n`)

  // A copy the user edited is kept the same way; the next revision moves to a free name.
  fs.writeFileSync(copyOf(f, second), '# CSV output\n\nSecond, with my edits.\n')
  const third = write(f, { ...draft, revision: second.plan.revision }, '# CSV output\n\nThird.', { allowReadyForReviewRevision: true })
  assert.equal(fs.readFileSync(copyOf(f, second), 'utf8'), '# CSV output\n\nSecond, with my edits.\n')
  assert.notEqual(third.plan.document.projectCopyPath, second.plan.document.projectCopyPath)
  assert.equal(fs.readFileSync(copyOf(f, third), 'utf8'), `# CSV output\n\nThird.\n`)
})

test('a copy left behind by a failed revision stays the plan\'s one file and is updated at the next revision', (t) => {
  const f = setup(t)
  const draft = draftPlan(f)
  const first = write(f, draft, '# CSV output\n\nFirst.')
  assert.equal(first.savedCopyPath, first.plan.document.projectCopyPath)
  const copy = copyOf(f, first)
  // The second revision cannot reach the copy (its folder is a link while it runs, as a lock would on Windows).
  const plans = path.dirname(copy)
  const outside = path.join(f.base, 'outside')
  fs.mkdirSync(outside)
  fs.renameSync(plans, `${plans}-aside`)
  fs.symlinkSync(outside, plans, 'junction')
  const second = write(f, { ...draft, revision: first.plan.revision }, '# CSV output\n\nSecond.', { allowReadyForReviewRevision: true })
  assert.equal(second.document.projectCopySaved, false)
  assert.equal(second.savedCopyPath, '')
  fs.unlinkSync(plans)
  fs.renameSync(`${plans}-aside`, plans)
  assert.equal(fs.readFileSync(copy, 'utf8'), `# CSV output\n\nFirst.\n`)

  const third = write(f, { ...draft, revision: second.plan.revision }, '# CSV output\n\nThird.', { allowReadyForReviewRevision: true })
  assert.equal(third.plan.document.projectCopyPath, first.plan.document.projectCopyPath)
  assert.equal(third.document.projectCopySaved, true)
  assert.equal(fs.readFileSync(copy, 'utf8'), `# CSV output\n\nThird.\n`)
  assert.deepEqual(fs.readdirSync(path.dirname(copy)).sort(), ['.gitignore', path.basename(copy)])
})

test('a reopened plan reports its copy saved only while the copy holds the current plan', (t) => {
  const f = setup(t)
  const written = write(f, draftPlan(f), '# CSV output\n\nCurrent.')
  const reopen = () => readManagedPlanDocument(f.projectRoot, { threadId: 'thread-one', userDataPath: f.userDataPath })
  assert.equal(reopen().document.projectCopySaved, true)

  fs.writeFileSync(copyOf(f, written), '# CSV output\n\nAn older version.\n')
  assert.equal(reopen().document.projectCopySaved, false)
  fs.rmSync(copyOf(f, written))
  assert.equal(reopen().document.projectCopySaved, false)
})

test('plan titles come from the first level-one heading outside code, and fall back to a plain name', () => {
  assert.equal(planDocumentTitle('Intro\n\n```md\n# Not this\n```\n\n# [Real](https://example.test) title #'), 'Real title')
  assert.equal(planDocumentTitle('## Only a section\n\nNo title.'), '')
  const named = planDocumentFields({ projectRoot: os.tmpdir(), content: '# Ação de exportação', now: new Date(2026, 9, 7) })
  assert.equal(named.projectCopyPath, '.addom/plans/2026-10-07-acao-de-exportacao.md')
  const untitled = planDocumentFields({ projectRoot: os.tmpdir(), content: 'No heading.', now: new Date(2026, 9, 7) })
  assert.equal(untitled.title, undefined)
  assert.equal(untitled.projectCopyPath, '.addom/plans/2026-10-07-plan.md')
})
