import test from 'node:test'
import assert from 'node:assert/strict'

import {
  createCodeComposerBlock,
  createTextComposerBlock,
  normalizeComposerBlocks,
  serializeComposerBlocksAndDraft,
} from '../../src/renderer/components/chat/composer-segments.mjs'
import { deriveComposerDraftMetadata } from '../../src/renderer/components/chat/use-chat-panel-composer-draft-state.mjs'
import {
  applySlashCommandSelection,
  filterSlashCommands,
  resolveSlashCommandMenuState,
  resolveSlashCommandQuery,
  SLASH_COMMANDS,
} from '../../src/renderer/components/chat/slash-command-registry.mjs'

test('two pasted text chips stay apart and are sent a blank line apart', () => {
  const blocks = normalizeComposerBlocks([
    createTextComposerBlock('first paste', 't1'),
    createTextComposerBlock('second paste', 't2'),
  ], { ensureTextSegment: false, ensureTrailingTextSegment: false, mergeAdjacentText: false })
  assert.equal(blocks.length, 2)
  assert.equal(serializeComposerBlocksAndDraft({ blocks, draftText: 'Why?' }), 'first paste\n\nsecond paste\n\nWhy?')
})

test('a chip keeps its file:lines name, which is never sent', () => {
  const [block] = normalizeComposerBlocks([
    { type: 'code', language: 'ts', code: 'return a + b', label: 'sum.ts:2' },
  ], { ensureTextSegment: false, ensureTrailingTextSegment: false })
  assert.equal(block.label, 'sum.ts:2')
  assert.equal(serializeComposerBlocksAndDraft({ blocks: [block], draftText: '' }), '```ts\nreturn a + b\n```')
})

test('serializer uses longer fence when code contains triple backticks', () => {
  const codeBlock = createCodeComposerBlock({
    language: 'md',
    code: '```js\nconst x = 1;\n```',
  }, 'code1')

  const output = serializeComposerBlocksAndDraft({
    blocks: [codeBlock],
    draftText: '',
  })

  assert.match(output, /^````md\n/)
  assert.match(output, /\n````$/)
})

test('serializes code-text-code blocks with safe markdown boundaries', () => {
  const blocks = [
    createCodeComposerBlock({ language: 'js', code: 'If you read this say hello' }, 'c1'),
    { id: 't1', type: 'text', text: 'If you read this say hi' },
    createCodeComposerBlock({ language: 'py', code: 'If you read this say test' }, 'c2'),
  ]

  const output = serializeComposerBlocksAndDraft({ blocks, draftText: '' })

  assert.equal(
    output,
    '```js\nIf you read this say hello\n```\n\nIf you read this say hi\n\n```py\nIf you read this say test\n```',
  )
})

test('composer draft metadata keeps direct-agent detection cheap for plain drafts', () => {
  assert.deepEqual(
    deriveComposerDraftMetadata({
      composerBlocks: [],
      composerDraftText: '@agent fix this flow',
    }),
    {
      hasComposerContent: true,
      isDirectAgentDraft: true,
    },
  )

  assert.deepEqual(
    deriveComposerDraftMetadata({
      composerBlocks: [{ id: 'code', type: 'code', language: 'js', code: '' }],
      composerDraftText: '@agent fix this flow',
    }),
    {
      hasComposerContent: true,
      isDirectAgentDraft: false,
    },
  )

  assert.deepEqual(
    deriveComposerDraftMetadata({
      composerBlocks: [{ id: 'code', type: 'code', language: 'plaintext', code: '  \n' }, { id: 'text', type: 'text', text: '' }],
      composerDraftText: '',
    }),
    {
      hasComposerContent: false,
      isDirectAgentDraft: false,
    },
  )
  assert.equal(
    deriveComposerDraftMetadata({ composerBlocks: [{ id: 'code', type: 'code', code: 'x' }] }).hasComposerContent,
    true,
  )
})

test('slash menu opens for a leading slash token and exposes the full command list', () => {
  const result = resolveSlashCommandMenuState({
    draftText: '/',
    selectionStart: 1,
    selectionEnd: 1,
    slashCommandsEnabled: true,
  })

  assert.equal(result.open, true)
  assert.equal(result.query, '')
  assert.equal(result.items.length, SLASH_COMMANDS.length)
})

test('slash menu filters commands by the typed query', () => {
  const filtered = filterSlashCommands('rev')

  assert.deepEqual(
    filtered.map((item) => item.label),
    ['/review'],
  )
})

test('slash query does not activate for non-leading slash text', () => {
  const result = resolveSlashCommandQuery({
    draftText: 'please /review this',
    selectionStart: 19,
    selectionEnd: 19,
    slashCommandsEnabled: true,
  })

  assert.equal(result, null)
})

test('slash menu stays disabled when composer blocks are present', () => {
  const result = resolveSlashCommandMenuState({
    draftText: '/review',
    selectionStart: 7,
    selectionEnd: 7,
    slashCommandsEnabled: false,
  })

  assert.deepEqual(result, {
    open: false,
    query: '',
    token: '',
    items: [],
  })
})

test('slash selection replaces the leading token with the command template', () => {
  const nextDraft = applySlashCommandSelection({
    draftText: '/rev',
    command: SLASH_COMMANDS.find((item) => item.id === 'review'),
    selectionStart: 4,
    selectionEnd: 4,
    slashCommandsEnabled: true,
  })

  assert.equal(nextDraft, '/review ')
})

test('sending two pasted text chips keeps them apart with a blank line', async () => {
  const fs = await import('node:fs')
  const blocks = [createTextComposerBlock('first paste last line'), createTextComposerBlock('second paste first line')]
  const sent = serializeComposerBlocksAndDraft({
    blocks: normalizeComposerBlocks(blocks, { ensureTextSegment: false, ensureTrailingTextSegment: false, mergeAdjacentText: false }),
    draftText: '',
  })
  assert.equal(sent, 'first paste last line\n\nsecond paste first line')
  // The send path normalizes the same way, so the chips are not merged before they serialize.
  const actions = fs.readFileSync(new URL('../../src/renderer/components/chat/use-chat-panel-composer-actions.mjs', import.meta.url), 'utf8')
  assert.match(actions, /normalizeComposerBlocks\(composerBlocksRef\?\.current, \{\s*ensureTextSegment: false, ensureTrailingTextSegment: false, mergeAdjacentText: false,/)
})

test('Tab queues a follow-up made only of pasted chips or attachments while a turn runs', async () => {
  const fs = await import('node:fs')
  const actions = fs.readFileSync(new URL('../../src/renderer/components/chat/use-chat-panel-composer-actions.mjs', import.meta.url), 'utf8')
  assert.match(actions, /e\.key === 'Tab'[\s\S]{0,160}isStreaming\s*&& \(String\(composerDraftTextRef\?\.current \|\| ''\)\.trim\(\) \|\| composerBlocksRef\?\.current\?\.length \|\| attachedImagesRef\?\.current\?\.length\)\) \{\s*e\.preventDefault\(\)\s*void send\(\{ queue: true \}\)/)
})

test('a command typed where commands do not run is recognised by its first word', async () => {
  const { startsWithSlashCommand } = await import('../../src/renderer/components/chat/slash-command-registry.mjs')
  for (const text of ['/compact', ' /Compact ', '/review the auth module']) assert.equal(startsWithSlashCommand(text), true, text)
  for (const text of ['', 'compact this', '/src/tide.js is wrong', '/compaction']) assert.equal(startsWithSlashCommand(text), false, text)
})
