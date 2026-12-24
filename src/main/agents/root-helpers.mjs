import { runningBackgroundHelperCount } from '../chat/background-helper-runs.mjs'

// The helpers the root chat started in one thread. The root continues one by its id in a
// later turn, after a restart too: the helper keeps its route and replays its earlier turns.
// Only the root's direct helpers are listed; a helper's own children stay with that helper.

const BUSY_TURN_STATUSES = ['pending', 'queued', 'running', 'waiting']
const ACTIVE_TURN = `(${BUSY_TURN_STATUSES.map(status => `'${status}'`).join(', ')})`
const HELPER_ROWS = `
  SELECT c.id, c.provider_route_json AS route,
    (SELECT n.contract_json FROM agent_node_conversation_bindings b JOIN agent_nodes n ON n.id = b.node_id
      WHERE b.conversation_id = c.id ORDER BY n.created_at DESC, n.rowid DESC LIMIT 1) AS node,
    (SELECT n.status FROM agent_node_conversation_bindings b JOIN agent_nodes n ON n.id = b.node_id
      WHERE b.conversation_id = c.id ORDER BY n.created_at DESC, n.rowid DESC LIMIT 1) AS node_status,
    (SELECT MAX(n.created_at) FROM agent_node_conversation_bindings b JOIN agent_nodes n ON n.id = b.node_id
      WHERE b.conversation_id = c.id) AS last_at,
    EXISTS(SELECT 1 FROM agent_turns t WHERE t.conversation_id = c.id AND t.status IN ${ACTIVE_TURN}) AS busy
  FROM agent_conversations c
  WHERE c.root_thread_id = ? AND c.parent_conversation_id IS NULL`

const clean = value => String(value ?? '').trim()
const parse = text => { try { return JSON.parse(text || '{}') || {} } catch { return {} } }

function toHelper(row, shortId = '') {
  const route = parse(row.route)
  const node = parse(row.node)
  const definition = node.metadata?.agentDefinition || {}
  return {
    helperId: row.id,
    ...(clean(shortId) ? { shortId: clean(shortId) } : {}),
    label: clean(node.roleLabel || definition.label) || 'Agent',
    // The latest node's route: a move to another model changes it, the conversation's first route stays.
    providerId: clean(node.providerId || route.providerId),
    modelId: clean(node.modelId || route.modelId),
    reasoningEffort: clean(definition.reasoningEffort),
    // What was asked for it before its route adapted it; a move resolves this on the new route.
    requestedEffort: clean(definition.requestedReasoningEffort ?? definition.reasoningEffort),
    status: row.busy ? 'busy' : clean(row.node_status) || 'unknown',
    lastTask: clean(node.taskSummary),
    lastAt: Number(row.last_at || 0),
    // Standing write grant saved on the conversation's latest node; a read-only helper cannot upgrade to staged_write.
    canWriteFiles: node.metadata?.canWriteFiles === true,
    // The gate the user's own follow-up checks: a node that cannot take messages is not continued.
    continuable: node.capabilitySnapshot?.childMessaging === true,
  }
}

export function rootHelperShortIdMap(db, threadId = '') {
  const tid = clean(threadId)
  if (!db?.prepare || !tid) return new Map()
  const rows = db.prepare(`
    SELECT id, json_extract(contract_json, '$.shortId') AS short_id
    FROM agent_conversations
    WHERE root_thread_id = ?
    ORDER BY created_at ASC, rowid ASC
  `).all(tid)
  const map = new Map()
  const used = new Set()
  for (const row of rows) {
    const stored = clean(row?.short_id)
    if (stored) {
      map.set(row.id, stored)
      used.add(stored.toLowerCase())
    }
  }
  let nextNum = 1
  for (const row of rows) {
    if (map.has(row.id)) continue
    while (used.has(`agent-${nextNum}`)) nextNum += 1
    const alias = `agent-${nextNum}`
    map.set(row.id, alias)
    used.add(alias)
    nextNum += 1
  }
  return map
}

export function resolveRootHelperShortId(db, threadId = '', conversationId = '') {
  const id = clean(conversationId)
  if (!id) return ''
  return rootHelperShortIdMap(db, threadId).get(id) || ''
}

export function listRootHelpers(db, { threadId = '', limit = 8 } = {}) {
  const tid = clean(threadId)
  if (!db?.prepare || !tid) return []
  const shortIds = rootHelperShortIdMap(db, tid)
  // Whether a helper can continue is read from its saved snapshot, so the cap applies after that
  // filter: helpers that cannot continue must not crowd out older ones that can.
  return db.prepare(`${HELPER_ROWS} ORDER BY last_at DESC`).all(tid)
    .map(row => toHelper(row, shortIds.get(row.id) || ''))
    .filter(helper => helper.continuable).slice(0, limit)
}

export function findRootHelper(db, { threadId = '', helperId = '' } = {}) {
  const tid = clean(threadId)
  const ref = clean(helperId)
  if (!db?.prepare || !tid || !ref) return null
  const shortIds = rootHelperShortIdMap(db, tid)
  const direct = db.prepare(`${HELPER_ROWS} AND c.id = ?`).get(tid, ref)
  if (direct) return toHelper(direct, shortIds.get(direct.id) || '')
  const lowered = ref.toLowerCase()
  for (const [conversationId, alias] of shortIds.entries()) {
    if (alias.toLowerCase() === lowered) {
      const aliased = db.prepare(`${HELPER_ROWS} AND c.id = ?`).get(tid, conversationId)
      return aliased ? toHelper(aliased, alias) : null
    }
  }
  const all = db.prepare(`${HELPER_ROWS} ORDER BY last_at DESC`).all(tid)
    .map(row => toHelper(row, shortIds.get(row.id) || ''))
  const byLabel = all.filter(helper => helper.label.toLowerCase() === lowered)
  return byLabel.length === 1 ? byLabel[0] : null
}

const clip = (text, max) => text.length > max ? `${text.slice(0, max - 1)}…` : text

// The root's turn-state list, so it can name an agent after its results left the window.
export function renderRootHelpers(helpers = []) {
  if (!helpers.length) return ''
  return [
    'Agents in this chat (a standing list, not new results; steer or follow up with send_message(agent_id, message) or continue with helper_id on delegate_tasks):',
    ...helpers.map(helper => `- ${helper.shortId || helper.helperId}: ${helper.label}, ${helper.providerId}/${helper.modelId}, ${helper.status}. Last task: ${clip(helper.lastTask.replace(/\s+/g, ' '), 160) || '(none)'}`),
  ].join('\n')
}

// Runs one continued task through the same follow-up path the user's own follow-ups take, plus
// this turn's approvals, limits and stop signal. It runs on the agent's latest route, or on
// moveTo (the route preflight resolved for this task) when the root named another one.
export async function continueRootHelper({ managedRuntime, resolveRoute, threadId, task, agentRuntime = {},
  childRouteResolver = null, policySettings = null, abortSignal = null, rootRoute = null, allowWrites = true, moveTo = null,
  onInitialTasksSpawned = null, onNodeSettled = null } = {}) {
  const conversationId = clean(task?.continue_helper_id)
  const projection = managedRuntime?.conversationRepository?.getConversationProjection(conversationId)
  if (!projection || projection.conversation.rootThreadId !== threadId || projection.conversation.parentConversationId) {
    throw new Error(`Agent ${conversationId} is not one this chat started.`)
  }
  // A busy agent is not given a queued delegate_tasks turn: use send_message to steer an active agent.
  const refuseIfBusy = () => {
    const turns = managedRuntime.conversationRepository.getConversationProjection(conversationId)?.turns || []
    if (turns.some(turn => BUSY_TURN_STATUSES.includes(turn.status))) {
      throw new Error(`Agent ${conversationId} is busy with another task. Use send_message to steer it or wait_agents until it finishes.`)
    }
  }
  refuseIfBusy()
  let route = await resolveRoute(projection.conversation)
  // A changed effort on the same model is a move too: the route then runs at the task's effort.
  const moving = moveTo && (route?.supported !== true
    || clean(moveTo.providerId).toLowerCase() !== clean(route.role.providerId).toLowerCase() || clean(moveTo.model) !== clean(route.role.model)
    || clean(moveTo.reasoningEffort) !== clean(route.role.reasoningEffort))
  if (moving) {
    const { reasoningEffort, requestedReasoningEffort, limitEffort } = moveTo.agentDefinition || {}
    route = await resolveRoute(projection.conversation, { move: { providerId: moveTo.providerId, model: moveTo.model,
      reasoningEffort: moveTo.reasoningEffort, agentDefinition: { reasoningEffort, requestedReasoningEffort, limitEffort } } })
  }
  if (route?.supported !== true) throw new Error(route?.message || 'This agent cannot be continued.')
  refuseIfBusy()
  const explicitReadOnlyPreset = route.role?.agentDefinition?.kind === 'preset' && route.role?.canWriteFiles !== true
  // A read_only task runs read-only this time; the helper keeps its standing write access for later tasks.
  const effectiveRole = allowWrites && !explicitReadOnlyPreset && task.read_only !== true
    ? { ...route.role, canWriteFiles: true }
    : { ...route.role, canWriteFiles: false, standingCanWriteFiles: route.role.canWriteFiles === true }
  const result = await managedRuntime.continueConversation({
    conversationId, text: task.instruction,
    role: effectiveRole,
    apiKey: route.apiKey, projectFolder: route.projectFolder,
    taskId: task.task_id, expectedOutputFormat: task.expected_output_format,
    authorKind: 'orchestrator', authorId: 'root', policyProfileId: route.policyProfileId,
    agentRuntime: { ...route.agentRuntime, ...agentRuntime, policySettings: policySettings || route.agentRuntime?.policySettings,
      ...(childRouteResolver ? { childRouteResolver } : {}) },
    abortSignal, rootRoute, responseLanguage: task.response_language, turnId: agentRuntime.turnId || '',
    rejectIfBusy: true,
    ...(onInitialTasksSpawned ? { onInitialTasksSpawned } : {}),
    ...(onNodeSettled ? { onNodeSettled } : {}),
  })
  if (result?.busy || result?.queued) {
    throw new Error(`Agent ${conversationId} is busy with another task. Use send_message to steer it or wait_agents until it finishes.`)
  }
  return { ...result, role: effectiveRole }
}

// The Turn State source for the root chat: only where it can delegate, so only in Execute.
export function rootHelperListSource({ db, threadId = '', mode = '', delegationAvailable = false, runningCount = runningBackgroundHelperCount } = {}) {
  if (!delegationAvailable || mode !== 'execute' || !clean(threadId)) return null
  return () => [renderRunningBackgroundHelpers(runningCount(clean(threadId))), renderRootHelpers(listRootHelpers(db(), { threadId }))]
    .filter(Boolean).join('\n')
}

// Counted from the agents running in this app, so none is missed; the text changes only when the count does.
export function renderRunningBackgroundHelpers(count = 0) {
  if (!(count > 0)) return ''
  return `Agents still running in this chat: ${count}. Before you end your turn, decide whether your answer needs their results. If it does, call wait_agents instead of ending. If not, end, and say they are still running and will report when finished.`
}
