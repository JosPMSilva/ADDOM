import { getDb } from '../memory/db.mjs'
import { resolveRootHelperShortId } from '../agents/root-helpers.mjs'
import { retainToolResultScope } from '../tools/tool-result-active-scopes.mjs'
import { createUsage } from '../moa/usage-math.mjs'
import { formatDelegationToolOutput, summarizeResults } from '../moa/delegation-summary.mjs'
import { formatDelegationAdmissionFact } from '../moa/delegation-admission-facts.mjs'
import { emitDelegationToolResult } from '../moa/delegation-tool-result.mjs'
import { getManagedAgentRuntimeIfActive, onManagedAgentRuntimeCreated } from '../agents/managed-agent-runtime-singleton.mjs'
import { createCanonicalRootEventWriter } from './canonical-root-event-writer.mjs'
import { finalizeDelegationResult } from './delegation-finalizer.mjs'
import { drainBackgroundJobNoticesIntoHistory } from './background-job-notices.mjs'
import { followsToolResults } from './chat-turn-user-messages.mjs'
import { backgroundJobIdsInHistory } from '../../common/chat/background-job-message.mjs'
import {
  addUndeliveredHelperNotice,
  hasUndeliveredHelperNotice,
  isBackgroundHelperRunning,
  markRunningAgentSettled,
  registerSpawnedAgents,
  runningBackgroundHelperCount,
  takeBackgroundHelperNotices,
  trackBackgroundHelperRun,
  untrackBackgroundHelperRun,
} from './background-helper-runs.mjs'
import { AGENT_MESSAGE_NOTICE_LABEL, BACKGROUND_HELPER_NOTICE_LABEL } from '../../common/chat/turn-user-message.mjs'

// Unified always-async delegated agents: they run in parallel while the main agent keeps working,
// or after its turn ends. Each agent's completion (including staged revision IDs) and any live
// child-to-root message becomes a durable notice on the thread, reaching the model at its next step.

const STARTED_KIND = 'background_helpers_started'
export const HELPER_RESULTS_READ_KIND = 'background_helper_results_read'
const COMPLETED_KIND = 'background_helpers_completed'
const FINISHED_KIND = 'background_job_ended'
const FINISHED_CHANNEL = 'chat:background-job-ended'
const RUNNING_CHANNEL = 'chat:background-helpers-running'
const RECENT_STARTS = 200

const subscribedRuntimes = new WeakSet()

let broadcast = () => {}

function writerFor(threadId, turnId, createWriter = createCanonicalRootEventWriter) {
  return createWriter({ threadId, turnId, send: (channel, payload) => broadcast(channel, payload) })
}

function safeCommit(writer, kind, options, delivery) {
  try {
    return writer.commitAndProject(kind, options, delivery)
  } catch {
    if (delivery?.channel) broadcast(delivery.channel, delivery.payload)
    return null
  }
}

function publishRunning(threadId) {
  broadcast(RUNNING_CHANNEL, { threadId, count: runningBackgroundHelperCount(threadId) })
}

function noticeContent({ startedAt, body }) {
  return `${BACKGROUND_HELPER_NOTICE_LABEL}\nStarted at ${new Date(startedAt).toISOString()}. Files may have changed since, so check findings against the current code before acting.\n${body}`
}

function neutralizeNoticeTags(value = '') {
  return String(value ?? '').replace(/</g, '‹')
}

function formatSingleAgentNotice(agent = {}) {
  const status = String(agent?.status || '').trim() === 'completed' ? 'completed' : 'completed_with_errors'
  return formatDelegationToolOutput({
    status,
    summary: summarizeResults([agent]),
    agents: [agent],
    errors: [],
  })
}

// An interrupted notice starts no turn by itself: it reaches the model with the next turn the user starts.
function publishFinished({ runId, threadId, projectId = '', startedAt, body, createWriter, interrupted = false, extraNotice = {} }) {
  const notice = {
    id: runId,
    helperRun: true,
    stoppedAt: Date.now(),
    ...extraNotice,
    ...(interrupted ? { interrupted: true } : {}),
  }
  const content = noticeContent({ startedAt, body })
  safeCommit(writerFor(threadId, `helpers-end:${runId}`, createWriter), FINISHED_KIND, {
    role: 'system', content, canonicalEventId: `background-helpers-ended:${runId}`,
    meta: { threadId, notice, content, emittedAt: notice.stoppedAt },
  }, { channel: FINISHED_CHANNEL, payload: { threadId, notice, content } })
  addUndeliveredHelperNotice(threadId, { ...notice, content }, projectId)
}

function safeShortId(threadId = '', conversationId = '') {
  const id = String(conversationId || '').trim()
  if (!id || !String(threadId || '').trim()) return ''
  try {
    return resolveRootHelperShortId(getDb(), threadId, id)
  } catch {
    return ''
  }
}

/** Publishes a live message sent by a running agent to the root chat and wakes wait_agents. */
function publishAgentMessageNotice({
  runId = '',
  threadId = '',
  projectId = '',
  fromNodeId = '',
  fromConversationId = '',
  fromShortId = '',
  fromLabel = 'Agent',
  messageId = '',
  text = '',
  createdAt = Date.now(),
  createWriter = createCanonicalRootEventWriter,
} = {}) {
  const targetThreadId = String(threadId || '').trim()
  const body = String(text || '').trim()
  if (!targetThreadId || !body) return null
  const agentId = String(fromConversationId || fromNodeId || '').trim()
  const shortId = String(fromShortId || '').trim() || safeShortId(targetThreadId, fromConversationId)
  const displayId = shortId || agentId
  const noticeId = `agent-msg:${runId}:${messageId || createdAt}`
  const notice = {
    id: noticeId,
    kind: 'agent_message',
    helperRun: true,
    agentId,
    ...(shortId ? { shortId } : {}),
    nodeId: String(fromNodeId || '').trim(),
    managedRunId: String(runId || '').trim(),
    label: String(fromLabel || 'Agent').trim() || 'Agent',
    stoppedAt: Number(createdAt || Date.now()),
  }
  const content = [
    AGENT_MESSAGE_NOTICE_LABEL,
    `From: ${notice.label}${displayId ? ` (agent_id: ${displayId})` : ''}`,
    `Message:\n${body}`,
    displayId
      ? `Reply with send_message(agent_id: "${displayId}", message: "...") if this agent needs guidance or a course correction.`
      : '',
  ].filter(Boolean).join('\n')
  safeCommit(writerFor(targetThreadId, `agent-msg:${noticeId}`, createWriter), FINISHED_KIND, {
    role: 'system',
    content,
    canonicalEventId: `agent-message:${noticeId}`,
    meta: { threadId: targetThreadId, notice, content, emittedAt: notice.stoppedAt },
  }, { channel: FINISHED_CHANNEL, payload: { threadId: targetThreadId, notice, content } })
  addUndeliveredHelperNotice(targetThreadId, { ...notice, content }, String(projectId || ''))
  return notice
}

/** Ensures a managedRuntime's child-to-root messages flow into thread notices and wake waiters. */
export function subscribeManagedRuntimeRootMessages(managedRuntime = null, { createWriter = createCanonicalRootEventWriter } = {}) {
  const runtime = managedRuntime || getManagedAgentRuntimeIfActive()
  if (!runtime || typeof runtime.onRootMessage !== 'function' || subscribedRuntimes.has(runtime)) return false
  subscribedRuntimes.add(runtime)
  runtime.onRootMessage((event) => {
    publishAgentMessageNotice({ ...event, createWriter })
  })
  return true
}

// Charged to the turn that started the agents, so the timeline shows no extra turn for it.
function recordUsage({ runId, threadId, turnId, envelope, createWriter }) {
  const usage = envelope?.usage
  if (!Number(usage?.totalTokens)) return
  const payload = { threadId, turnId, providerId: 'delegation', modelId: runId, round: 1, spendOnly: true, usage,
    providerUsageAvailable: true, costUsd: usage.costUsd ?? null, costAvailable: usage.costAvailable === true,
    costBasis: String(usage.costBasis || 'unavailable'), authMethod: String(usage.authMethod || ''),
    providerCachedReadTokens: Number(usage.cachedInputTokens || 0) }
  safeCommit(writerFor(threadId, payload.turnId, createWriter), 'chat_usage', { role: 'system', content: 'Delegated usage recorded.', meta: payload },
    { channel: 'chat:usage', payload })
}

/** Starts agents asynchronously and returns immediately. `execute(signal, hooks)` runs them; per-agent notices fire as each settles. */
export function launchBackgroundHelpers({
  runId,
  threadId,
  projectId = '',
  turnId,
  orchestratorIntent = '',
  plannerPacket = null,
  expectedCount = 1,
  managedRuntime = null,
  skipNoticeIfNoneSpawned = false,
  execute,
  now = Date.now,
  createWriter = createCanonicalRootEventWriter,
} = {}) {
  subscribeManagedRuntimeRootMessages(managedRuntime, { createWriter })
  const startedAt = now()
  const controller = new AbortController()
  const releaseScope = retainToolResultScope({ threadId, turnId })
  safeCommit(writerFor(threadId, `helpers-start:${runId}`, createWriter), STARTED_KIND, {
    role: 'system', content: 'Agents started.', canonicalEventId: `background-helpers-started:${runId}`,
    meta: { threadId, runId, startedAt },
  })
  const entry = { runId, threadId, projectId, controller, done: null, expectedCount: Math.max(1, Number(expectedCount || 1)), agents: new Map() }
  trackBackgroundHelperRun(runId, entry)
  publishRunning(threadId)

  let resolveSpawned = null
  const spawnedReady = new Promise((resolve) => { resolveSpawned = resolve })
  const spawnedAgents = []
  const spawnedRunIds = []
  const notifiedNodeIds = new Set()
  const notifiedAgentIds = new Set()

  const hooks = {
    onAgentsSpawned: ({ runId: managedRunId = '', agents = [] } = {}) => {
      subscribeManagedRuntimeRootMessages(managedRuntime, { createWriter })
      if (managedRunId && !spawnedRunIds.includes(managedRunId)) spawnedRunIds.push(managedRunId)
      if (Array.isArray(agents) && agents.length > 0) {
        const enriched = agents.map((agent) => {
          const shortId = String(agent?.shortId || '').trim()
            || safeShortId(threadId, agent?.helperId || agent?.agentId || agent?.conversationId)
          return shortId ? { ...agent, shortId } : agent
        })
        spawnedAgents.push(...enriched)
        registerSpawnedAgents(runId, enriched)
        publishRunning(threadId)
      }
    },
    onAllInitialAgentsSpawned: ({ runIds = [], agents = [] } = {}) => {
      for (const id of Array.isArray(runIds) ? runIds : []) {
        if (id && !spawnedRunIds.includes(id)) spawnedRunIds.push(id)
      }
      resolveSpawned?.({
        runIds: [...spawnedRunIds],
        agents: agents.length > 0 ? agents : [...spawnedAgents],
      })
    },
    onAgentSettled: ({ runId: managedRunId = '', nodeId = '', agentId = '', agent = null } = {}) => {
      const normalizedNodeId = String(nodeId || agent?.nodeId || '').trim()
      const normalizedAgentId = String(agentId || agent?.helperId || normalizedNodeId).trim()
      if ((normalizedNodeId && notifiedNodeIds.has(normalizedNodeId)) || (!normalizedNodeId && normalizedAgentId && notifiedAgentIds.has(normalizedAgentId))) {
        return
      }
      if (normalizedNodeId) notifiedNodeIds.add(normalizedNodeId)
      if (normalizedAgentId) notifiedAgentIds.add(normalizedAgentId)
      const reason = controller.signal.reason
      const suppressNotice = reason === 'workspace_disposed' || reason === 'application_quit'
      const status = String(agent?.status || 'completed')
      // Emit agent_settled directly only when publishFinished will not run; otherwise
      // addUndeliveredHelperNotice emits it once after the durable notice is enqueued.
      markRunningAgentSettled(runId, {
        agentId: normalizedAgentId,
        nodeId: normalizedNodeId,
        status,
        emitEvent: suppressNotice,
      })
      publishRunning(threadId)
      if (suppressNotice) return
      const noticeId = `${runId}:agent:${normalizedNodeId || normalizedAgentId || now()}`
      const shortId = String(agent?.shortId || '').trim() || safeShortId(threadId, agent?.helperId || normalizedAgentId)
      const body = formatSingleAgentNotice(shortId ? { ...(agent || {}), shortId } : (agent || {}))
      try {
        publishFinished({
          runId: noticeId,
          threadId,
          projectId,
          startedAt,
          body,
          createWriter,
          interrupted: reason === 'stopped_by_user',
          extraNotice: {
            kind: 'agent_completed',
            parentRunId: runId,
            agentId: normalizedAgentId,
            ...(shortId ? { shortId } : {}),
            nodeId: normalizedNodeId,
            managedRunId: String(managedRunId || agent?.managedRunId || ''),
            label: String(agent?.role || 'Agent'),
            status: String(agent?.status || 'unknown'),
          },
        })
      } catch {
        markRunningAgentSettled(runId, { agentId: normalizedAgentId, nodeId: normalizedNodeId, status, emitEvent: true })
      }
    },
  }

  entry.done = Promise.resolve()
    .then(() => execute(controller.signal, hooks))
    .then((envelope) => {
      resolveSpawned?.({ runIds: [...spawnedRunIds], agents: [...spawnedAgents] })
      if (controller.signal.reason === 'workspace_disposed') return { skip: true }
      const preSpawnAllFailed = envelope?.status === 'preflight_failed'
        || (spawnedAgents.length === 0 && (envelope?.status === 'failed'
          || (Array.isArray(envelope?.agents) && envelope.agents.length > 0 && envelope.agents.every((a) => a?.status === 'failed' && !a?.managedRunId))))
      if (skipNoticeIfNoneSpawned && spawnedAgents.length === 0 && preSpawnAllFailed) {
        return { allAlreadyNotified: true }
      }
      finalizeDelegationResult({ delegationEnvelope: envelope, plannerPacket, orchestratorIntent })
      recordUsage({ runId, threadId, turnId, envelope, createWriter })
      const agents = Array.isArray(envelope?.agents) ? envelope.agents : []
      const unnotified = agents.filter((agent) => {
        const nid = String(agent?.nodeId || '').trim()
        const aid = String(agent?.helperId || '').trim()
        return !(nid && notifiedNodeIds.has(nid)) && !(aid && notifiedAgentIds.has(aid))
      })
      if (notifiedNodeIds.size === 0 && notifiedAgentIds.size === 0) {
        return { body: String(envelope?.text || 'The agents returned no output.'), allAlreadyNotified: false }
      }
      if (unnotified.length > 0) {
        return {
          body: formatDelegationToolOutput({
            ...envelope,
            agents: unnotified,
            summary: summarizeResults(unnotified),
          }),
          allAlreadyNotified: false,
        }
      }
      // Every agent already has its own notice. The child synthesis holds only those agents' conclusions
      // and totals (agent-orchestrator-synthesis.mjs), so a run-level notice would repeat them
      // under an empty count ("0 completed, 0 failed, 0 agent(s)").
      return { allAlreadyNotified: true }
    })
    .catch((error) => {
      resolveSpawned?.({ runIds: [...spawnedRunIds], agents: [...spawnedAgents] })
      if (skipNoticeIfNoneSpawned && spawnedAgents.length === 0) {
        return { allAlreadyNotified: true }
      }
      return {
        body: `Delegated agents failed: ${String(error?.message || 'unknown error')}. Their agent_id values are in the Turn State agent list; continue or follow up with send_message or delegate_tasks(helper_id).`,
        allAlreadyNotified: false,
      }
    })
    .then((outcome) => {
      const reason = controller.signal.reason
      if (outcome?.skip || reason === 'workspace_disposed' || reason === 'application_quit') return null
      if (outcome?.allAlreadyNotified) {
        safeCommit(writerFor(threadId, `helpers-complete:${runId}`, createWriter), COMPLETED_KIND, {
          role: 'system',
          content: 'Agents completed.',
          canonicalEventId: `background-helpers-completed:${runId}`,
          meta: { threadId, runId, completedAt: now() },
        })
        return null
      }
      return publishFinished({
        runId,
        threadId,
        projectId,
        startedAt,
        body: outcome?.body || 'The agents returned no output.',
        createWriter,
        interrupted: reason === 'stopped_by_user',
      })
    })
    .catch(() => { /* an unwritten notice is reported as interrupted at the next start */ })
    .finally(() => {
      resolveSpawned?.({ runIds: [...spawnedRunIds], agents: [...spawnedAgents] })
      untrackBackgroundHelperRun(runId)
      releaseScope()
      publishRunning(threadId)
    })

  return { ...entry, spawnedReady }
}

function formatBackgroundHelperNotices(notices = []) {
  return notices.map(notice => notice.content).filter(Boolean).join('\n\n')
}

/** Puts finished agents' notices and live agent messages into the turn's history, and tells the app the turn has them. */
export function deliverBackgroundHelperNotices(history = [], { threadId = '', turnId = '', turnStart = false, onAlreadyIncluded = () => {} } = {}) {
  // A notice the history already holds (a compacted history replays its record) reached the model too.
  const included = []
  const delivered = drainBackgroundJobNoticesIntoHistory(history, { threadId, turnId, turnStart,
    take: takeBackgroundHelperNotices, format: formatBackgroundHelperNotices, canAppend: followsToolResults,
    onAlreadyIncluded: (notices) => included.push(...notices) })
  reportHelperNoticesDelivered(threadId, [...delivered, ...included])
  if (included.length) onAlreadyIncluded(included)
  return delivered
}

function reportHelperNoticesDelivered(threadId, notices) {
  for (const notice of notices) broadcast(FINISHED_CHANNEL, { threadId, notice: { ...notice, content: undefined, delivered: true } })
}

/** As acknowledgeBackgroundJobNoticesInHistory, for helper notices: those a compaction put in the history leave the queue. */
export function acknowledgeBackgroundHelperNoticesInHistory(history = [], { threadId = '' } = {}) {
  const id = String(threadId ?? '').trim()
  const ids = Array.isArray(history) ? backgroundJobIdsInHistory(history) : new Set()
  if (!id || ids.size === 0) return []
  const taken = takeBackgroundHelperNotices(id, { ids })
  reportHelperNoticesDelivered(id, taken)
  return taken
}

/** Agents that were running when the app last closed get a notice. Nothing is restarted or spent: no turn starts for it. */
export function reportInterruptedBackgroundHelpers({ db = getDb(), createWriter = createCanonicalRootEventWriter } = {}) {
  const starts = db.prepare(`SELECT event.thread_id AS threadId, thread.project_id AS projectId,
      json_extract(event.payload_json, '$.timeline.meta.runId') AS runId, json_extract(event.payload_json, '$.timeline.meta.startedAt') AS startedAt
      FROM chat_events event LEFT JOIN chat_threads thread ON thread.id = event.thread_id
      WHERE event.kind = ? ORDER BY event.event_id DESC LIMIT ?`)
    .all(STARTED_KIND, RECENT_STARTS)
  const ended = db.prepare(`SELECT 1 FROM chat_events WHERE thread_id = ?
      AND ((kind = ? AND json_extract(payload_json, '$.timeline.meta.notice.id') = ?)
        OR (kind = ? AND json_extract(payload_json, '$.timeline.meta.runId') = ?)) LIMIT 1`)
  let reported = 0
  for (const { threadId, projectId, runId, startedAt } of starts) {
    if (!runId || isBackgroundHelperRunning(runId) || ended.get(threadId, FINISHED_KIND, runId, COMPLETED_KIND, runId)) continue
    publishFinished({ runId, threadId, projectId: String(projectId || ''), startedAt: Number(startedAt) || Date.now(), createWriter, interrupted: true,
      body: 'ADDOM closed before these agents finished, so they were interrupted. Their agent_id values are in the Turn State agent list; continue one with send_message or delegate_tasks(helper_id) if the work is still needed.' })
    reported += 1
  }
  return reported
}

/**
 * Results that were waiting when the app last closed wait again: the thread has no record of a model reading
 * them, and no turn that began after them has finished (it would have read them as it began). The app only offers them; no turn starts, and nothing is spent, until the user takes them.
 */
export function restoreWaitingHelperNotices({ db = getDb() } = {}) {
  const rows = db.prepare(`SELECT event.thread_id AS threadId, thread.project_id AS projectId, event.content AS content,
      json_extract(event.payload_json, '$.timeline.meta.notice') AS notice
      FROM chat_events event JOIN chat_threads thread ON thread.id = event.thread_id
      WHERE event.kind = ? AND json_extract(event.payload_json, '$.timeline.meta.notice.helperRun') = 1
        AND NOT EXISTS (SELECT 1 FROM chat_events later WHERE later.thread_id = event.thread_id
          AND later.kind IN (?, 'background_job_notice_delivered')
          AND EXISTS (SELECT 1 FROM json_each(COALESCE(json_extract(later.payload_json, '$.timeline.meta.noticeIds'),
            json_extract(later.payload_json, '$.timeline.meta.backgroundJobIds'), '[]'))
            WHERE value = json_extract(event.payload_json, '$.timeline.meta.notice.id')))
        AND NOT EXISTS (SELECT 1 FROM chat_events opener JOIN chat_events final
          ON final.thread_id = opener.thread_id AND final.turn_id = opener.turn_id AND final.kind = 'assistant_final'
          WHERE opener.thread_id = event.thread_id AND opener.event_id > event.event_id
            AND opener.kind IN ('user_message', 'user_action') AND opener.turn_id <> '')
      ORDER BY event.event_id DESC LIMIT ?`).all(FINISHED_KIND, HELPER_RESULTS_READ_KIND, RECENT_STARTS)
  let restored = 0
  for (const { threadId, projectId, content, notice: stored } of rows.reverse()) {
    const notice = JSON.parse(stored)
    if (!notice?.id || notice.interrupted || hasUndeliveredHelperNotice(threadId, notice.id)) continue
    addUndeliveredHelperNotice(threadId, { ...notice, content, restored: true }, String(projectId || ''))
    restored += 1
  }
  return restored
}

// Returns the report of interrupted runs for startup to call once the splash is open: the report opens
// the database, which must not hold up the first window.
export function registerBackgroundHelpers({ send = () => {}, onError = () => {} } = {}) {
  broadcast = send
  onManagedAgentRuntimeCreated((runtime) => subscribeManagedRuntimeRootMessages(runtime))
  subscribeManagedRuntimeRootMessages()
  return () => { try { restoreWaitingHelperNotices(); reportInterruptedBackgroundHelpers() } catch (error) { onError(error) } }
}

function launchText(spawnedAgents = [], requestedCount = 0, notStarted = [], admissionFact = '') {
  const count = spawnedAgents.length || requestedCount
  const agentLines = spawnedAgents.map((agent) => {
    const id = neutralizeNoticeTags(agent.shortId || agent.agentId || agent.helperId || agent.nodeId || '')
    const label = neutralizeNoticeTags(agent.role || agent.label || 'Agent')
    const route = [agent.providerId, agent.model].filter(Boolean).join('/')
    return `- ${id ? `agent_id=${id} | ` : ''}${label}${route ? ` (${neutralizeNoticeTags(route)})` : ''} [running]`
  })
  return [
    '<delegation state="running">',
    `<summary>${count} agent(s) started asynchronously in parallel.</summary>`,
    ...(admissionFact ? [`<execution_fact>${neutralizeNoticeTags(admissionFact)}</execution_fact>`] : []),
    ...(agentLines.length ? ['<agents>', ...agentLines, '</agents>'] : []),
    ...(notStarted.length ? ['<not_started>', ...notStarted.map(line => `- ${neutralizeNoticeTags(line)}`), '</not_started>'] : []),
    '<directive>Continue working locally while these agents run. ADDOM delivers each agent\'s completion notice (with staged revision IDs) as soon as it finishes, plus any message an agent sends you. Do not poll or repeat their work. Use wait_agents when your next step or final answer needs their results, send_message(agent_id, message) to steer or follow up with one, or interrupt_agent(agent_id) to stop one.</directive>',
    '</delegation>',
  ].join('\n')
}

/** Unified async root launch: spawns all tasks in parallel, awaits admission for real agent_ids, and returns immediately. */
export async function launchRootAgentsAsync({
  projectId = '',
  tasks,
  notStarted = [],
  notStartedTasks = [],
  requestedTaskCount = null,
  plannedTaskCount = null,
  admittedTaskCount = null,
  skippedTaskCount = null,
  limitedTaskCount = 0,
  fanoutDecision = '',
  execute,
  delegationId,
  dispatchMeta = {},
  plannerPacket,
  orchestratorIntent,
  tc,
  toolInput,
  delegationInput,
  activeThreadId,
  activeTurnId,
  stepId,
  stepSequence,
  stepStartedAt,
  providerId,
  model,
  history,
  turnToolResults,
  send,
  persistTimelineEvent,
  trimText,
  emitMoaEvent,
}) {
  let completedEnvelope = null
  let executionError = null
  const launched = launchBackgroundHelpers({
    runId: delegationId,
    threadId: activeThreadId,
    projectId,
    turnId: activeTurnId,
    orchestratorIntent,
    plannerPacket,
    expectedCount: tasks.length,
    skipNoticeIfNoneSpawned: true,
    execute: async (signal, hooks) => {
      try {
        const result = await execute(tasks, signal, hooks)
        completedEnvelope = result
        return result
      } catch (error) {
        executionError = error
        throw error
      }
    },
  })
  const spawned = await Promise.race([
    launched.spawnedReady,
    launched.done.then(() => ({ runIds: [], agents: [] })),
  ])
  const spawnedAgents = Array.isArray(spawned?.agents) ? spawned.agents : []
  const spawnedRunIds = Array.isArray(spawned?.runIds) ? spawned.runIds.filter(Boolean) : []
  const primaryRunId = spawnedRunIds[0] || ''
  const resolvedRequested = Number(requestedTaskCount ?? (tasks.length + notStarted.length))
  const resolvedPlanned = Number(plannedTaskCount ?? tasks.length)
  const resolvedAdmitted = Number(admittedTaskCount ?? tasks.length)
  const resolvedSkipped = Number(skippedTaskCount ?? notStarted.length)
  const preflightFailed = completedEnvelope?.status === 'preflight_failed' && spawnedAgents.length === 0
  const preSpawnFailed = !preflightFailed && spawnedAgents.length === 0 && (
    executionError !== null
    || completedEnvelope?.status === 'failed'
    || (Array.isArray(completedEnvelope?.agents) && completedEnvelope.agents.length > 0
      && completedEnvelope.agents.every((a) => a?.status === 'failed' && !a?.managedRunId))
  )
  const launchFailed = preflightFailed || preSpawnFailed
  const fallbackStartedAt = Date.now()
  const taskById = new Map(tasks.map((task) => [String(task?.task_id || ''), task]))
  const envelopeAgents = preflightFailed
    ? []
    : preSpawnFailed
      ? (Array.isArray(completedEnvelope?.agents) ? completedEnvelope.agents : [])
      : (spawnedAgents.length > 0 ? spawnedAgents : tasks.map((task) => ({
          taskId: String(task?.task_id || ''),
          role: String(task?.agent_role || task?.agent_label || 'Agent'),
          providerId: String(task?.provider_id || ''),
          model: String(task?.model_id || ''),
          status: 'running',
          startedAt: fallbackStartedAt,
          isContinuation: Boolean(task?.continue_helper_id),
        }))).map((agent) => ({
          taskId: String(agent.taskId || ''),
          role: String(agent.role || 'Agent'),
          providerId: String(agent.providerId || ''),
          model: String(agent.model || ''),
          status: 'running',
          managedRunId: String(agent.managedRunId || primaryRunId || ''),
          helperId: String(agent.helperId || agent.agentId || ''),
          nodeId: String(agent.nodeId || ''),
          reasoningEffort: String(agent.reasoningEffort || ''),
          isContinuation: Boolean(agent.isContinuation || taskById.get(String(agent.taskId || ''))?.continue_helper_id),
          attempted: true,
          startedAt: Number(agent.startedAt || fallbackStartedAt),
          rounds: 0,
          durationMs: 0,
          stagedChanges: [],
        }))
  const failedErrors = preflightFailed && Array.isArray(completedEnvelope?.errors)
    ? completedEnvelope.errors
    : preSpawnFailed
      ? (Array.isArray(completedEnvelope?.errors) && completedEnvelope.errors.length > 0
          ? completedEnvelope.errors
          : [{ code: 'delegation_launch_failed', taskId: '', message: String(executionError?.message || completedEnvelope?.agents?.[0]?.error || 'No agent could be started.') }])
      : []
  const envelope = {
    delegationId,
    ...(primaryRunId ? { agentRunId: primaryRunId } : {}),
    threadId: activeThreadId,
    turnId: activeTurnId,
    stepId,
    ...dispatchMeta,
    status: preflightFailed ? 'preflight_failed' : (preSpawnFailed ? (completedEnvelope?.status || 'failed') : 'running'),
    taskCount: tasks.length,
    requestedTaskCount: resolvedRequested,
    plannedTaskCount: resolvedPlanned,
    admittedTaskCount: launchFailed ? 0 : resolvedAdmitted,
    executedTaskCount: launchFailed ? 0 : tasks.length,
    skippedTaskCount: resolvedSkipped,
    limitedTaskCount: Number(limitedTaskCount || 0),
    fanoutDecision: String(fanoutDecision || ''),
    notStartedTasks: Array.isArray(notStartedTasks) ? notStartedTasks : [],
    usage: createUsage(),
    summary: preSpawnFailed ? summarizeResults(envelopeAgents) : summarizeResults([]),
    agents: envelopeAgents,
    stagedChanges: [],
    errors: failedErrors,
    text: '',
  }
  const admissionFact = formatDelegationAdmissionFact(envelope)
  envelope.text = preflightFailed
    ? String(completedEnvelope?.text || 'Delegation preflight failed.')
    : preSpawnFailed
      ? String(completedEnvelope?.text || `Delegation failed before any agent started: ${failedErrors[0]?.message || 'unknown error'}`)
      : launchText(spawnedAgents, tasks.length, notStarted, admissionFact)
  emitMoaEvent('moa:delegation-done', {
    delegationId,
    status: envelope.status,
    taskCount: tasks.length,
    requestedTaskCount: envelope.requestedTaskCount,
    plannedTaskCount: envelope.plannedTaskCount,
    admittedTaskCount: envelope.admittedTaskCount,
    executedTaskCount: envelope.executedTaskCount,
    skippedTaskCount: envelope.skippedTaskCount,
    limitedTaskCount: envelope.limitedTaskCount,
    fanoutDecision: envelope.fanoutDecision,
    summary: envelope.summary,
    usage: envelope.usage,
    results: envelope.agents,
    notStartedTasks: envelope.notStartedTasks,
    startedAt: stepStartedAt,
    finishedAt: Date.now(),
    durationMs: Math.max(0, Date.now() - stepStartedAt),
  })
  emitDelegationToolResult({
    providerId,
    model,
    tc,
    toolInput,
    delegationInput,
    delegationEnvelope: envelope,
    delegationIsError: launchFailed,
    activeThreadId,
    activeTurnId,
    stepId,
    stepSequence,
    stepStartedAt,
    history,
    turnToolResults,
    send,
    persistTimelineEvent,
    trimText,
  })
  return {
    handled: true,
    pendingDelegationDirective: null,
    preflightRepairTriggered: false,
    toolResult: envelope.text,
    toolIsError: launchFailed,
    preflightFailed,
    envelope,
    launchedCount: launchFailed ? 0 : envelopeAgents.filter((agent) => !agent.isContinuation).length,
  }
}
