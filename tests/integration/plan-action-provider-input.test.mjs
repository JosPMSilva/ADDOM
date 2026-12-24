import assert from 'node:assert/strict'
import test from 'node:test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const userDataPath = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-plan-action-input-'))
process.env.ADDOM_USER_DATA_PATH = userDataPath
const { closeDb } = await import('../../src/main/memory/db.mjs')
const { savePlanDirection, answerPlanDirectionQuestion } = await import('../../src/main/chat/plan-runtime-state.mjs')
const { buildChatStreamRoundContext } = await import('../../src/main/ipc-handlers/chat-stream-handler-round-context.mjs')

test.after(() => {
  closeDb()
  fs.rmSync(userDataPath, { recursive: true, force: true })
})

for (const providerId of ['deepseek', 'anthropic', 'openai']) {
  test(`${providerId} receives typed Plan continuation in the Turn State`, async () => {
    const threadId = `plan-${providerId}`
    const direction = savePlanDirection(process.cwd(), {
      summary: 'Build a report.', questions: [{ id: 'format', question: 'Which format?' }],
    }, { threadId, userDataPath, expectedRevision: 0 })
    const answered = answerPlanDirectionQuestion(process.cwd(), {
      question_id: 'format', answer: { kind: 'custom', text: 'Markdown' },
      expected_revision: direction.plan.revision,
      expected_direction_revision: direction.plan.direction.revision,
    }, { threadId, userDataPath })
    const persisted = []
    const round = await buildChatStreamRoundContext({
      providerId, model: providerId === 'deepseek' ? 'deepseek-v4-pro' : providerId === 'anthropic' ? 'claude-haiku-5-5' : 'gpt-5.4',
      mode: 'plan', permissionMode: 'ask', settings: {}, activeThreadId: threadId,
      effectiveProjectFolder: process.cwd(), activeTurnId: 'continuation',
      sourceHistoryMessages: [{ role: 'user', content: 'Build a report.' }, {
        role: 'assistant', content: [{ type: 'tool-call', toolCallId: 'direction', toolName: 'plan_direction', input: {} }],
      }, { role: 'tool', content: [{ type: 'tool-result', toolCallId: 'direction', toolName: 'plan_direction', output: { type: 'text', value: 'Direction created.' } }] }],
      turnOptions: { planAction: {
        ...answered.action, kind: 'synthesize_direction', planId: answered.plan.planId,
        expectedRevision: answered.plan.revision, expectedDirectionRevision: answered.plan.direction.revision,
        expectedAnswerRevision: answered.plan.direction.answerRevision,
      } },
      resolvedToolSurface: { toolSurfaceKind: 'local_tools', delegationBackend: 'none' },
      loop: { abortController: new AbortController() },
      persistTimelineEvent: (kind, payload) => persisted.push({ kind, payload }),
    })
    assert.equal(round.ok, true)
    // The action rides in the Turn State, rendered per request and never kept in history.
    const input = round.options.renderTurnState()
    assert.match(JSON.stringify(input), /\[ADDOM Turn State\]/)
    assert.match(JSON.stringify(input), /format: Markdown/)
    assert.match(JSON.stringify(input), /plan_direction_finalize/)
    assert.equal(JSON.stringify(round.history).includes('[ADDOM Turn State END]'), false)
    assert.equal(JSON.stringify(round.history).includes('plan_direction_finalize once'), false)
    assert.equal(persisted.some((event) => event.kind === 'user_message'), false, 'internal action stays transcript quiet')
  })
}
