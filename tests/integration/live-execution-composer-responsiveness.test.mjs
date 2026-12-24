import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'
import { buildExecutionStreamItems } from '../../src/renderer/components/chat/live-execution-stream-items.mjs'
import { groupExecutionStreamItems } from '../../src/renderer/components/chat/execution-stream-grouping.mjs'
import { normalizeReasoningPreview } from '../../src/renderer/components/chat/live-execution-reasoning-render.mjs'
import {
  isHeadingOnlyThought,
  setItemRawText,
  thoughtTitles,
} from '../../src/renderer/components/chat/live-execution-stream-thoughts.mjs'
import {
  buildTimelineBlocksWithMeta,
  createTimelineTurnIndexer,
} from '../../src/renderer/components/chat/chat-panel-helpers.mjs'
import { projectStreamingFinalDocument } from '../../src/common/chat/final-document-stream-projector.mjs'
import { hasDelegationPayload, stripDelegationPayloads } from '../../src/common/chat/strip-delegation-payload.mjs'
import {
  collectInlineImageAttachmentIds,
  orderArtifactsByMention,
} from '../../src/renderer/components/chat/final-document/generated-artifact-image.mjs'
import {
  appendLiveExecutionReasoningEvent,
  createEmptyLiveExecutionState,
  markLiveExecutionReasoningDone,
  patchLiveExecutionReasoningMetadata,
} from '../../src/renderer/store/chat/live-execution-store.mjs'
import { flushActiveReasoningBeforeSegmentBump } from '../../src/renderer/store/chat/reasoning-segment-boundary.mjs'
import { stripCssHasRuleBlocks } from '../../scripts/lib/vite-strip-monaco-has-css.mjs'
import { initializeRendererI18n } from '../../src/renderer/i18n/init.mjs'

let CanonicalExecutionStream = null
let AssistantRichContent = null

before(async () => {
  await initializeRendererI18n({ uiLocale: 'en' })
  CanonicalExecutionStream = (await ssrLoadRendererModule('/components/chat/CanonicalExecutionStream.jsx'))?.default || null
  AssistantRichContent = (await ssrLoadRendererModule('/components/chat/AssistantRichContent.jsx'))?.default || null
})

after(async () => {
  await closeViteSsrLoader()
})

function createMemoryLocalStorage() {
  const map = new Map()
  return {
    getItem(key) { return map.has(key) ? map.get(key) : null },
    setItem(key, value) { map.set(String(key), String(value)) },
    removeItem(key) { map.delete(String(key)) },
    clear() { map.clear() },
  }
}

async function withChatStore(testFn) {
  const prevWindow = globalThis.window
  const prevLocalStorage = globalThis.localStorage
  const localStorage = createMemoryLocalStorage()
  let injectedCrypto = false
  if (!globalThis.crypto) {
    globalThis.crypto = { randomUUID: () => `uuid_${Math.random().toString(36).slice(2, 10)}` }
    injectedCrypto = true
  }
  globalThis.window = { localStorage }
  globalThis.localStorage = localStorage

  try {
    const mod = await import(`../../src/renderer/store/useChatStore.js?perfFix=${Date.now()}_${Math.random().toString(36).slice(2, 8)}`)
    const store = mod.default
    if (typeof store?.setState === 'function' && typeof store?.getInitialState === 'function') {
      store.setState(store.getInitialState(), true)
    }
    return await testFn({ store })
  } finally {
    globalThis.window = prevWindow
    globalThis.localStorage = prevLocalStorage
    if (injectedCrypto) delete globalThis.crypto
  }
}

test('execution stream pipeline preserves object identity for untouched items and groups across live deltas', () => {
  const turn = {
    turnId: 'turn-identity',
    status: 'active',
    itemOrder: [],
    sessionsById: {},
    reasoningById: {},
    compactionsById: {
      'compaction:c1': { id: 'compaction:c1', phase: 'applied', startedAt: 50, result: { summarizedCount: 12 } },
    },
  }
  turn.itemOrder.push('compaction:c1')
  for (let round = 0; round < 10; round += 1) {
    const rId = `r-${round}`
    turn.reasoningById[rId] = { id: rId, role: 'reasoning', detail: `Inspecting module ${round} with \`file_${round}.mjs\`.` }
    turn.itemOrder.push(`reasoning:${rId}`)
    for (let t = 0; t < 4; t += 1) {
      const sId = `s-${round}-${t}`
      turn.sessionsById[sId] = {
        id: sId,
        toolKind: 'file_read',
        state: 'succeeded',
        inputDetail: `src/mod_${round}_${t}.mjs`,
        detail: '',
        outputs: [],
      }
      turn.itemOrder.push(`tool:${sId}`)
    }
  }
  turn.reasoningById['r-live'] = { id: 'r-live', role: 'reasoning', detail: 'Drafting the final check' }
  turn.itemOrder.push('reasoning:r-live')

  const cap = { reasoning: true, commentary: true, tools: true }
  const firstItems = buildExecutionStreamItems(turn, cap)
  const firstFlat = firstItems.flatMap((item) => (item.kind === 'cluster' ? item.items : [item]))
  const firstGrouped = groupExecutionStreamItems(firstFlat, {
    collapseReasoning: true,
    streamingItem: firstFlat.at(-1),
    live: true,
  })

  const updatedTurn = {
    ...turn,
    reasoningById: {
      ...turn.reasoningById,
      'r-live': { ...turn.reasoningById['r-live'], detail: 'Drafting the final check and verifying tests.' },
    },
  }
  const secondItems = buildExecutionStreamItems(updatedTurn, cap)
  const secondFlat = secondItems.flatMap((item) => (item.kind === 'cluster' ? item.items : [item]))
  const secondGrouped = groupExecutionStreamItems(secondFlat, {
    collapseReasoning: true,
    streamingItem: secondFlat.at(-1),
    live: true,
  })

  assert.equal(firstFlat.length, secondFlat.length)
  for (let i = 0; i < firstFlat.length - 1; i += 1) {
    assert.strictEqual(secondFlat[i], firstFlat[i], `untouched flat item ${i} (${firstFlat[i].id}) must keep reference`)
  }
  assert.notStrictEqual(secondFlat.at(-1), firstFlat.at(-1))

  assert.equal(firstGrouped.length, secondGrouped.length)
  for (let i = 0; i < firstGrouped.length - 1; i += 1) {
    assert.strictEqual(secondGrouped[i], firstGrouped[i], `untouched top-level row ${i} (${firstGrouped[i].id}) must keep reference`)
  }
})

test('CanonicalExecutionStream caps initial mounted rows on very large live turns with a reveal control', () => {
  assert.ok(CanonicalExecutionStream)
  const items = []
  for (let i = 0; i < 120; i += 1) {
    // Model messages split groups, so each tool stays its own row and the cap is what limits them.
    items.push({ id: `commentary:${i}`, kind: 'commentary', label: `Step ${i}.` })
    items.push({
      id: `tool:${i}`,
      kind: 'tool',
      toolKind: 'file_read',
      state: 'succeeded',
      verb: 'Read',
      identity: `file_${i}.mjs`,
      label: `Read file_${i}.mjs`,
      statusMark: '✓',
      accessibleStatus: 'Succeeded',
      expandable: false,
      evidenceSections: [],
    })
  }
  items.push({ id: 'reasoning:live', kind: 'reasoning', label: 'Final streaming thought tail.' })

  const html = renderToStaticMarkup(React.createElement(CanonicalExecutionStream, {
    items,
    collapseReasoning: true,
    live: true,
    turnId: 'turn-huge',
  }))

  assert.match(html, /data-ui="live-execution-show-earlier"/)
  assert.match(html, /Thinking…/)
  const mountedRows = (html.match(/data-ui="execution-(?:reasoning|evidence-row|evidence-file-row|group)"/g) || []).length
  assert.ok(mountedRows <= 80, `expected at most 80 mounted rows, got ${mountedRows}`)
})

test('appendChunk does not mutate liveExecution and patchLiveExecutionReasoningMetadata is a no-op once reasoning is done', async () => {
  await withChatStore(async ({ store }) => {
    const api = store.getState()
    const id = api.addAssistantPlaceholder()
    api.markStreamStarted(id, { startedAt: 1_000, threadId: 'thread-chunk', turnId: 'turn-chunk' })
    api.appendReasoning(id, 'Checking the final result.', {
      threadId: 'thread-chunk',
      streamMeta: { turnId: 'turn-chunk', threadId: 'thread-chunk', reasoningFlushCount: 1, lastFlushAt: 1_100 },
    })
    api.markReasoningDone(id, { threadId: 'thread-chunk' })

    const beforeChunk = store.getState().liveExecution
    const beforeTurn = beforeChunk.turnsById['turn-chunk']
    assert.ok(beforeTurn)

    api.appendChunk(id, 'Here is the final answer.', {
      threadId: 'thread-chunk',
      streamMeta: { turnId: 'turn-chunk', threadId: 'thread-chunk', textFlushCount: 1, lastFlushAt: 1_200 },
    })

    const afterChunk = store.getState().liveExecution
    assert.strictEqual(afterChunk, beforeChunk)
    assert.strictEqual(afterChunk.turnsById['turn-chunk'], beforeTurn)
  })

  let state = appendLiveExecutionReasoningEvent(createEmptyLiveExecutionState(), {
    threadId: 'thread-patch',
    turnId: 'turn-patch',
    messageId: 'msg-patch',
    reasoningRole: 'reasoning',
    chunk: 'Done thinking.',
    emittedAt: 1_000,
  })
  state = markLiveExecutionReasoningDone(state, {
    threadId: 'thread-patch',
    turnId: 'turn-patch',
    messageId: 'msg-patch',
  })
  const patched = patchLiveExecutionReasoningMetadata(state, {
    threadId: 'thread-patch',
    turnId: 'turn-patch',
    messageId: '',
    streamMeta: { turnId: 'turn-patch', threadId: 'thread-patch', lastFlushAt: 2_000 },
  })
  assert.strictEqual(patched, state)
})

test('normalizeReasoningPreview restores many code spans and URL-adjacent spans accurately without quadratic blowup', () => {
  const repeated = Array.from({ length: 180 }, (_, index) => (
    `Step ${index}: check \`src/mod_${index}.mjs\` and https://example.test/docs/\`path_${index}\` for \`value_${index}\`.`
  )).join('\n\n')
  const normalized = normalizeReasoningPreview(repeated)
  assert.match(normalized, /`src\/mod_0\.mjs`/)
  assert.match(normalized, /`src\/mod_179\.mjs`/)
  assert.match(normalized, /https:\/\/example\.test\/docs\/`path_42`/)
  assert.doesNotMatch(normalized, /__ADDOM_REASONING_CODE_BLOCK_/)
})

test('AssistantRichContent incrementally splits streaming reasoning blocks while preserving markdown and unclosed fences', () => {
  assert.ok(AssistantRichContent)
  const text = [
    'First paragraph with **bold** and `code.mjs`.',
    '',
    'Second paragraph with a = b -> c !== d.',
    '',
    '```js',
    'const streamingTail = 42;',
  ].join('\n')

  const html = renderToStaticMarkup(React.createElement(AssistantRichContent, {
    text,
    isStreaming: true,
    keyPrefix: 'thought-inc',
    mode: 'execution-stream',
    typographyRole: 'exec-reasoning',
  }))

  assert.match(html, /<strong[^>]*>bold<\/strong>/)
  assert.match(html, /<code[^>]*>code\.mjs<\/code>/)
  assert.match(html, /Second paragraph with a = b/)
  assert.match(html, /data-chat-render="code-block"/)
  assert.doesNotMatch(html, /raw-fallback|```js/)
})

test('composer memo barriers remain stable during streaming flushes', () => {
  const chatPanel = fs.readFileSync(path.resolve('src/renderer/components/ChatPanel.jsx'), 'utf8')
  const chatPanelView = fs.readFileSync(path.resolve('src/renderer/components/chat/ChatPanelView.jsx'), 'utf8')
  const attachmentState = fs.readFileSync(path.resolve('src/renderer/components/chat/use-chat-panel-attachment-state.mjs'), 'utf8')
  const turnQueue = fs.readFileSync(path.resolve('src/renderer/components/chat/use-turn-message-composer.mjs'), 'utf8')
  const composer = fs.readFileSync(path.resolve('src/renderer/components/chat/ChatComposer.jsx'), 'utf8')
  const textarea = fs.readFileSync(path.resolve('src/renderer/components/chat/ChatComposerDraftTextarea.jsx'), 'utf8')

  assert.doesNotMatch(chatPanel, /getChatState:\s*\(\)\s*=>/)
  assert.doesNotMatch(chatPanel, /getComposerRevision:\s*\(\)\s*=>/)
  assert.doesNotMatch(chatPanel, /\[activeThreadId, finalizeMessage, pushToolActivity, streamingMessage\]/)
  assert.doesNotMatch(chatPanelView, /onImageRemove=\{\(id\)\s*=>/)
  assert.doesNotMatch(chatPanelView, /<ChatPanelHeaderBar[\s\S]*?timelineLength=/)
  assert.match(chatPanelView, /hasConversation=\{timelineLength > 0\}/)
  assert.match(attachmentState, /EMPTY_ATTACHED_IMAGES\s*=\s*Object\.freeze\(\[\]\)/)
  assert.match(turnQueue, /const turnMessageQueue = useMemo\(/)
  assert.match(composer, /export const MemoChatComposer = React\.memo\(ChatComposer\)/)
  assert.match(textarea, /pureAppend/)
})

test('renderer styles, components, and Monaco CSS transform avoid CSS :has() selectors', () => {
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const fullPath = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        walk(fullPath)
      } else if (entry.name.endsWith('.css')) {
        const css = fs.readFileSync(fullPath, 'utf8')
        assert.doesNotMatch(css, /:has\(/, `unexpected :has() selector in ${fullPath}`)
      } else if (/\.(?:jsx|js|mjs)$/.test(entry.name)) {
        const src = fs.readFileSync(fullPath, 'utf8')
        assert.doesNotMatch(
          src,
          /(?<!data-)\b(?:(?:group|peer|not|in)-)?has-(?:\[[^\]]+\]|[a-z0-9-]+)(?:\/[a-z0-9_-]+)?:/,
          `unexpected Tailwind has-* variant in ${fullPath}`,
        )
      }
    }
  }
  walk(path.resolve('src/renderer'))

  const monacoSample = [
    '/* comment mentioning :has(.ignored) should stay harmless */',
    '.keep-before { color: red; }',
    '.action-widget .monaco-list .monaco-list-row.action {',
    '  &:has(.detail:not([style*="display: none"])) {',
    '    flex-wrap: wrap;',
    '    .title { line-height: 14px; }',
    '  }',
    '}',
    '.action-widget:has(.action-list-header) { min-width: 160px; }',
    '.keep-after { display: block; }',
  ].join('\n')
  const stripped = stripCssHasRuleBlocks(monacoSample)
  assert.doesNotMatch(stripped, /(?:&|\.action-widget):has\(/)
  assert.match(stripped, /\.keep-before \{ color: red; \}/)
  assert.match(stripped, /\.keep-after \{ display: block; \}/)
})

test('timeline selectionchange listener skips window.getSelection() when typing in a text control outside the timeline', () => {
  const source = fs.readFileSync(path.resolve('src/renderer/components/chat/use-timeline-virtualization.jsx'), 'utf8')
  assert.match(source, /tag === 'TEXTAREA' \|\| tag === 'INPUT' \|\| Boolean\(element\.isContentEditable\)/)
  assert.match(source, /checkedExternalControlRef\.current/)
  assert.match(source, /interactionPinnedBlockIdRef\.current/)
})

test('streaming message-only timeline updates reuse turnIndex, meta, and unchanged block identities', () => {
  const indexTurns = createTimelineTurnIndexer()
  const userEntry = {
    id: 'ev-user-1',
    kind: 'message',
    message: { id: 'msg-user-1', role: 'user', content: 'Audit', createdAt: 1000 },
  }
  const toolEntries = Array.from({ length: 60 }, (_, index) => ({
    id: `ev-tool-${index}`,
    kind: 'tool',
    activity: {
      id: `act-${index}`,
      turnId: 'msg-user-1',
      name: 'read_file',
      status: 'completed',
      createdAt: 1001 + index,
    },
  }))
  const streamingV1 = {
    id: 'ev-asst-1',
    kind: 'message',
    message: {
      id: 'msg-asst-1',
      role: 'assistant',
      status: 'streaming',
      content: 'Chunk 1',
      streamMeta: { turnId: 'msg-user-1' },
    },
  }
  const timeline1 = [userEntry, ...toolEntries, streamingV1]
  const turnIndex1 = indexTurns(timeline1)
  const built1 = buildTimelineBlocksWithMeta(timeline1, { turnIndex: turnIndex1 })

  const streamingV2 = {
    ...streamingV1,
    message: {
      ...streamingV1.message,
      content: 'Chunk 1 + Chunk 2',
    },
  }
  const timeline2 = [...timeline1.slice(0, -1), streamingV2]
  const turnIndex2 = indexTurns(timeline2)
  const built2 = buildTimelineBlocksWithMeta(timeline2, { turnIndex: turnIndex2 })

  assert.strictEqual(turnIndex2, turnIndex1)
  assert.strictEqual(built2.meta, built1.meta)
  assert.equal(built2.blocks.length, built1.blocks.length)
  for (let i = 0; i < built1.blocks.length; i += 1) {
    if (built1.blocks[i].entry === streamingV1) {
      assert.strictEqual(built2.blocks[i].entry, streamingV2)
    } else {
      assert.strictEqual(built2.blocks[i], built1.blocks[i])
    }
  }
})

test('streaming final-answer helpers keep empty artifact references stable and compute document context lazily', () => {
  const text = '# Heading\n\nFirst paragraph.\n\nSecond paragraph.'
  assert.strictEqual(orderArtifactsByMention(text, []), orderArtifactsByMention(`${text} more`, []))
  const emptyInlineIds = collectInlineImageAttachmentIds(text, [])
  assert.strictEqual(emptyInlineIds, collectInlineImageAttachmentIds(`${text} more`, []))
  assert.throws(() => emptyInlineIds.add('mutated'), TypeError)
  assert.equal(hasDelegationPayload(text), false)
  assert.equal(stripDelegationPayloads(`${text}\n\n\nNext`), `${text}\n\nNext`)

  const first = projectStreamingFinalDocument({ messageId: 'lazy-doc', text: `${text}\n\nTail`, settled: false })
  const second = projectStreamingFinalDocument({ previous: first, messageId: 'lazy-doc', text: `${text}\n\nTail + more`, settled: false })
  assert.equal(second.requiresDocumentContext, false)
  assert.strictEqual(second.blocks[0], first.blocks[0])
  assert.equal(second.document.text, `${text}\n\nTail + more`)
})

test('flushActiveReasoningBeforeSegmentBump preserves copy-on-write immutability of prior turn maps', () => {
  const originalEventsById = {
    'reasoning:r1': { id: 'reasoning:r1', kind: 'reasoning', status: 'active', text: 'Checking files.', updatedAt: 1_000 },
  }
  const originalReasoningById = {
    r1: { id: 'r1', role: 'reasoning', state: 'streaming', detail: 'Checking files.', updatedAt: 1_000 },
  }
  const turn = {
    turnId: 'turn-cow',
    eventsById: originalEventsById,
    reasoningById: originalReasoningById,
  }
  const changed = flushActiveReasoningBeforeSegmentBump(turn, { emittedAt: 2_000 })
  assert.equal(changed, true)
  assert.notStrictEqual(turn.eventsById, originalEventsById)
  assert.notStrictEqual(turn.reasoningById, originalReasoningById)
  assert.equal(originalEventsById['reasoning:r1'].status, 'active')
  assert.equal(originalReasoningById.r1.state, 'streaming')
  assert.equal(turn.eventsById['reasoning:r1'].status, 'done')
  assert.equal(turn.reasoningById.r1.state, 'done')
})

test('reasoning normalization preserves literal placeholder text and thought titles use normalized labels', () => {
  const literal = 'First span `alpha` and literal token `__ADDOM_REASONING_CODE_BLOCK_0__`.'
  const normalized = normalizeReasoningPreview(literal)
  assert.match(normalized, /`alpha`/)
  assert.match(normalized, /`__ADDOM_REASONING_CODE_BLOCK_0__`/)
  assert.doesNotMatch(normalized, /literal token `alpha`/)

  const thought = setItemRawText(
    { id: 'r-title', kind: 'reasoning', label: '**Inspecting layout**' },
    'Inspecting layout\n\n**Inspecting layout**',
  )
  assert.equal(isHeadingOnlyThought(thought), true)
  assert.deepEqual(thoughtTitles(thought), ['Inspecting layout'])
})

test('AssistantRichContent preserves raw diffs and unclosed streaming display math while rendering plain prose cleanly', () => {
  assert.ok(AssistantRichContent)
  const diffHtml = renderToStaticMarkup(React.createElement(AssistantRichContent, {
    text: 'diff --git a/a.js b/a.js\n--- a/a.js\n+++ b/a.js\n@@ -1 +1 @@\n-old\n+new',
    isStreaming: true,
    keyPrefix: 'diff-inc',
    mode: 'execution-stream',
    typographyRole: 'exec-reasoning',
  }))
  assert.match(diffHtml, /data-chat-render="diff-block"|diff --git/)

  const mathHtml = renderToStaticMarkup(React.createElement(AssistantRichContent, {
    text: 'Checking equation:\n\n\\[\nE = mc^2',
    isStreaming: true,
    keyPrefix: 'math-inc',
    mode: 'execution-stream',
    typographyRole: 'exec-reasoning',
  }))
  assert.match(mathHtml, /katex/)
})
