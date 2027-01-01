import test from 'node:test'
import assert from 'node:assert/strict'
import { initializeRendererI18n } from '../../src/renderer/i18n/init.mjs'
import { resolveExecutionToolLabelParts } from '../../src/renderer/components/chat/live-execution-stream-labels.mjs'
import { resolveCanonicalToolKind } from '../../src/renderer/store/chat/live-execution-store-activity.mjs'
import { extractToolIdentityDetail } from '../../src/common/chat/tool-identity.mjs'
import { summarizeExecutionActions } from '../../src/renderer/components/chat/execution-collapsed-summary.mjs'
import { buildExecutionStreamItems } from '../../src/renderer/components/chat/live-execution-stream-items.mjs'
import { formatCountPart } from '../../src/renderer/components/chat/live-execution-stream-clusters.mjs'

function labelFor(toolName, toolInput, state = 'succeeded') {
  const toolKind = resolveCanonicalToolKind({ toolName })
  const inputDetail = extractToolIdentityDetail({ toolKind, toolInput })
  return resolveExecutionToolLabelParts({ toolKind, state, inputDetail }).label
}

test('attachment saves name their destination and keep their verb in summaries', async () => {
  await initializeRendererI18n({ uiLocale: 'en' })
  const input = { attachment_id: 'att_1', path: 'assets/form-original.png' }
  assert.equal(labelFor('save_attachment', input, 'running'), 'Saving attachment form-original.png')
  assert.equal(labelFor('save_attachment', input), 'Saved attachment form-original.png')
  assert.equal(labelFor('save_attachment', input, 'failed'), 'Failed to save attachment form-original.png')
  assert.equal(formatCountPart(resolveCanonicalToolKind({ toolName: 'save_attachment' }), 1), 'Saved attachment')
})

test('restore, rollback, commit and rename rows say what they did and to what', async () => {
  await initializeRendererI18n({ uiLocale: 'en' })
  assert.equal(labelFor('git_checkout_file', { path: 'README.md', ref: 'HEAD' }), 'Restored README.md')
  assert.equal(labelFor('rollback_file', { path: 'docs/README.md', revision_id: 'a_1' }), 'Rolled back README.md')
  assert.equal(
    labelFor('git_commit', { message_preview: 'Rename db-counts script to count-rows\n\nLonger body.', paths: [] }),
    'Committed Rename db-counts script to count-rows',
  )
  assert.equal(
    labelFor('rename_file', { old_path: 'backend/scripts/db-counts.js', new_path: 'backend/scripts/count-rows.js' }),
    'Renamed db-counts.js → count-rows.js',
  )
  assert.equal(labelFor('rename_file', { old_path: 'a.js', new_path: 'b.js' }, 'running'), 'Renaming a.js → b.js')
  assert.equal(labelFor('git_commit', { message_preview: 'x' }, 'failed'), 'Commit failed x')
  assert.equal(labelFor('git_checkout_file', {}, 'succeeded'), 'Restored')
  assert.equal(labelFor('git_commit', { message_preview: 'Fix totals' }, 'cancelled'), 'Cancelled Fix totals')
})

test('the collapsed summary names commits and renames instead of "Ran tool"', async () => {
  await initializeRendererI18n({ uiLocale: 'en' })
  const items = buildExecutionStreamItems({
    itemOrder: ['tool:s1', 'tool:s2'],
    sessionsById: {
      s1: { id: 's1', toolKind: 'file_rename', toolName: 'rename_file', state: 'succeeded', inputDetail: 'a/old.js → a/new.js', toolInput: { old_path: 'a/old.js', new_path: 'a/new.js' } },
      s2: { id: 's2', toolKind: 'git_commit', toolName: 'git_commit', state: 'succeeded', inputDetail: 'Rename old to new', toolInput: { message_preview: 'Rename old to new' } },
    },
    reasoningById: {},
  }, { tools: true }, { collapseSettled: false })
  const summary = summarizeExecutionActions({ items })
  const text = JSON.stringify(summary)
  // Kinds only: the rename and the commit are named by what they did, not by file or message.
  assert.equal(summary, 'Renamed · Committed')
  assert.doesNotMatch(text, /Ran tool|old\.js|Rename old to new/)
})

test('Portuguese operation labels are translated', async () => {
  await initializeRendererI18n({ uiLocale: 'pt-BR' })
  assert.equal(labelFor('git_checkout_file', { path: 'README.md' }), 'Restaurado README.md')
  assert.equal(labelFor('git_commit', { message_preview: 'Fix' }), 'Commit feito Fix')
  await initializeRendererI18n({ uiLocale: 'en' })
})

test('plan rows name the plan saved in the project and never show stored plan paths', async () => {
  await initializeRendererI18n({ uiLocale: 'en' })
  const managed = 'C:\\profile\\managed-plans\\0123456789abcdef01234567-89abcdef0123456789abcdef\\plan_1.md'
  const document = { kind: 'managed_plan', planId: 'plan_1', filePath: managed, revision: 3, title: 'CSV output', projectCopyPath: '.addom/plans/2026-10-07-csv-output.md' }
  // Large plan results reach the row truncated, so the identity is read from the partial JSON.
  const written = JSON.stringify({ plan: { planId: 'plan_1', document, direction: { summary: 'x'.repeat(400) } }, document }).slice(0, 700)
  const labelFromOutput = (toolName, output) => {
    const toolKind = resolveCanonicalToolKind({ toolName })
    const inputDetail = extractToolIdentityDetail({ toolKind, output })
    return resolveExecutionToolLabelParts({ toolKind, state: 'succeeded', inputDetail }).label
  }
  assert.equal(labelFromOutput('plan_document_write', written), 'Wrote 2026-10-07-csv-output.md')
  // A write names the copy it saved, and the plan itself when the copy could not be saved.
  const result = (savedCopyPath) => JSON.stringify({ savedCopyPath, plan: { planId: 'plan_1', document, direction: { summary: 'x'.repeat(400) } }, document })
  assert.equal(labelFromOutput('plan_document_write', result(document.projectCopyPath).slice(0, 700)), 'Wrote 2026-10-07-csv-output.md')
  assert.equal(labelFromOutput('plan_document_write', result('').slice(0, 700)), 'Wrote Plan.md')
  assert.equal(labelFromOutput('plan_document_write', result('')), 'Wrote Plan.md')
  const updated = JSON.stringify({ plan: { planId: 'plan_1', document: { kind: 'managed_plan', filePath: managed } } })
  assert.doesNotMatch(labelFromOutput('plan_direction_update', updated), /managed-plans|profile|plan_1/)
})

test('looking back in the conversation is named as such, never as a file search or a file read', async () => {
  await initializeRendererI18n({ uiLocale: 'en' })
  assert.equal(resolveCanonicalToolKind({ toolName: 'search_conversation' }), 'conversation_search')
  assert.equal(resolveCanonicalToolKind({ toolName: 'read_source' }), 'conversation_read')
  assert.equal(labelFor('search_conversation', { query: 'Nerys seal colour' }), 'Searched earlier conversation for Nerys seal colour')
  assert.equal(labelFor('search_conversation', { query: 'Nerys' }, 'running'), 'Searching earlier conversation for Nerys')
  // A source handle means nothing to the reader, so the row names the action alone.
  assert.equal(labelFor('read_source', { handle: 'src_tool_call_7_x', page: 2 }), 'Reopened an earlier source')
  const step = (toolKind) => ({ kind: 'tool', toolKind, state: 'succeeded' })
  const items = [step('conversation_search'), step('conversation_search'), step('conversation_read'), step('file_read')]
  assert.equal(summarizeExecutionActions({ items, t: (key, options) => options?.defaultValue || key }),
    'Searched earlier conversation 2 times · Reopened an earlier source · Read 1 file')
})

test('reading an attached file through read_source is a file read named by the file, never a reopened source', async () => {
  await initializeRendererI18n({ uiLocale: 'en' })
  const pageRead = (page) => ({ source_id: 'attachment:att_memoria', attachment_name: 'Memoria descritiva.pdf', page })
  const toolKind = resolveCanonicalToolKind({ toolName: 'read_source', toolInput: pageRead(1) })
  assert.equal(toolKind, 'file_read')
  const inputDetail = extractToolIdentityDetail({ toolKind, toolInput: pageRead(1) })
  assert.equal(resolveExecutionToolLabelParts({ toolKind, state: 'succeeded', inputDetail }).label, 'Read Memoria descritiva.pdf')
  // An earlier message or tool result is still reopened.
  assert.equal(resolveCanonicalToolKind({ toolName: 'read_source', toolInput: { source_id: 'chat_event:42' } }), 'conversation_read')
  // Six page reads of one attachment are one file.
  const items = [1, 2, 3, 4, 5, 6].map((page) => ({ kind: 'tool', toolKind, toolName: 'read_source', state: 'succeeded',
    toolInput: pageRead(page), identity: inputDetail, fullIdentity: inputDetail, label: `Read ${inputDetail}` }))
  assert.equal(summarizeExecutionActions({ items, t: (key, options) => options?.defaultValue || key }), 'Read 1 file')
})

test('a tool lookup is named as such, never by the tool ids it asked for, and stays out of the header', async () => {
  await initializeRendererI18n({ uiLocale: 'en' })
  for (const toolName of ['tool_search', 'tool_search_tool_regex']) assert.equal(resolveCanonicalToolKind({ toolName }), 'tool_lookup')
  assert.equal(labelFor('tool_search', { query: 'git_status git_diff git_log git_commit' }), 'Looked up tools')
  assert.equal(labelFor('tool_search', { query: 'select:git_status,git_diff' }, 'running'), 'Looking up tools')
  // Reading ADDOM's drawing instructions is its own step, so two different steps never read the same.
  for (const toolName of ['mockup_guide', 'chart_guide']) assert.equal(labelFor(toolName, {}), 'Read a design guide')
  const step = (toolKind) => ({ kind: 'tool', toolKind, state: 'succeeded' })
  assert.equal(summarizeExecutionActions({ items: [step('tool_lookup'), step('file_read')], t: (key, options) => options?.defaultValue || key }), 'Read 1 file')
})

// A plan read changes nothing: it is never shown as "Updated plan", and the plan record it returns
// names no step.
test('plan and planning guide reads say they read the plan, in every state and in clusters', async () => {
  await initializeRendererI18n({ uiLocale: 'en' })
  const planOutput = JSON.stringify({ plan: { planId: 'plan_1', document: { kind: 'managed_plan', filePath: 'profile/managed-plans/a/plan_1.md' } }, content: '# Plan' })
  for (const toolName of ['plan_read', 'planning_skill_read']) {
    assert.equal(resolveCanonicalToolKind({ toolName }), 'plan_read')
    assert.equal(labelFor(toolName, {}, 'running'), 'Reading plan')
    assert.equal(labelFor(toolName, {}), 'Read plan')
    assert.equal(labelFor(toolName, {}, 'failed'), 'Failed to read plan')
    const inputDetail = extractToolIdentityDetail({ toolKind: 'plan_read', output: planOutput })
    assert.equal(resolveExecutionToolLabelParts({ toolKind: 'plan_read', state: 'succeeded', inputDetail }).label, 'Read plan')
  }
  assert.equal(resolveExecutionToolLabelParts({ toolKind: 'plan_read', state: 'cancelled' }).label, 'Plan read cancelled')
  assert.equal(resolveExecutionToolLabelParts({ toolKind: 'plan_read', state: 'interrupted' }).label, 'Plan read interrupted')
  assert.equal(labelFor('plan_direction_update', {}), 'Updated plan')
  assert.equal(formatCountPart('plan_read', 1), 'Read plan')
  assert.equal(formatCountPart('plan_read', 3), 'Read plan 3 times')
  await initializeRendererI18n({ uiLocale: 'de' })
  assert.equal(labelFor('plan_read', {}), 'Plan gelesen')
  assert.equal(formatCountPart('plan_read', 3), 'Plan 3 Mal gelesen')
  await initializeRendererI18n({ uiLocale: 'en' })
})

test('applying an agent change says so, alone and in a group', async () => {
  await initializeRendererI18n({ uiLocale: 'en' })
  const input = { revision_id: 'a_1798002202905_db06e80d', reason: 'Corrected layout' }
  assert.equal(labelFor('apply_artifact_revision', input, 'running'), 'Applying an agent’s change')
  assert.equal(labelFor('apply_artifact_revision', input), 'Applied an agent’s change')
  assert.equal(labelFor('apply_artifact_revision', input, 'failed'), 'Could not apply an agent’s change')
  const kind = resolveCanonicalToolKind({ toolName: 'apply_artifact_revision' })
  assert.equal(formatCountPart(kind, 1), 'Applied an agent’s change')
  assert.equal(formatCountPart(kind, 3), 'Applied 3 agent changes')
})

test('reading the app\'s drawing instructions is a step only when it fails', () => {
  const rows = (state) => buildExecutionStreamItems({
    itemOrder: ['tool:g1', 'tool:g2'],
    sessionsById: {
      g1: { id: 'g1', toolKind: 'guide_read', toolName: 'mockup_guide', state },
      g2: { id: 'g2', toolKind: 'guide_read', toolName: 'chart_guide', state },
    },
    reasoningById: {},
  }, { tools: true }, { collapseSettled: false })
  assert.equal(rows('succeeded').length, 0)
  assert.equal(rows('running').length, 0)
  assert.equal(rows('failed').length, 2)
})
