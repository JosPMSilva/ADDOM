// What the turn records when background notices reach the model: the app hears they were delivered,
// each agent message gets its receipt row, and helper results are recorded as read.
import { acknowledgeBackgroundJobNoticesInHistory } from './background-job-notices.mjs'
import { acknowledgeBackgroundHelperNoticesInHistory, HELPER_RESULTS_READ_KIND } from './background-helpers.mjs'
import { commitProjectedTimelineEvent } from './canonical-root-event-writer.mjs'

export function reportAgentMessagesReceived(notices = [], { threadId = '', turnId = '', round = 0, send = () => {}, persistTimelineEvent = () => {} } = {}) {
  const noticeIds = notices.filter(notice => notice?.helperRun && notice.id).map(notice => notice.id)
  if (noticeIds.length) persistTimelineEvent(HELPER_RESULTS_READ_KIND, { role: 'system', content: '', meta: { threadId, turnId, round, noticeIds }, turn: turnId })
  for (const notice of notices) {
    if (notice?.kind !== 'agent_message') continue
    const agentName = String(notice.label || 'Agent').trim() || 'Agent'
    const toolCallId = `agent_msg_recv:${String(notice.id || `${round}:${Date.now()}`)}`
    const payload = {
      threadId,
      turnId,
      round,
      toolCallId,
      toolName: 'agent_message_received',
      type: 'completed',
      status: 'completed',
      agentName,
      emittedAt: Date.now(),
      durable: true,
    }
    commitProjectedTimelineEvent({
      persistTimelineEvent,
      send,
      kind: 'provider_tool_status',
      options: {
        role: 'assistant',
        content: `Received a message from ${agentName}`,
        meta: payload,
        lifecycle: 'completed',
        progressiveKey: `provider_tool_status:${round}:${toolCallId}`,
      },
      channel: 'chat:provider-tool-status',
      payload,
    })
  }
}

/**
 * Just before a model call: queued notices whose recorded rows the history holds. Only a compaction
 * in this round puts them there (the round's drain takes what it adds), and the model is about to
 * read them; when that call ends the turn, no later drain would take them and the app would wake a
 * turn for them. Done before the call, so the app hears it while the turn is still open. Returns
 * how many left the queue.
 */
export function acknowledgeReplayedBackgroundNotices(history = [], { threadId = '', ...receipt } = {}) {
  const jobs = acknowledgeBackgroundJobNoticesInHistory(history, { threadId })
  const helpers = acknowledgeBackgroundHelperNoticesInHistory(history, { threadId })
  reportAgentMessagesReceived(helpers, { threadId, ...receipt })
  return jobs.length + helpers.length
}
