// Checkpoint format 4: each compaction writes one summary section from only the sources since
// the last section, without any earlier summary in view; the sections merge into one at the third
// section, or sooner past a size ceiling. A failed merge keeps the parts unmerged for the next compaction.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fixtureSummary } from './context-summary-fixture.mjs'
import { renderSummarySections, SUMMARY_PARTS_LEAD } from '../../src/main/chat/continuity/checkpoint-message.mjs'
import { SEGMENT_ONLY_RULE } from '../../src/main/chat/continuity/summary-call.mjs'
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-segments-'))
process.env.ADDOM_USER_DATA_PATH = scratch
const { closeDb } = await import('../../src/main/memory/db.mjs')
const { registerProject, appendEvent } = await import('../../src/main/workspace/workspace-store.mjs')
const { compactHistoryForContextWindow } = await import('../../src/main/chat/context-compaction.mjs')
const { loadContextCheckpoint } = await import('../../src/main/chat/continuity/context-checkpoints.mjs')
const { readContinuitySources } = await import('../../src/main/chat/continuity/recorded-source-store.mjs')
const { contextSourcesToHistory } = await import('../../src/main/chat/continuity/context-source-policy.mjs')
const { createCanonicalRootEventWriter } = await import('../../src/main/chat/canonical-root-event-writer.mjs')
const { sectionsNeedMerge, MERGE_CEILING_TOKENS, restoredCheckpointHistory } = await import('../../src/main/chat/continuity/recorded-context-compaction.mjs')
test.after(() => { closeDb(); fs.rmSync(scratch, { recursive: true, force: true }) })

const isMerge = rows => String(rows.at(-1)?.content || '').startsWith('Above are summaries of consecutive parts')
const sent = rows => JSON.stringify(rows.slice(0, -1))
// On the chat's own route the summary is forked from the chat's request, so the earlier summary is
// in view inside <earlier-conversation>, and the prompt asks for what follows it only: the new
// material is what comes after the checkpoint row.
const isCheckpoint = row => row?.addomContext?.kind === 'checkpoint_summary'
const sentAfterCheckpoint = rows => { const at = rows.findLastIndex(isCheckpoint); return JSON.stringify(rows.slice(at + 1, -1)) }
const promptOf = rows => String(rows.at(-1)?.content || '')

function addTurns(threadId, from, count) {
  for (let n = from; n < from + count; n++) {
    appendEvent(threadId, { kind: 'user_message', role: 'user', turnId: `turn-${n}`, content: `REQUEST_${n}` })
    appendEvent(threadId, { kind: 'assistant_message', role: 'assistant', turnId: `turn-${n}`, content: `ANSWER_${n} ` + 'detail '.repeat(700) })
  }
}

async function compact(threadId, summarizer) {
  return compactHistoryForContextWindow(contextSourcesToHistory(readContinuitySources({ threadId }).sources),
    { threadId, force: true, providerId: 'anthropic', model: 'fixture', apiKey: 'synthetic', modelLimit: 32000,
      summaryModelLimits: { inputTokens: 32000, outputTokens: 2000 }, retryWait: async () => {}, summarizer })
}

test('sections render oldest first in parts, and one section renders as it is', () => {
  assert.equal(renderSummarySections([{ text: ' Only ' }]), 'Only')
  assert.equal(renderSummarySections([{ text: 'Older' }, { text: 'Newer' }]),
    `${SUMMARY_PARTS_LEAD}\n\n<part n="1">\nOlder\n</part>\n\n<part n="2">\nNewer\n</part>`)
  // An older part's next steps were true when written; the lead says only the last part's are current.
  assert.match(SUMMARY_PARTS_LEAD, /Only the last part's progress and next steps are current/)
})

test('sections merge at the third section, or at two when together they pass the ceiling', () => {
  const words = count => ({ text: 'word '.repeat(count) })
  assert.equal(sectionsNeedMerge([words(400)]), false)
  assert.equal(sectionsNeedMerge([words(400), words(400)]), false)
  assert.equal(sectionsNeedMerge([words(100), words(900)]), false)
  assert.equal(sectionsNeedMerge([words(400), words(400), words(400)]), true)
  assert.equal(sectionsNeedMerge([words(2), words(2), words(2)]), true)
  assert.equal(sectionsNeedMerge([words(MERGE_CEILING_TOKENS), words(MERGE_CEILING_TOKENS)]), true)
  assert.equal(sectionsNeedMerge([words(100), words(MERGE_CEILING_TOKENS)]), true)
})

test('a pending source in the summarized part stops the job before any summary call', async () => {
  const threadId = registerProject(path.join(scratch, 'pending-older')).activeThread.id
  addTurns(threadId, 0, 1)
  // An open stream before the kept tail: the planned cut reaches it, a cut at zero does not.
  createCanonicalRootEventWriter({ threadId, turnId: 'running' })
    .persistTimelineEvent('execution_reasoning_chunk', { content: 'streaming', lifecycle: 'active', progressiveKey: 'ongoing' })
  addTurns(threadId, 1, 3)
  let calls = 0
  const result = await compact(threadId, async () => { calls++; return { text: fixtureSummary(), stopReason: 'stop' } })
  assert.equal(result.status, 'blocked')
  assert.equal(result.reason, 'context_source_pending')
  assert.equal(calls, 0)
  assert.equal(loadContextCheckpoint({ threadId }), null)
})

test('each compaction summarizes only its segment, the third merges, and a failed merge keeps the parts', async () => {
  const { activeThread } = registerProject(path.join(scratch, 'segments'))
  const threadId = activeThread.id
  const requests = []
  const summarizer = async (_p, _k, rows) => {
    requests.push(rows)
    const label = isMerge(rows) ? 'MERGED' : `SECTION_${requests.length}`
    return { text: fixtureSummary(label), stopReason: 'stop', usage: { inputTokens: 100, outputTokens: 100 } }
  }

  addTurns(threadId, 0, 4)
  const first = await compact(threadId, summarizer)
  assert.equal(first.checkpointCommitted, true, first.reason)
  const one = loadContextCheckpoint({ threadId })
  assert.deepEqual(one.sections.map(section => section.method), ['segment'])
  assert.equal(one.summaryText, one.sections[0].text)
  assert.ok(sent(requests[0]).includes('ANSWER_0'))

  addTurns(threadId, 4, 4)
  // The request this round's chat would send from the first checkpoint.
  const chatRequest = restoredCheckpointHistory(contextSourcesToHistory(readContinuitySources({ threadId }).sources),
    { threadId, providerId: 'anthropic', model: 'fixture', contextBudget: { modelWindowTokens: 32000 } })
  assert.ok(chatRequest?.length, 'the checkpoint restores')
  const second = await compact(threadId, summarizer)
  assert.equal(second.checkpointCommitted, true, second.reason)
  assert.equal(first.summaryLedger.forked, true, 'the first summary is forked from the chat request')
  assert.equal(second.summaryLedger.forked, true, 'so is the second')
  assert.deepEqual(requests[1].slice(0, chatRequest.length), chatRequest, 'the chat request is a prefix of the summary request')
  const two = loadContextCheckpoint({ threadId })
  assert.equal(two.sections.length, 2)
  assert.equal(two.sections[1].fromEventId > one.sectionsThroughEventId, true)
  // The second segment summarizes neither the first section nor the sources it covered: they are
  // only in the cached <earlier-conversation>, which the prompt says not to restate.
  assert.ok(!sentAfterCheckpoint(requests[1]).includes('SECTION_1'))
  assert.ok(!sentAfterCheckpoint(requests[1]).includes('ANSWER_0'))
  assert.ok(sentAfterCheckpoint(requests[1]).includes('ANSWER_7'))
  assert.ok(promptOf(requests[1]).includes(SEGMENT_ONLY_RULE))
  assert.equal(two.summaryText, renderSummarySections(two.sections))

  addTurns(threadId, 8, 4)
  const third = await compact(threadId, summarizer)
  assert.equal(third.checkpointCommitted, true, third.reason)
  assert.equal(requests.length, 4, 'a segment call, then one merge call')
  assert.ok(isMerge(requests[3]))
  const mergeInput = sent(requests[3])
  for (const label of ['SECTION_1', 'SECTION_2', 'SECTION_3']) assert.ok(mergeInput.includes(label), label)
  assert.ok(!mergeInput.includes('ANSWER_'), 'the merge reads summaries only')
  const three = loadContextCheckpoint({ threadId })
  assert.deepEqual(three.sections.map(section => section.method), ['merge'])
  assert.equal(three.sections[0].fromEventId, one.sections[0].fromEventId)
  assert.ok(three.summaryText.includes('MERGED'))
  assert.equal(third.summaryLedger.calls, 2)

  // The merged section and the next one make two; the third brings the next merge. That merge
  // fails, so the new part is kept unmerged, and the next compaction merges all of them.
  addTurns(threadId, 12, 4)
  assert.equal((await compact(threadId, summarizer)).checkpointCommitted, true)
  const head = loadContextCheckpoint({ threadId })
  assert.deepEqual(head.sections.map(section => section.method), ['merge', 'segment'])
  addTurns(threadId, 16, 4)
  const failing = async (provider, key, rows) => {
    if (isMerge(rows)) throw Object.assign(new Error('fixture merge refused'), { statusCode: 401 })
    return summarizer(provider, key, rows)
  }
  const warn = console.warn
  console.warn = () => {}
  const unmerged = await compact(threadId, failing).finally(() => { console.warn = warn })
  assert.equal(unmerged.checkpointCommitted, true, unmerged.reason)
  const kept = loadContextCheckpoint({ threadId })
  assert.deepEqual(kept.sections.map(section => section.method), ['merge', 'segment', 'segment'])
  assert.equal(kept.summaryText, renderSummarySections(kept.sections))
  addTurns(threadId, 20, 4)
  assert.equal((await compact(threadId, summarizer)).checkpointCommitted, true)
  assert.deepEqual(loadContextCheckpoint({ threadId }).sections.map(section => section.method), ['merge'])
})

// Inside one long turn with no new user message, each compaction after the first must still find
// something to reduce, or the turn grows past the input window.
test('inside one turn with no new user message, a later compaction still reduces the new steps', async () => {
  const threadId = registerProject(path.join(scratch, 'one-turn')).activeThread.id
  const steps = (from, count) => { for (let n = from; n < from + count; n++) appendEvent(threadId,
    { kind: 'assistant_message', role: 'assistant', turnId: 'long-turn', content: `STEP_${n} ` + 'detail '.repeat(700) }) }
  appendEvent(threadId, { kind: 'user_message', role: 'user', turnId: 'long-turn', content: 'ONE_REQUEST' })
  steps(0, 4)
  const requests = []
  let lastRows = []
  // A step lands while the first summary runs, as a job notice can.
  const summarizer = async (_p, _k, rows) => { requests.push(sent(rows)); lastRows = rows; if (requests.length === 1) steps(4, 1)
    return { text: fixtureSummary(`SECTION_${requests.length}`), stopReason: 'stop',
    usage: { inputTokens: 100, outputTokens: 100 } } }
  assert.equal((await compact(threadId, summarizer)).status, 'applied')
  const first = loadContextCheckpoint({ threadId })
  // The commit sent it as its own row after the checkpoint, and a restore sends it there again, the
  // same bytes, instead of folding it into the checkpoint text: the next request extends the last.
  const committed = first.keptThroughEventId
  const restored = restoredCheckpointHistory(contextSourcesToHistory(readContinuitySources({ threadId }).sources),
    { threadId, providerId: 'anthropic', model: 'fixture', contextBudget: { modelWindowTokens: 32000, inputCeilingTokens: 32000 } })
  const at = restored.findIndex(isCheckpoint)
  assert.doesNotMatch(String(restored[at].content), /STEP_4/)
  assert.match(JSON.stringify(restored.slice(at + 1)), /STEP_4/)
  assert.ok(committed <= first.snapshotEventId)
  steps(5, 3)
  const second = await compact(threadId, summarizer)
  assert.equal(second.status, 'applied')
  const head = loadContextCheckpoint({ threadId })
  assert.ok(head.throughEventId > first.throughEventId, 'the cut moves past the first compaction')
  assert.equal(head.sections.length, 2)
  // STEP_4 arrived while the first summary ran: no section covers it, and it follows the checkpoint
  // row, so the summary forked from the chat's request reads it as new material.
  assert.match(sentAfterCheckpoint(lastRows), /STEP_4/)
  assert.doesNotMatch(sentAfterCheckpoint(lastRows), /STEP_3 /)
  assert.equal(second.summaryLedger.forked, true)
})

test('inside one long turn the newest steps stay in view as they happened, beside the summary', async () => {
  const threadId = registerProject(path.join(scratch, 'long-turn-tail')).activeThread.id
  appendEvent(threadId, { kind: 'user_message', role: 'user', turnId: 'long-turn', content: 'ONE_REQUEST' })
  const ids = []
  for (let n = 0; n < 20; n++) ids.push(appendEvent(threadId, { kind: 'assistant_message', role: 'assistant', turnId: 'long-turn',
    content: `STEP_${n} ` + 'detail '.repeat(700) }).eventId)
  const summarizer = async () => ({ text: fixtureSummary('SECTION'), stopReason: 'stop', usage: { inputTokens: 100, outputTokens: 100 } })
  const result = await compact(threadId, summarizer)
  assert.equal(result.status, 'applied')
  const head = loadContextCheckpoint({ threadId })
  assert.ok(head.throughEventId > ids[2] && head.throughEventId < ids.at(-1), 'older steps are summarized, the newest are kept')
  const dispatched = JSON.stringify(result.history)
  assert.match(dispatched, /STEP_19 /)
  assert.doesNotMatch(dispatched, /STEP_0 /)
})

test('a summary on another route than the chat sends the segment request, not a fork', async () => {
  const threadId = registerProject(path.join(scratch, 'other-route')).activeThread.id
  addTurns(threadId, 0, 4)
  const requests = []
  const summarizer = async (provider, _k, rows) => { requests.push({ provider, rows })
    return { text: fixtureSummary('OTHER_ROUTE'), stopReason: 'stop', usage: { inputTokens: 100, outputTokens: 100 } } }
  const result = await compactHistoryForContextWindow(contextSourcesToHistory(readContinuitySources({ threadId }).sources),
    { threadId, force: true, providerId: 'anthropic', model: 'fixture', apiKey: 'synthetic', modelLimit: 32000,
      compactionRoute: { providerId: 'deepseek', model: 'deepseek-flash', apiKey: 'synthetic' },
      summaryModelLimits: { inputTokens: 32000, outputTokens: 2000 }, retryWait: async () => {}, summarizer })
  assert.equal(result.checkpointCommitted, true, result.reason)
  assert.equal(requests[0].provider, 'deepseek')
  assert.equal(result.summaryLedger.forked, false)
})

test('the merge ceiling is a share of the compaction trigger, between 3.5k and 12k', async () => {
  const { mergeCeilingTokens } = await import('../../src/main/chat/continuity/recorded-context-compaction.mjs')
  assert.equal(mergeCeilingTokens(100_000), 4_000)
  assert.equal(mergeCeilingTokens(200_000), 8_000)
  assert.equal(mergeCeilingTokens(400_000), MERGE_CEILING_TOKENS)
  assert.equal(mergeCeilingTokens(50_000), 3_500)
  assert.equal(mergeCeilingTokens(0), MERGE_CEILING_TOKENS)
  // Two 2,500-token parts merge at a 100k trigger and stay apart at 200k.
  const parts = [{ text: 'word '.repeat(2_500) }, { text: 'word '.repeat(2_500) }]
  assert.equal(sectionsNeedMerge(parts, { triggerTokens: 100_000 }), true)
  assert.equal(sectionsNeedMerge(parts, { triggerTokens: 200_000 }), false)
  assert.equal(sectionsNeedMerge(parts), false)
})
