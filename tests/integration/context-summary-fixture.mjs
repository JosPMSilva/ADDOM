import { isSummaryRequestRow } from '../../src/common/chat/turn-user-message.mjs'
import { SUMMARY_FORMAT_REMINDER } from '../../src/main/chat/continuity/summary-call.mjs'
import { renderSummarySections } from '../../src/main/chat/continuity/checkpoint-message.mjs'
import { __setCreateStreamWithToolsForTests, __resetCreateStreamWithToolsForTests } from '../../src/main/api-clients/ai-provider.mjs'
export const summaryFixtureOptions = {
  providerId: 'anthropic', model: 'fixture', apiKey: 'synthetic-fixture',
  summaryModelLimits: { inputTokens: 32000, outputTokens: 4000 }, retryWait: async () => {},
}
// A reply in the summary template, with `text` as the active work.
export function fixtureSummary(text = 'Prior attributed work remains available.') {
  return ['## Goal\n(none)', '## User constraints\n- (none)', '## Decisions made\n- (none)',
    `## Progress\n### Done\n- (none)\n\n### In progress\n${text}\n\n### Blocked\n- (none)`,
    '## Next steps\n1. (none)', '## Key files\n(none)', '## Facts to keep\n- (none)'].join('\n\n')
}
// The commit fields for `text` as the plan's new segment section, after its earlier sections.
export function segmentCommit(plan, text) {
  const sections = [...(plan.priorSections || []), { fromEventId: plan.segmentSources?.[0]?.eventId ?? plan.snapshotEventId,
    throughEventId: plan.snapshotEventId, text: text.trim(), method: 'segment' }]
  return { sections, summaryText: renderSummarySections(sections) }
}
export function installSummaryFixture() {
  __setCreateStreamWithToolsForTests(async (_p, _k, messages) => fixtureResponse(messages))
}
export { __resetCreateStreamWithToolsForTests as resetSummaryFixture }
// The stage a summary request asks for: 'envelope' for the summary prompt,
// 'nudge' for the one reminder, null for any other request.
export function summaryRequestStage(messages) {
  if (!isSummaryRequestRow(messages.at(-1))) return null
  return String(messages.at(-1).content) === SUMMARY_FORMAT_REMINDER ? 'nudge' : 'envelope'
}
// A marker oracle: the summary keeps every marker the conversation before the
// summary prompt carries. Null for a request that is not a summary request.
export function envelopeMarkerResponse(messages, pattern) {
  const stage = summaryRequestStage(messages)
  if (!stage) return null
  const markers = [...new Set(JSON.stringify(messages.slice(0, stage === 'envelope' ? -1 : -2)).match(pattern) || [])]
  return { text: fixtureSummary(markers.join(String.fromCharCode(10)) || '(none)'), stopReason: 'stop' }
}
export function fixtureResponse(_messages, text = fixtureSummary()) {
  return { text, stopReason: 'stop', usage: { inputTokens: 100, outputTokens: 100 } }
}
