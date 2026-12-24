import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { normalizeComposerRoleTargets, restoreComposerDraft, buildComposerRoleDelegation, composerRoleTargetsFromDelegation } from '../../src/common/chat/composer-role-targets.mjs'
import { executeOrchestratedAgentCommand } from '../../src/renderer/components/chat/chat-panel-helpers.mjs'
import { resolveMessageRetry } from '../../src/renderer/components/chat/chat-message-actions.mjs'
import { isDirectAgentCommandText, parseDirectAgentCommand } from '../../src/renderer/components/chat/direct-agent-command-parser.mjs'
import { isTurnMessageCandidate } from '../../src/renderer/components/chat/use-turn-message-composer.mjs'
import { normalizeChatTurnOptions, persistTurnUserMessage } from '../../src/main/ipc-handlers/chat-stream-handler-helpers.mjs'
import { mapTimelineFromPersistedEvents } from '../../src/renderer/store/chat/timeline-hydration.mjs'
const preload = createRequire(import.meta.url)('../../src/preload/preload-normalizers.cjs')
const targets = [{ id: 'review', name: 'Reviewer' }]
const text = 'Check HEAD@{1}, stash@{0}, and $h = @{a=1}'

test('draft restoration keeps the typed text, its chips and the selected roles', () => {
  const blocks = [{ id: 'c1', type: 'text', text: 'pasted' }]
  assert.deepEqual(restoreComposerDraft(text), { text, blocks: [], roleTargets: [] })
  assert.deepEqual(restoreComposerDraft({ text, blocks, roleTargets: targets }), { text, blocks, roleTargets: targets })
  assert.deepEqual(restoreComposerDraft({ text: 4, blocks: 'x', roleTargets: 'Reviewer' }), { text: '', blocks: [], roleTargets: [] })
  assert.deepEqual(normalizeComposerRoleTargets([...targets, ...targets, { id: '', name: 'Bad' }]), targets)
})

test('selected IDs route current roles after a rename without rewriting the instruction', () => {
  const selected = buildComposerRoleDelegation(text, targets, [{ id: 'review', name: 'Renamed reviewer', model: 'pinned' }])
  assert.equal(selected.ok, true)
  assert.equal(selected.tasks[0].agentRoleId, 'review')
  assert.equal(selected.tasks[0].agentRole, 'Renamed reviewer')
  assert.equal(selected.tasks[0].instruction, text)
  assert.equal(buildComposerRoleDelegation(text, targets, [{ id: 'other', name: 'Reviewer' }]).ok, false)
  assert.equal(buildComposerRoleDelegation(text, [], []), null)
})

test('picker targets use existing structured delegation through preload and main normalization', async () => {
  const sent = []
  assert.equal(await executeOrchestratedAgentCommand({ rawContent: text, roleTargets: targets,
    activeThreadId: 'thread', projectFolder: 'project', moaRoles: targets,
    isDirectAgentCommandTextFn: () => false, parseDirectAgentCommandFn: () => assert.fail('must route by ID'),
    sendMessage: async (...args) => sent.push(args),
  }), true)
  assert.equal(sent[0][0], text)
  const original = sent[0][2].turnOptions
  for (const options of [original, preload.normalizeChatTurnOptions(original), normalizeChatTurnOptions(original)]) {
    assert.deepEqual(composerRoleTargetsFromDelegation(options.requiredAgentDelegation), targets)
    assert.equal(options.requiredAgentDelegation.tasks[0].instruction, text)
  }
})

test('missing selected IDs produce an error instead of dispatching a different role with the same name', async () => {
  const errors = []
  assert.equal(await executeOrchestratedAgentCommand({ rawContent: text, roleTargets: targets,
    activeThreadId: 'thread', projectFolder: 'project', moaRoles: [{ id: 'other', name: 'Reviewer' }],
    markError: (_id, error) => errors.push(error), sendMessage: () => assert.fail('no fallback'),
  }), true)
  assert.match(errors[0], /no longer available/)
})

test('persisted and hydrated user metadata preserves literal brace text and chip provenance', () => {
  const events = []
  persistTurnUserMessage({ userMessage: text, meta: { composerRoleTargets: targets },
    persistTimelineEvent: (kind, data) => events.push({ kind, content: data.content, meta: data.meta, turn: 'turn' }),
  })
  const mapped = mapTimelineFromPersistedEvents(events)
  assert.equal(mapped.messages[0].content, text)
  assert.deepEqual(mapped.messages[0].composerRoleTargets, targets)
  assert.deepEqual(mapTimelineFromPersistedEvents([{ kind: 'user_message', content: '@{Reviewer} literal' }]).messages[0].composerRoleTargets, [])
})

test('selected-role sends retain the existing no-quick-retry boundary', () => {
  assert.equal(resolveMessageRetry([{ id: 'u', role: 'user', content: text, composerRoleTargets: targets }, { id: 'a', role: 'assistant', content: 'done' }], 'a'), null)
})

test('unselected leading braces cannot trigger dispatch or block ordinary turn messages', async () => {
  assert.equal(await executeOrchestratedAgentCommand({ rawContent: '@{Reviewer} literal', roleTargets: [],
    activeThreadId: 'thread', projectFolder: 'project', moaRoles: targets,
    isDirectAgentCommandTextFn: isDirectAgentCommandText, parseDirectAgentCommandFn: parseDirectAgentCommand,
    sendMessage: () => assert.fail('no unselected dispatch'),
  }), false)
  assert.equal(isTurnMessageCandidate('@{Reviewer} literal'), true)
  assert.equal(isTurnMessageCandidate('@{a=1}'), true)
})

test('selection validation returns translated copy for missing roles and instructions', () => {
  const translated = (key) => `translated:${key}`
  assert.equal(buildComposerRoleDelegation(text, targets, [], translated).message, 'translated:core:composerReferences.selectedRoleMissing')
  assert.equal(buildComposerRoleDelegation('', targets, targets, translated).message, 'translated:core:composerReferences.selectedRoleInstructionMissing')
})
