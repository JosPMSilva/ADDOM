import test from 'node:test'
import assert from 'node:assert/strict'
import { hasUnresolvedExecutionFailures, summarizeExecutionActions } from '../../src/renderer/components/chat/execution-collapsed-summary.mjs'
import { buildExecutionStreamItems } from '../../src/renderer/components/chat/live-execution-stream-items.mjs'
import { toToolEventInput } from '../../src/main/chat/tool-event-mapper.mjs'
import { upsertLiveExecutionActivity } from '../../src/renderer/store/chat/live-execution-store.mjs'

const t = (_key, options) => options.defaultValue
// Steps go through the live store, which records each turn as the chat does.
function summarizeSteps(activities) {
  let state
  let createdAt = 1000
  for (const activity of activities) state = upsertLiveExecutionActivity(state, { turnId: 'turn', createdAt: createdAt++, ...activity })
  return summarizeExecutionActions({ items: buildExecutionStreamItems(state.turnsById.turn, { tools: true }, { collapseSettled: false }), t })
}
const action = (kind, identity, state = 'succeeded') => ({
  kind: 'tool',
  toolKind: kind,
  identity,
  fullIdentity: identity,
  state,
  label: `${kind}:${identity}:${state}`,
})

test('a failure is counted once and never named in the collapsed summary', () => {
  assert.equal(summarizeExecutionActions({ items: [action('file_edit', 'a.js', 'failed')], t }), '1 step failed')
  const items = ['a', 'b', 'c', 'd'].map(name => action('file_edit', `${name}.js`, 'failed'))
  assert.equal(summarizeExecutionActions({ items, t }), '4 steps failed')
})

test('the header counts commands instead of showing their code, so other actions keep the room', () => {
  const script = "$j = Get-Content -Raw 'frontend/package-lock.json' | ConvertFrom-Json"
  assert.equal(summarizeExecutionActions({ items: [action('command', script), action('command', `${script} -AsHashtable`)], t }), 'Ran 2 commands')
  assert.equal(summarizeExecutionActions({ items: [action('command', 'npm test')], t }), 'Ran a command')
  const failed = ['a', 'b', 'c', 'd'].map(name => action('command', name, 'failed'))
  assert.equal(summarizeExecutionActions({ items: failed, t }), '4 commands failed')
  const mixed = [{ kind: 'tool', toolKind: 'agent', state: 'succeeded' }, action('file_edit', 'app.js'), action('web', 'example.test'), action('command', script)]
  assert.equal(summarizeExecutionActions({ items: mixed, t }), 'Ran 1 agent · Edited 1 file · Fetched a page')
})

test('summary selects bounded key actions from clusters and leaves recovered failures to the steps', () => {
  const items = [
    {
      kind: 'cluster',
      items: [
        action('file_read', 'package.json'),
        action('file_edit', 'math.js', 'failed'),
        action('file_edit', 'math.js'),
        action('command', 'npm test'),
        action('web', 'example.test'),
        action('file_edit', 'denied.js', 'failed'),
      ].map((item) => (item.identity === 'denied.js' ? { ...item, statusMark: '–', denyReason: 'user_denied' } : item)),
    },
  ]
  const summary = summarizeExecutionActions({ items, t })
  // Kinds only, at most three; the denied edit is counted, the recovered edit is not a failure.
  assert.equal(summary, 'Edited 1 file · Ran a command · Fetched a page · 1 denied')
})

test('reasoning and unnamed placeholders do not invent summary actions', () => {
  assert.equal(
    summarizeExecutionActions({
      items: [
        { kind: 'reasoning', label: 'Reasoned briefly' },
        { ...action('tool', ''), label: 'Ran tool' },
      ],
      t,
    }),
    '',
  )
})

test('a command submitted to a terminal session is counted, literal terminal input is not', () => {
  const lifecycle = (id, toolInput) => [
    { type: 'executing', stepId: id, toolName: 'terminal_session_write', toolInput },
    { type: 'result', stepId: id, toolName: 'terminal_session_write', toolInput },
  ]
  const submitted = summarizeSteps(lifecycle('one', { sessionId: 'term_fixture', data: 'Remove-Item -Recurse -Force build', submit: true }))
  assert.equal(submitted, 'Ran a command')

  const literal = summarizeSteps(lifecycle('two', { sessionId: 'term_fixture', data: 'prompt answer', submit: false }))
  assert.doesNotMatch(literal, /prompt answer/)
})

test('the stored terminal write event still counts as a command', async () => {
  const { toToolEventInput } = await import('../../src/main/chat/tool-event-mapper.mjs')
  const stored = toToolEventInput('terminal_session_write', { sessionId: 'term_fixture', data: 'git status', submit: true })
  assert.equal(stored.submit, true)
  const summary = summarizeSteps([
    { type: 'executing', stepId: 'one', toolName: 'terminal_session_write', toolInput: stored },
    { type: 'result', stepId: 'one', toolName: 'terminal_session_write', toolInput: stored },
  ])
  assert.equal(summary, 'Ran a command')
  assert.equal(toToolEventInput('terminal_session_write', { sessionId: 'term_fixture', data: 'y' }).submit, undefined)
})

test('a failed command is said once, not again as a failed step', () => {
  const only = [action('command', 'node scripts/many-lines.mjs', 'failed')]
  assert.equal(summarizeExecutionActions({ items: only, t }), '1 command failed')
})

test('the header counts only failures whose latest attempt still failed', () => {
  const retried = [action('command', 'npm test', 'failed'), action('command', 'npm test', 'failed'), action('command', 'npm test')]
  assert.equal(summarizeExecutionActions({ items: retried, t }), 'Ran a command')
  const regressed = [action('command', 'npm test'), action('command', 'npm test', 'failed')]
  assert.equal(summarizeExecutionActions({ items: regressed, t }), '1 command failed')
})

test('structured file edit failures recover only after a same-target success', () => {
  const patchFailure = {
    kind: 'tool', toolKind: 'file_edit', toolName: 'apply_patch', state: 'failed',
    failureClass: 'PATCH_FAILED', sessionId: 'patch-1',
    toolInput: { patch: '*** Begin Patch\n*** Update File: src/target.mjs\n@@\n-old\n+new\n*** End Patch' },
  }
  const sameFileEdit = { ...action('file_edit', 'src/target.mjs'), toolName: 'edit_file', toolInput: { path: 'src/target.mjs' } }
  const otherFileEdit = { ...action('file_edit', 'src/other.mjs'), toolName: 'edit_file', toolInput: { path: 'src/other.mjs' } }
  assert.equal(hasUnresolvedExecutionFailures({ items: [patchFailure, sameFileEdit] }), false)
  assert.equal(hasUnresolvedExecutionFailures({ items: [patchFailure, otherFileEdit] }), true)
})

test('persisted patch target paths recover same-file edits after hydration', () => {
  const toolInput = toToolEventInput('apply_patch', { patch: [
    '*** Begin Patch',
    '*** Update File: src/persisted-target.mjs',
    '@@ -1 +1 @@',
    '-old',
    '+new',
    '*** End Patch',
  ].join('\n') })
  const patchFailure = {
    kind: 'tool', toolKind: 'file_edit', toolName: 'apply_patch', state: 'failed',
    failureClass: 'PATCH_FAILED', sessionId: 'persisted-patch', toolInput,
  }
  const sameFileEdit = { ...action('file_edit', 'src/persisted-target.mjs'), toolName: 'edit_file', toolInput: { path: 'src/persisted-target.mjs' } }
  const differentFileEdit = { ...action('file_edit', 'src/another-target.mjs'), toolName: 'edit_file', toolInput: { path: 'src/another-target.mjs' } }
  assert.equal(hasUnresolvedExecutionFailures({ items: [patchFailure, sameFileEdit] }), false)
  assert.equal(hasUnresolvedExecutionFailures({ items: [patchFailure, differentFileEdit] }), true)

  const legacyPersistedFailure = { ...patchFailure, toolInput: { targetPaths: ['src/persisted-target.mjs'] } }
  assert.equal(hasUnresolvedExecutionFailures({ items: [legacyPersistedFailure, sameFileEdit] }), false)
})

test('patch recovery uses full paths and never treats matching basenames as the same target', () => {
  const patch = '  *** Update File: src/a/config.js\n@@\n-old\n+new'
  const failure = {
    ...action('file_edit', 'config.js', 'failed'), toolName: 'apply_patch', failureClass: 'PATCH_FAILED',
    toolInput: { patch },
  }
  const wrongDirectory = { ...action('file_edit', 'config.js'), toolName: 'edit_file', toolInput: { path: 'src/b/config.js' } }
  const rightDirectory = { ...action('file_edit', 'config.js'), toolName: 'edit_file', toolInput: { path: 'src/a/config.js' } }
  assert.equal(hasUnresolvedExecutionFailures({ items: [failure, wrongDirectory] }), true)
  assert.equal(hasUnresolvedExecutionFailures({ items: [failure, rightDirectory] }), false)

  const persistedInput = toToolEventInput('apply_patch', { patch })
  const hydratedFailure = { ...failure, toolInput: persistedInput }
  assert.equal(hasUnresolvedExecutionFailures({ items: [hydratedFailure, wrongDirectory] }), true)
  assert.equal(hasUnresolvedExecutionFailures({ items: [hydratedFailure, rightDirectory] }), false)

  const hydratedTurn = {
    itemOrder: ['tool:patch', 'tool:edit'],
    sessionsById: {
      patch: { id: 'patch', toolKind: 'file_edit', toolName: 'apply_patch', state: 'failed', failureClass: 'PATCH_FAILED', toolInput: persistedInput },
      edit: { id: 'edit', toolKind: 'file_edit', toolName: 'edit_file', state: 'succeeded', toolInput: { path: 'src/b/config.js' } },
    },
  }
  assert.equal(hasUnresolvedExecutionFailures({ items: buildExecutionStreamItems(hydratedTurn, { tools: true }) }), true)
})

test('multi-target patch recovery requires successful coverage for every exact target', () => {
  const patch = '*** Update File: src/a/config.js\n@@\n-a\n+b\n*** Update File: src/b/config.js\n@@\n-c\n+d'
  const failure = {
    ...action('file_edit', '', 'failed'), toolName: 'apply_patch', failureClass: 'PATCH_FAILED', sessionId: 'multi',
    toolInput: { patch },
  }
  const edit = (path) => ({ ...action('file_edit', path), toolName: 'edit_file', toolInput: { path } })
  assert.equal(hasUnresolvedExecutionFailures({ items: [failure, edit('src/a/config.js')] }), true)
  assert.equal(hasUnresolvedExecutionFailures({ items: [failure, edit('src/a/config.js'), edit('src/b/config.js')] }), false)
  assert.equal(hasUnresolvedExecutionFailures({ items: [failure, edit('src/a/config.js'), edit('config.js')] }), true)
  const persistedFailure = { ...failure, toolInput: toToolEventInput('apply_patch', { patch }) }
  assert.equal(hasUnresolvedExecutionFailures({ items: [persistedFailure, edit('src/a/config.js')] }), true)
  assert.equal(hasUnresolvedExecutionFailures({ items: [persistedFailure, edit('src/a/config.js'), edit('src/b/config.js')] }), false)
  // A later one-target attempt cannot replace a failed multi-target attempt by sharing its first path.
  const singleFailure = { ...action('file_edit', 'src/a/config.js', 'failed'), toolName: 'edit_file', toolInput: { path: 'src/a/config.js' } }
  assert.equal(hasUnresolvedExecutionFailures({ items: [failure, edit('src/a/config.js'), singleFailure] }), true)
})

test('inspection-required patch recovery requires a read then edit for each target', () => {
  const patch = '*** Update File: src/a.js\n@@\n-a\n+b\n*** Update File: src/b.js\n@@\n-c\n+d'
  const failure = {
    ...action('file_edit', '', 'failed'), toolName: 'apply_patch', failureClass: 'FILE_INSPECTION_REQUIRED',
    failureReasonCode: 'inspection_required', toolInput: { patch },
  }
  const read = (path) => ({ ...action('file_read', path), toolName: 'read_file', toolInput: { path } })
  const edit = (path) => ({ ...action('file_edit', path), toolName: 'edit_file', toolInput: { path } })
  assert.equal(hasUnresolvedExecutionFailures({ items: [failure, read('src/b.js'), edit('src/a.js')] }), true)
  assert.equal(hasUnresolvedExecutionFailures({ items: [failure, read('src/a.js'), read('src/b.js'), edit('src/a.js')] }), true)
  assert.equal(hasUnresolvedExecutionFailures({ items: [failure, read('src/a.js'), edit('src/a.js'), read('src/b.js'), edit('src/b.js')] }), false)
  const persistedFailure = { ...failure, toolInput: toToolEventInput('apply_patch', { patch }) }
  assert.equal(hasUnresolvedExecutionFailures({ items: [persistedFailure, read('src/a.js'), read('src/b.js'), edit('src/a.js')] }), true)
  assert.equal(hasUnresolvedExecutionFailures({ items: [persistedFailure, read('src/a.js'), edit('src/a.js'), read('src/b.js'), edit('src/b.js')] }), false)
})

test('patch move and delete failures require their matching completed operation', () => {
  const move = { ...action('file_edit', '', 'failed'), toolName: 'apply_patch', failureClass: 'PATCH_FAILED',
    toolInput: { patch: '*** Update File: src/old.js\n*** Move to: src/new.js' } }
  const rename = { ...action('file_rename', ''), toolName: 'rename_file', toolInput: { old_path: 'src/old.js', new_path: 'src/new.js' } }
  const edit = { ...action('file_edit', 'src/old.js'), toolName: 'edit_file', toolInput: { path: 'src/old.js' } }
  assert.equal(hasUnresolvedExecutionFailures({ items: [move, edit] }), true)
  assert.equal(hasUnresolvedExecutionFailures({ items: [move, rename] }), false)

  const remove = { ...action('file_edit', '', 'failed'), toolName: 'apply_patch', failureClass: 'PATCH_FAILED',
    toolInput: { patch: '*** Delete File: src/gone.js' } }
  assert.equal(hasUnresolvedExecutionFailures({ items: [remove, edit] }), true)
  const deletion = { ...action('file_delete', 'src/gone.js'), toolName: 'delete_file', toolInput: { path: 'src/gone.js' } }
  assert.equal(hasUnresolvedExecutionFailures({ items: [remove, deletion] }), false)
})

test('structural patch recovery is complete, directional, and identical after hydration', () => {
  const assess = (patch, following, { inspection = false, bounded = false } = {}) => {
    const input = bounded ? toToolEventInput('apply_patch', { patch }) : { patch }
    const failure = {
      ...action('file_edit', '', 'failed'), toolName: 'apply_patch', sessionId: 'failed-patch',
      failureClass: inspection ? 'FILE_INSPECTION_REQUIRED' : 'PATCH_FAILED',
      failureReasonCode: inspection ? 'inspection_required' : '', toolInput: input,
    }
    const live = [failure, ...following]
    const persistedFailure = { ...failure, toolInput: input.targetOperations ? input : toToolEventInput('apply_patch', input) }
    const persistedFollowing = following.map((item, index) => ({ ...item,
      toolInput: item.toolName === 'apply_patch'
        ? toToolEventInput(item.toolName, item.toolInput)
        : item.toolInput,
      sessionId: item.sessionId || `next-${index}`,
    }))
    const hydratedTurn = {
      itemOrder: [persistedFailure, ...persistedFollowing].map((item) => `tool:${item.sessionId}`),
      sessionsById: Object.fromEntries([persistedFailure, ...persistedFollowing].map((item) => [item.sessionId, item])),
    }
    const hydrated = buildExecutionStreamItems(hydratedTurn, { tools: true })
    const liveFailed = hasUnresolvedExecutionFailures({ items: live })
    const hydratedFailed = hasUnresolvedExecutionFailures({ items: hydrated })
    if (patch.includes('src/30.js')) {
      assert.equal(input.targetPathsTruncated, true)
      assert.equal(hasUnresolvedExecutionFailures({ items: [failure] }), true)
    }
    assert.equal(hydratedFailed, liveFailed)
    return liveFailed
  }
  const edit = (path) => ({ ...action('file_edit', path), toolName: 'edit_file', toolInput: { path } })
  const deletion = (path) => ({ ...action('file_delete', path), toolName: 'delete_file', toolInput: { path } })
  const rename = (from, to) => ({ ...action('file_rename', '', 'succeeded'), toolName: 'rename_file', toolInput: { old_path: from, new_path: to } })
  const patchRetry = (patch) => ({ ...action('file_edit', '', 'succeeded'), toolName: 'workspace_apply_patch', toolInput: { patch } })

  const truncatedPatch = Array.from({ length: 31 }, (_, index) => `*** Update File: src/${index}.js`).join('\n')
  const retained = toToolEventInput('apply_patch', { patch: truncatedPatch }).targetPaths.map(edit)
  assert.equal(assess(truncatedPatch, retained, { bounded: true }), true)

  const deletePatch = '*** Delete File: src/a.js'
  assert.equal(assess(deletePatch, [edit('src/a.js')]), true)
  assert.equal(assess(deletePatch, [patchRetry(deletePatch)]), false)
  const duplicateUpdatePatch = '*** Update File: src/a.js\n@@\n-old\n+new\n*** Update File: src/a.js\n@@\n-other\n+replacement'
  assert.equal(assess(duplicateUpdatePatch, [edit('src/a.js')]), false)

  const movePatch = '*** Update File: src/a.js\n*** Move to: src/b.js'
  assert.equal(assess(movePatch, [edit('src/a.js'), edit('src/b.js')]), true)
  assert.equal(assess(movePatch, [patchRetry('*** Update File: src/b.js\n*** Move to: src/a.js')]), true)
  assert.equal(assess(movePatch, [patchRetry('*** Update File: src/a.js\n*** Move to: src/x.js'), patchRetry('*** Update File: src/y.js\n*** Move to: src/b.js')]), true)
  assert.equal(assess(movePatch, [patchRetry(movePatch)]), false)
  const legacyMove = {
    ...action('file_edit', '', 'failed'), toolName: 'apply_patch', failureClass: 'PATCH_FAILED',
    toolInput: { targetPaths: ['src/a.js', 'src/b.js'], targetOperations: [
      { operation: 'move', path: 'src/a.js' }, { operation: 'move', path: 'src/b.js' },
      { operation: 'update', path: 'src/c.js' },
    ] },
  }
  assert.equal(hasUnresolvedExecutionFailures({ items: [legacyMove, rename('src/a.js', 'src/b.js')] }), true)
  assert.equal(hasUnresolvedExecutionFailures({ items: [legacyMove, edit('src/c.js')] }), true)

  const addFile = { ...action('file_edit', 'src/new.js', 'failed'), toolName: 'apply_patch', failureClass: 'PATCH_FAILED',
    toolInput: { patch: '*** Add File: src/new.js\n+content' } }
  const writtenFile = { ...action('file_write', 'src/new.js'), toolName: 'write_file', toolInput: { path: 'src/new.js' } }
  assert.equal(hasUnresolvedExecutionFailures({ items: [addFile, writtenFile] }), false)
  assert.equal(hasUnresolvedExecutionFailures({ items: [addFile, edit('src/unrelated.js')] }), true)
  const createdByEdit = { ...action('file_edit', 'src/unrelated.js'), toolName: 'edit_file',
    toolInput: { path: 'src/unrelated.js' }, createdFilePaths: ['src/new.js'] }
  assert.equal(hasUnresolvedExecutionFailures({ items: [addFile, createdByEdit] }), false)

  const multiPatch = `${deletePatch}\n*** Update File: src/c.js\n*** Move to: src/d.js`
  assert.equal(assess(multiPatch, [deletion('src/a.js'), rename('src/c.js', 'src/d.js')]), false)

  const inspectedMove = assess(movePatch, [
    { ...action('file_read', 'src/a.js'), toolName: 'read_file', toolInput: { path: 'src/a.js' } },
    patchRetry(movePatch),
  ], { inspection: true })
  assert.equal(inspectedMove, false, 'a successful source read is sufficient; the destination is not read')
  assert.equal(assess(movePatch, [
    { ...action('file_read', 'src/b.js'), toolName: 'read_file', toolInput: { path: 'src/b.js' } },
    patchRetry(movePatch),
  ], { inspection: true }), true)
})

test('truncated patch targets remain unresolved after success on every retained path', () => {
  const patch = Array.from({ length: 31 }, (_, index) => `*** Update File: src/${index}.js`).join('\n')
  const toolInput = toToolEventInput('apply_patch', { patch })
  const failure = { ...action('file_edit', '', 'failed'), toolName: 'apply_patch', failureClass: 'PATCH_FAILED', toolInput }
  const edits = toolInput.targetPaths.map((path) => ({ ...action('file_edit', path), toolName: 'edit_file', toolInput: { path } }))
  assert.equal(hasUnresolvedExecutionFailures({ items: [failure, ...edits] }), true)
})

test('inspection-required edits need a successful same-target read before a successful edit', () => {
  const refused = {
    ...action('file_edit', 'src/target.mjs', 'failed'), toolName: 'edit_file', sessionId: 'refused',
    failureReasonCode: 'inspection_required', failureClass: 'FILE_INSPECTION_REQUIRED',
    toolInput: { path: 'src/target.mjs' },
  }
  const read = { ...action('file_read', 'src/target.mjs'), toolName: 'read_file', toolInput: { path: 'src/target.mjs' } }
  const edit = { ...action('file_edit', 'src/target.mjs'), toolName: 'edit_file', toolInput: { path: 'src/target.mjs' } }
  const failedRead = { ...read, state: 'failed' }
  const failedEdit = { ...edit, state: 'failed' }
  assert.equal(hasUnresolvedExecutionFailures({ items: [refused, edit] }), true)
  assert.equal(hasUnresolvedExecutionFailures({ items: [refused, read, failedEdit] }), true)
  assert.equal(hasUnresolvedExecutionFailures({ items: [refused, read, edit] }), false)
  assert.equal(hasUnresolvedExecutionFailures({ items: [refused, failedRead, edit] }), true)
})

test('structured not-found inspection misses and a missing find_files root do not make the turn fail', () => {
  const misses = ['search_code', 'list_directory', 'read_file', 'view_file_range'].map((toolName, index) => ({
    kind: 'tool', toolKind: ['search', 'file_list', 'file_read', 'file_read'][index],
    toolName, sessionId: `miss-${index}`, state: 'failed', failureReasonCode: 'not_found', failureClass: 'NOT_FOUND',
  }))
  assert.equal(hasUnresolvedExecutionFailures({ items: misses }), false)
  assert.equal(hasUnresolvedExecutionFailures({ items: [misses[0], action('file_edit', 'src/fix.mjs')] }), false)

  const missingRoot = { kind: 'tool', toolKind: 'search', toolName: 'find_files', state: 'failed',
    failureReasonCode: 'search_directory_not_found', failureClass: '' }
  const unrelatedFindError = { ...missingRoot, failureReasonCode: 'executor_failed' }
  const legacyGenericFindMiss = { ...missingRoot, failureReasonCode: 'not_found', failureClass: 'NOT_FOUND' }
  assert.equal(hasUnresolvedExecutionFailures({ items: [missingRoot] }), false)
  assert.equal(hasUnresolvedExecutionFailures({ items: [unrelatedFindError] }), true)
  assert.equal(hasUnresolvedExecutionFailures({ items: [legacyGenericFindMiss] }), false)
  assert.match(summarizeExecutionActions({ items: [unrelatedFindError], t }), /steps? failed/)
})

test('an unrelated successful command does not clear a failed gate command', () => {
  const items = [action('command', 'npm run check:max-lines', 'failed'), action('command', 'npx eslint src/a.mjs')]
  assert.equal(hasUnresolvedExecutionFailures({ items }), true)
})

test('the header keeps same-name attachments and plans apart', () => {
  const mirror = (id) => `C:\\Users\\example\\addom\\attachment-agent-mirrors\\projects\\p1\\threads\\t1\\files\\att_1700000000000_${id}_image.png`
  const plan = (id) => `C:\\Users\\example\\addom\\managed-plans\\${id.repeat(24)}-${'b'.repeat(24)}\\plan.md`
  const reads = [mirror('aaaa-1111'), mirror('bbbb-2222'), plan('a'), plan('c')]
  const turn = {
    itemOrder: reads.map((_, index) => `tool:s${index}`),
    sessionsById: Object.fromEntries(reads.map((path, index) => [
      `s${index}`, { id: `s${index}`, toolKind: 'file_read', state: 'succeeded', inputDetail: path },
    ])),
  }
  assert.equal(summarizeExecutionActions({ items: buildExecutionStreamItems(turn, { tools: true }), t }), 'Read 4 files')
})

test('an agent record saved without tool inputs counts each call, not one per tool name', () => {
  const fetch = (id, state) => ({ kind: 'tool', toolKind: 'web', toolName: 'fetch_page', sessionId: id, identity: '', state, label: 'Fetched page' })
  const items = [
    { kind: 'tool', toolKind: 'agent_start', state: 'succeeded' },
    ...['a', 'b', 'c'].map((id) => fetch(id, 'failed')),
    ...['d', 'e'].map((id) => fetch(id, 'succeeded')),
    fetch('f', 'failed'),
  ]
  const summary = summarizeExecutionActions({ items, t })
  assert.match(summary, /Fetched 2 pages/)
  assert.match(summary, /4 pages not opened$/)
  // A later success of the same named page still clears its failure.
  assert.equal(summarizeExecutionActions({ items: [action('web', 'a.test', 'failed'), action('web', 'a.test')], t }), 'Fetched a page')
})

test('a delegation the schema refused counts as corrected when the next delegation succeeds', () => {
  const call = (id, state, failureReasonCode = '') => ({ kind: 'tool', toolKind: 'agent', toolName: 'delegate_tasks', sessionId: id, identity: `task ${id}`, fullIdentity: `task ${id}`, state, failureReasonCode, label: `agent:${state}` })
  const read = (path, state, failureReasonCode = '') => ({ ...action('file_read', path, state), toolName: 'read_file', failureReasonCode })
  for (const corrected of [
    [call('a', 'failed', 'schema_rejected'), { ...call('b', 'succeeded'), agentCount: 2 }],
    [call('a', 'failed', 'schema_rejected'), call('b', 'failed', 'schema_rejected'), read('README.md', 'succeeded'), call('c', 'succeeded')],
    // The retry is still waiting on its fan-out card or its agents, so the refusal is not the outcome yet.
    [call('a', 'failed', 'schema_rejected'), read('README.md', 'succeeded'), call('b', 'running')],
    // The refused call is recorded under the canonical name, its retry under the alias.
    [{ ...call('a', 'failed', 'schema_rejected'), toolName: 'delegate_to_agents', identity: '', fullIdentity: '' },
      { ...call('b', 'succeeded'), identity: '', fullIdentity: '' }],
  ]) {
    assert.equal(hasUnresolvedExecutionFailures({ items: corrected }), false)
    assert.doesNotMatch(summarizeExecutionActions({ items: corrected, t }), /fail/)
  }
  for (const items of [
    [call('a', 'failed', 'schema_rejected')],
    [call('b', 'succeeded'), call('a', 'failed', 'schema_rejected')],
    [call('a', 'failed', 'schema_rejected'), call('b', 'failed', 'tool_error')],
    [call('a', 'failed', 'tool_error'), call('b', 'succeeded')],
    [call('a', 'failed', 'schema_rejected'), call('b', 'failed', 'tool_error'), call('c', 'succeeded')],
    // A success on another target never clears a refused call of a per-target tool.
    [read('auth.json', 'failed', 'schema_rejected'), read('README.md', 'succeeded')],
  ]) {
    assert.equal(hasUnresolvedExecutionFailures({ items }), true, JSON.stringify(items.map((item) => item.state)))
  }
})

test('browser steps that name no page still show in the header, and a corrected click is not a failure', () => {
  const step = (sessionId, state) => ({ ...action('browser', '', state), toolName: 'browser_action', sessionId })
  const items = [step('a', 'failed'), step('b', 'succeeded'), step('c', 'succeeded')]
  assert.equal(summarizeExecutionActions({ items, t }), 'Used the browser 2 times')
  assert.equal(hasUnresolvedExecutionFailures({ items }), false)
})

test('the header counts browser uses as times, as the step row does, even on the same page', () => {
  const page = (url) => ({ ...action('browser', url), toolName: 'browser_action' })
  const items = [page('amazon.fr'), page('amazon.es'), page('amazon.fr'), { ...page(''), sessionId: 's' }]
  assert.equal(summarizeExecutionActions({ items, t }), 'Used the browser 4 times')
})

test('a search rejected for its pattern and then retried is a recovered slip, not a turn error', () => {
  const search = (id, query, state, failureReasonCode = state === 'failed' ? 'search_pattern_invalid' : '') => ({ kind: 'tool', toolKind: 'search', toolName: 'search_code', sessionId: id, identity: query, fullIdentity: query, state, label: `search:${state}`, failureReasonCode })
  assert.equal(hasUnresolvedExecutionFailures({ items: [search('a', 'remove(', 'failed'), search('b', 'remove(', 'succeeded')] }), false)
  assert.equal(hasUnresolvedExecutionFailures({ items: [search('a', 'remove(', 'failed'), search('b', 'remove[(]', 'succeeded')] }), false)
  // A search that failed last, or with no later search, is still a failure.
  assert.equal(hasUnresolvedExecutionFailures({ items: [search('a', 'x', 'succeeded'), search('b', 'remove(', 'failed')] }), true)
  assert.equal(hasUnresolvedExecutionFailures({ items: [search('a', 'remove(', 'failed')] }), true)
  // A search the user denied, or one that timed out, is not a slip a later search repairs.
  assert.equal(hasUnresolvedExecutionFailures({ items: [search('a', 'x', 'failed', 'user_denied'), search('b', 'y', 'succeeded')] }), true)
  assert.equal(hasUnresolvedExecutionFailures({ items: [search('a', 'x', 'failed', 'timeout'), search('b', 'y', 'succeeded')] }), true)
})

test('a browser step that missed its element and then succeeded at the same action is recovered, not a turn error', () => {
  // Steps carry the element they aimed at, so each has its own action key, as in the app.
  const step = (id, action, state, failureReasonCode = '', selector = id) => ({ kind: 'tool', toolKind: 'browser', toolName: 'browser_action', sessionId: id,
    identity: selector, fullIdentity: selector, state, label: `browser:${state}`, failureReasonCode, toolInput: { action } })
  // Type into #repo missed, the model read the page and typed into the right field.
  const missed = step('a', 'type', 'failed', 'browser_element_not_found', '#repo')
  assert.equal(hasUnresolvedExecutionFailures({ items: [missed, step('b', 'accessibility_tree', 'succeeded'), step('c', 'type', 'succeeded')] }), false)
  assert.equal(hasUnresolvedExecutionFailures({ items: [step('a', 'click', 'failed', 'browser_invalid_input'), step('b', 'click', 'succeeded')] }), false)
  // Only a later success at the same action repairs it; reading the page afterwards is not doing the step.
  assert.equal(hasUnresolvedExecutionFailures({ items: [missed, step('b', 'accessibility_tree', 'succeeded')] }), true)
  // A denied or timed-out browser step stays a failure.
  assert.equal(hasUnresolvedExecutionFailures({ items: [step('a', 'type', 'failed', 'user_denied'), step('b', 'type', 'succeeded')] }), true)
  assert.equal(hasUnresolvedExecutionFailures({ items: [step('a', 'type', 'failed', 'timeout'), step('b', 'type', 'succeeded')] }), true)
})

test('a navigate refused once and then loaded at the same URL is not a turn error', () => {
  // The app's items carry the step's free-text detail as pathKey, which differs between the failed try and the retry.
  const nav = (id, url, state, pathKey, failureReasonCode = '') => ({ kind: 'tool', toolKind: 'browser', toolName: 'browser_action', sessionId: id,
    identity: url.replace(/^https?:\/\//, ''), fullIdentity: '', pathKey, state, label: 'browser:' + state, failureReasonCode, toolInput: { action: 'navigate', url } })
  const refused = nav('n1', 'http://127.0.0.1:5173/', 'failed', 'page.goto: net::ERR_CONNECTION_REFUSED', 'executor_failed')
  const loaded = nav('n2', 'http://127.0.0.1:5173/', 'succeeded', 'Navigated to http://127.0.0.1:5173/')
  assert.equal(hasUnresolvedExecutionFailures({ items: [refused, loaded] }), false)
  // Another page loading does not undo it.
  assert.equal(hasUnresolvedExecutionFailures({ items: [refused, nav('n3', 'http://localhost:5173/', 'succeeded', 'ok')] }), true)
})

test('multi-file apply_patch counts every distinct edited file and recovers when one target was already read earlier in the turn', () => {
  const patch = '*** Begin Patch\n*** Update File: src/a.js\n@@\n-1\n+2\n*** Update File: src/b.js\n@@\n-3\n+4\n*** End Patch'
  const toolInput = toToolEventInput('apply_patch', { patch })
  const read = (path) => ({ ...action('file_read', path), toolName: 'view_file_range', toolInput: { path } })
  const failedPatch = {
    ...action('file_edit', '', 'failed'),
    toolName: 'apply_patch',
    sessionId: 'patch-fail',
    failureClass: 'FILE_INSPECTION_REQUIRED',
    failureReasonCode: 'inspection_required',
    toolInput,
  }
  const okPatch = {
    ...action('file_edit', '', 'succeeded'),
    toolName: 'apply_patch',
    sessionId: 'patch-ok',
    toolInput,
  }
  const items = [read('src/a.js'), failedPatch, read('src/b.js'), okPatch]
  assert.equal(hasUnresolvedExecutionFailures({ items }), false)
  assert.equal(summarizeExecutionActions({ items, t }), 'Read 2 files · Edited 2 files')
  // Deduplicates when an individual edit_file also touched one of the patched files.
  const withSingleEdit = [...items, { ...action('file_edit', 'src/a.js'), toolName: 'edit_file', toolInput: { path: 'src/a.js' } }]
  assert.equal(summarizeExecutionActions({ items: withSingleEdit, t }), 'Read 2 files · Edited 2 files')
})

test('a step the user stopped is not counted as denied; a refusal or an expired approval is', () => {
  const stopped = { ...action('command', 'node long.js', 'cancelled'), statusMark: '–' }
  assert.equal(summarizeExecutionActions({ items: [action('command', 'git status'), stopped], t }), 'Ran a command')
  const refused = { ...action('command', 'git switch -c x', 'failed'), statusMark: '–', denyReason: 'user_denied' }
  const expired = { ...action('command', 'git switch -c y', 'failed'), statusMark: '–', denyReason: 'timeout' }
  assert.equal(summarizeExecutionActions({ items: [refused, expired], t }), '2 denied')
})

test('a look-up given a path of the wrong kind does not make the turn fail; an edit given one does', () => {
  const searchOnFile = { kind: 'tool', toolKind: 'search', toolName: 'search_code', sessionId: 'kind-1', state: 'failed',
    failureReasonCode: 'path_not_directory', failureClass: '' }
  const readOnFolder = { ...searchOnFile, toolKind: 'file_read', toolName: 'read_file', sessionId: 'kind-2', failureReasonCode: 'path_is_directory' }
  const listMissingFolder = { ...searchOnFile, toolKind: 'file_list', toolName: 'list_directory', sessionId: 'kind-3', failureReasonCode: 'directory_not_found' }
  const grepOnFolder = { ...searchOnFile, toolName: 'grep_file', sessionId: 'kind-5', failureReasonCode: 'path_is_directory' }
  assert.equal(hasUnresolvedExecutionFailures({ items: [searchOnFile, readOnFolder, listMissingFolder, grepOnFolder] }), false)
  assert.doesNotMatch(summarizeExecutionActions({ items: [searchOnFile], t }), /failed/)
  const editOnFolder = { ...searchOnFile, toolKind: 'file_edit', toolName: 'edit_file', sessionId: 'kind-4', failureReasonCode: 'path_is_directory' }
  assert.equal(hasUnresolvedExecutionFailures({ items: [editOnFolder] }), true)
})
