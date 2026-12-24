import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { buildEvalThread } from './compaction-recall-fixture.mjs'
import { registerProject, appendEvent } from '../src/main/workspace/workspace-store.mjs'
import { createCanonicalRootEventWriter } from '../src/main/chat/canonical-root-event-writer.mjs'
import { closeDb } from '../src/main/memory/db.mjs'
import { summarySourceText } from '../src/main/chat/continuity/context-source-policy.mjs'
import { readContinuitySources } from '../src/main/chat/continuity/recorded-source-store.mjs'
import { estimateTextTokens } from '../src/main/chat/token-utils.mjs'
import { captureOriginalToolResult } from '../src/main/chat/tool-result-original.mjs'

function recordOperationalActivity(threadId, turnId, key) {
  const writer = createCanonicalRootEventWriter({ threadId, turnId })
  for (const kind of ['approval_countdown', 'provider_tool_status']) writer.persistTimelineEvent(kind, {
    role: kind === 'provider_tool_status' ? 'assistant' : 'system', content: 'Recorded operational activity', lifecycle: 'active', progressiveKey: `${kind}:${key}` })
}

// A real recorded thread with many completed native tool batches in ONE user turn.
// Reuse planted facts and scoring; only the structural shape changes.
export function createLongTurnEvalFixture() {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-recall-recorded-'))
  closeDb()
  const previous = process.env.ADDOM_USER_DATA_PATH
  process.env.ADDOM_USER_DATA_PATH = scratch
  const { history: original, facts } = buildEvalThread({ turns: 60, phase: 1 })
  const rules = original.filter(row => row.role === 'user' && facts.some(f => f.category === 'user_rule' && row.content.includes(f.token)))
  // All user rules are in the one opening request, hence early in this fixture.
  for (const fact of facts) if (fact.category === 'user_rule') fact.position = 'early'
  const messages = [original[0], { role: 'user', content: 'Complete this long task.\n' + rules.map(r => r.content).join('\n') }, ...original.filter(row => !['system', 'user'].includes(row.role))]
  const threadId = registerProject(path.join(scratch, 'project')).activeThread.id
  const history = messages.map(row => {
    if (row.role === 'system') return row
    const parts = Array.isArray(row.content) ? row.content : []
    const kind = parts.some(p => p.type === 'tool-call') ? 'tool_pending' : parts.some(p => p.type === 'tool-result') ? 'tool_result'
      : row.role === 'user' ? 'user_message' : 'assistant_message'
    if (kind === 'tool_pending') recordOperationalActivity(threadId, 'long-task', row.content[0].toolCallId)
    const message = structuredClone(row)
    const stored = appendEvent(threadId, { kind, role: row.role, turnId: 'long-task',
      content: typeof row.content === 'string' ? row.content : JSON.stringify(row.content),
      meta: { contextEvidence: { version: 1, message }, modelHistorySnapshot: { version: 1, message } } })
    return { ...row, addomHistory: { turnId: 'long-task', sourceEventId: stored.eventId } }
  })
  let page = readContinuitySources({ threadId }), sources = [...page.sources]
  while (page.hasMore) { page = readContinuitySources({ threadId, afterEventId: page.nextEventId }); sources.push(...page.sources) }
  const before = sources.map(s => JSON.stringify(s)), after = sources.map(summarySourceText)
  return { history, facts, threadId, activeTurnId: 'long-task', inputSize: {
    sourceChars: before.reduce((n, s) => n + s.length, 0), projectedChars: after.reduce((n, s) => n + s.length, 0),
    sourceTokens: before.reduce((n, s) => n + estimateTextTokens(s), 0), projectedTokens: after.reduce((n, s) => n + estimateTextTokens(s), 0) },
  cleanup() { closeDb(); fs.rmSync(scratch, { recursive: true, force: true });
    if (previous == null) delete process.env.ADDOM_USER_DATA_PATH; else process.env.ADDOM_USER_DATA_PATH = previous } }
}

export function createManyUserEvalFixture({ maskedTools = false } = {}) {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-recall-users-'))
  closeDb()
  const previous = process.env.ADDOM_USER_DATA_PATH
  process.env.ADDOM_USER_DATA_PATH = scratch
  const threadId = registerProject(path.join(scratch, 'project')).activeThread.id
  const history = [{ role: 'system', content: 'Runtime instructions.' }], facts = []
  for (let n = 0; n < 120; n++) {
    const position = n === 119 ? 'tail' : n === 1 ? 'early' : n === 60 ? 'mid' : 'late'
    const planted = [1, 60, 110, 119].includes(n)
    for (const [index, role] of ['user', 'assistant'].entries()) {
      const token = `F3${position.slice(0, 2).toUpperCase()}${index}0x${(n * 7919 + index + 1).toString(16)}`
      if (planted) facts.push({ token, phase: 3, position, category: role === 'user' ? 'user_request' : 'observation', class: role === 'user' ? 'verified' : 'prose' })
      const message = { role, content: `${planted ? token : `Row ${n}`}\r\n${role === 'user' ? 'ordinary '.repeat(160) : 'Recorded observation.'}` }
      // Minimal-span compaction can otherwise keep every tiny prose message
      // verbatim and summarize only old requests. Make the existing early
      // prose fact's body large enough that the 8k gate must actually reduce it;
      // the fact list, scoring thresholds and newest tail remain unchanged.
      if (role === 'assistant' && n === 1) message.content += '\r\n' + 'older prose '.repeat(3000)
      const stored = appendEvent(threadId, { kind: `${role}_message`, role, turnId: `user-turn-${n}`, content: message.content })
      if (role === 'user') recordOperationalActivity(threadId, `user-turn-${n}`, n)
      history.push({ ...message, addomHistory: { turnId: `user-turn-${n}`, sourceEventId: stored.eventId } })
      if (maskedTools && role === 'user' && [1, 2, 3, 115, 116, 117].includes(n)) {
        const id = `masked-${n}`, token = `F3EA70x${(n * 3571).toString(16)}`
        const text = n < 4 ? 'irrelevant '.repeat(4000) + token : 'Recent tool result.'
        if (n < 4) facts.push({ token, phase: 3, position: 'early', category: 'masked_body', class: 'prose' })
        for (const toolMessage of [{ role: 'assistant', content: [{ type: 'tool-call', toolCallId: id, toolName: 'read_file', input: { path: `${n}.txt` } }] },
          { role: 'tool', content: [{ type: 'tool-result', toolCallId: id, toolName: 'read_file', output: { type: 'text', value: text } }] }]) {
          const isResult = toolMessage.role === 'tool'
          const event = appendEvent(threadId, { kind: isResult ? 'tool_result' : 'tool_pending', role: toolMessage.role,
            turnId: `user-turn-${n}`, content: isResult ? 'Display-only result' : '',
            meta: { contextEvidence: { version: 1, message: toolMessage }, ...(isResult ? { originalToolResult: captureOriginalToolResult(text, id) } : {}) } })
          history.push({ ...toolMessage, addomHistory: { turnId: `user-turn-${n}`, sourceEventId: event.eventId } })
        }
      }
    }
  }
  return { history, facts, threadId, activeTurnId: 'user-turn-119', cleanup() {
    closeDb(); fs.rmSync(scratch, { recursive: true, force: true })
    if (previous == null) delete process.env.ADDOM_USER_DATA_PATH; else process.env.ADDOM_USER_DATA_PATH = previous
  } }
}
