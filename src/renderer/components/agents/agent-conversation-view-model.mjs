import { buildCanonicalFinalDocument } from '../../../common/chat/final-document-contract.mjs'
import { updateThreadSpend } from '../../../common/chat/thread-spend.mjs'
import { formatLegacyMoaFindingsReport } from '../../../common/moa/moa-display-formatters.mjs'
import { createAgentReportLabel } from './agent-report-labels.mjs'
import {
  getRegistryProvider,
  resolveRegistryModel,
} from '../../../common/api-clients/model-registry.mjs'

const TERMINAL_TURN_STATUSES = new Set(['completed', 'failed', 'cancelled'])
// Text the agent wrote before one of these is a progress note; the text after the last one is its answer.
const NOTE_BOUNDARY_KINDS = new Set(['agent_tool_started', 'agent_user_turn_message'])
const ROUTE_PROVIDER_ALIASES = Object.freeze({
  'openai-account': 'openai',
})

function routeProviderCandidates(providerId = '') {
  const normalized = String(providerId || '').trim().toLowerCase()
  return [...new Set([normalized, ROUTE_PROVIDER_ALIASES[normalized]].filter(Boolean))]
}

export function resolveAgentDefinitionLabel(node = {}) {
  return String(node?.metadata?.agentDefinition?.label || node?.roleLabel || node?.taskSummary || node?.label || node?.id || '').trim()
}

export function resolveAgentConversationSpend(node = {}) {
  const usage = node?.exclusiveUsage
  if (!usage || !(usage.totalTokens > 0 || usage.costUsd > 0 || typeof usage.costAvailable === 'boolean')) return null
  return updateThreadSpend(null, { turnId: node.id || 'agent', usage, providerId: node.providerId,
    modelId: node.modelId, agentId: node.id, agentLabel: resolveAgentDefinitionLabel(node),
    costUsd: usage.costUsd, costAvailable: usage.costAvailable, costBasis: usage.costBasis,
    authMethod: usage.authMethod })
}

const interpolateDefault = (_key, options = {}) => String(options.defaultValue || '').replace(/\{\{(\w+)\}\}/gu, (match, name) => (
  options[name] === undefined ? match : String(options[name])
))

export function resolveAgentConversationRoutePresentation({ node = null, providers = [], t = interpolateDefault } = {}) {
  const providerId = String(node?.providerId || '').trim()
  const modelId = String(node?.modelId || '').trim()
  if (!providerId || !modelId) return null

  const providerCandidates = routeProviderCandidates(providerId)
  const configuredProvider = (Array.isArray(providers) ? providers : []).find((provider) => (
    providerCandidates.includes(String(provider?.id || '').trim().toLowerCase())
  )) || null
  const registryProvider = providerCandidates
    .map((candidate) => getRegistryProvider(candidate))
    .find(Boolean) || null
  const configuredModel = (Array.isArray(configuredProvider?.models) ? configuredProvider.models : []).find((model) => (
    String(model?.id || '').trim().toLowerCase() === modelId.toLowerCase()
  )) || null
  const registryModel = providerCandidates
    .map((candidate) => resolveRegistryModel(candidate, modelId))
    .find(Boolean)?.model || null
  const providerLabel = String(configuredProvider?.name || registryProvider?.name || providerId).trim()
  const modelLabel = String(configuredModel?.label || configuredModel?.name || registryModel?.label || modelId).trim()
  // provider_default means the role sets no effort, so the route names none.
  const storedEffort = String(node?.metadata?.agentDefinition?.reasoningEffort || '').trim()
  const reasoningEffort = storedEffort === 'provider_default' ? '' : storedEffort
  const reasoningDefaults = { none: 'None', minimal: 'Minimal', low: 'Light', medium: 'Medium', high: 'High', xhigh: 'Extra High', max: 'Max' }
  // Rows show the bare value ("High") beside the model; the tooltip and the accessible name say
  // what it is.
  const effortLabel = reasoningEffort
    ? t(`core:chat.controlRail.reasoningEffort.${reasoningEffort}`, { defaultValue: reasoningDefaults[reasoningEffort] || reasoningEffort })
    : ''
  const reasoningLabel = effortLabel
    ? t('core:chat.controlRail.reasoningEffort.buttonAriaLabel', { value: effortLabel, defaultValue: 'Reasoning effort: {{value}}' })
    : ''

  return {
    providerId,
    modelId,
    providerLabel,
    modelLabel,
    logoPath: String(configuredProvider?.logoPath || registryProvider?.logoPath || ''),
    ...(reasoningEffort ? { reasoningEffort, reasoningLabel, effortLabel } : {}),
    ...resolveAgentFileScopePresentation(node, t),
    label: [providerLabel, modelLabel, reasoningLabel].filter(Boolean).join(' · '),
  }
}

const FILE_SCOPE_DEFAULTS = Object.freeze({
  read_only: 'Reads files only',
  staged_changes: 'Can propose file changes',
})

// What this agent was given for files, as recorded when it started. Older agents and the root
// thread have no such record, so nothing is shown rather than a guess from the task or role.
function resolveAgentFileScopePresentation(node = null, t = interpolateDefault) {
  const fileScope = String(node?.fileScope || '')
  const defaultValue = FILE_SCOPE_DEFAULTS[fileScope]
  if (!defaultValue) return {}
  return {
    fileScope,
    fileScopeLabel: t(`core:agentConversation.fileScope.${fileScope}.label`, { defaultValue }),
  }
}

function partText(part) {
  if (!part || typeof part !== 'object') return ''
  if (part.kind === 'markdown' || part.kind === 'text' || part.kind === 'citation') {
    return String(part.text || '')
  }
  if (part.kind === 'link') return `[${String(part.label || '')}](${String(part.href || '')})`
  if (part.kind === 'file') return `File: \`${String(part.label || part.id || 'attachment')}\``
  if (part.kind === 'image') return `Image: ${String(part.label || part.id || 'generated image')}`
  return ''
}

function canonicalParts(message) {
  return (Array.isArray(message?.contentParts) ? message.contentParts : [])
    .map((part, index) => {
      const value = partText(part)
      if (!value) return null
      return {
        partId: String(part?.partId || `${message.id}:part:${index + 1}`),
        appendOrder: Number(part?.appendOrder || index + 1),
        kind: part?.kind === 'text' ? 'text' : 'markdown',
        status: String(part?.status || 'completed'),
        text: index > 0 ? `\n${value}` : value,
      }
    })
    .filter(Boolean)
}

/** Convert only registered durable message parts into the root chat message contract. */
export function buildAgentConversationTimeline(messages = [], { threadId = '', t } = {}) {
  const label = createAgentReportLabel(t)
  return messages.map((message) => {
    const parts = canonicalParts(message)
    const final = message?.kind === 'final'
    if (final && parts.length === 1) {
      parts[0] = { ...parts[0], text: formatLegacyMoaFindingsReport(parts[0].text, { label }) }
    }
    const text = parts.map((part) => part.text).join('')
    const finalDocument = final ? buildCanonicalFinalDocument({
      threadId,
      turnId: String(message?.turnId || ''),
      messageId: String(message?.id || ''),
      text,
      finalDocument: { parts },
      hasAuthoritativeMessageBinding: true,
    }) : undefined
    return {
      id: String(message?.id || ''),
      role: final ? 'assistant' : 'user',
      kind: String(message?.kind || ''),
      status: 'complete',
      content: text,
      finalDocument,
      authorKind: String(message?.authorKind || ''),
      authorId: String(message?.authorId || ''),
      streamMeta: { threadId, turnId: String(message?.turnId || '') },
    }
  }).filter((message) => message.id && message.content)
}

function messageTextFromParts(contentParts = []) {
  return (Array.isArray(contentParts) ? contentParts : [])
    .filter((part) => ['markdown', 'text', 'citation'].includes(String(part?.kind || '')))
    .map((part) => String(part?.text || ''))
    .join('\n')
    .trim()
}

export function buildAgentQueuedFollowups({
  turns = [],
  messages = [],
  mailbox = [],
} = {}) {
  const turnsById = new Map((Array.isArray(turns) ? turns : []).map((turn) => [String(turn?.id || ''), turn]))
  const messagesById = new Map((Array.isArray(messages) ? messages : []).map((message) => [String(message?.id || ''), message]))
  const messagesByTurnId = new Map()
  for (const message of Array.isArray(messages) ? messages : []) {
    const turnId = String(message?.turnId || '')
    if (turnId && message?.kind === 'authored' && !messagesByTurnId.has(turnId)) {
      messagesByTurnId.set(turnId, message)
    }
  }
  return (Array.isArray(mailbox) ? mailbox : [])
    .filter((entry) => String(entry?.deliveryState || '') === 'queued')
    .slice()
    .sort((left, right) => Number(left?.enqueueSequence || 0) - Number(right?.enqueueSequence || 0))
    .map((entry) => {
      const turnId = String(entry?.targetTurnId || '')
      const turn = turnsById.get(turnId)
      if (turn && String(turn.status || '') !== 'pending') return null
      const message = messagesById.get(String(entry?.messageId || '')) || messagesByTurnId.get(turnId)
      const text = messageTextFromParts(message?.contentParts)
      if (!turnId || !text) return null
      return {
        id: turnId,
        turnId,
        mailboxId: String(entry?.id || ''),
        text,
        createdAt: Number(entry?.createdAt || turn?.createdAt || 0),
        source: 'mailbox',
      }
    })
    .filter(Boolean)
}

export function buildAgentConversationTurnGroups({
  turns = [],
  messages = [],
  executionItems = [],
  threadId = '',
  t,
} = {}) {
  const timeline = buildAgentConversationTimeline(messages, { threadId, t })
  const messagesByTurn = new Map()
  const executionByTurn = new Map()
  const assistantDeltasByTurn = new Map()
  const lastBoundaryByTurn = new Map()
  for (const message of timeline) {
    const turnId = String(message?.streamMeta?.turnId || '')
    if (!messagesByTurn.has(turnId)) messagesByTurn.set(turnId, [])
    messagesByTurn.get(turnId).push(message)
  }
  for (const item of executionItems) {
    const turnId = String(item?.turnId || '')
    if (String(item?.kind || '') === 'agent_assistant_delta') {
      if (String(item?.presentation || '') !== 'user' || !turnId) continue
      if (!assistantDeltasByTurn.has(turnId)) assistantDeltasByTurn.set(turnId, [])
      assistantDeltasByTurn.get(turnId).push(item)
      continue
    }
    if (NOTE_BOUNDARY_KINDS.has(String(item?.kind || ''))) {
      lastBoundaryByTurn.set(turnId, Math.max(lastBoundaryByTurn.get(turnId) || 0, Number(item?.transcriptSequence || 0)))
    }
    if (!executionByTurn.has(turnId)) executionByTurn.set(turnId, [])
    executionByTurn.get(turnId).push(item)
  }
  const groups = turns
    .slice()
    .sort((left, right) => Number(left?.sequence || 0) - Number(right?.sequence || 0))
    .filter((turn) => {
      const status = String(turn?.status || '')
      // Unstarted queued mailbox turns stay in the composer queue, never dumped straight onto the chat.
      if (status === 'pending') return false
      const turnId = String(turn?.id || '')
      if (status === 'cancelled' && !turn?.startedAt && !turn?.executionAttemptId
        && !(executionByTurn.get(turnId)?.length) && !turn?.finalMessageId) {
        return false
      }
      return true
    })
    .map((turn) => {
      const turnId = String(turn?.id || '')
      const turnMessages = messagesByTurn.get(turnId) || []
      const hasFinal = turnMessages.some((message) => message.kind === 'final')
      const settled = TERMINAL_TURN_STATUSES.has(String(turn?.status || ''))
      const deltas = (assistantDeltasByTurn.get(turnId) || [])
        .slice()
        .sort((left, right) => Number(left?.transcriptSequence || 0) - Number(right?.transcriptSequence || 0))
      const isNote = (item) => Number(item?.transcriptSequence || 0) < (lastBoundaryByTurn.get(turnId) || 0)
      // While the turn runs, all its text stays in the stream, in order with the steps.
      const streamed = deltas.filter((item) => isNote(item) || (!settled && !hasFinal))
        .map((item) => ({ ...item, kind: 'agent_commentary_delta' }))
      const draftContent = settled && !hasFinal
        ? deltas.filter((item) => !isNote(item)).map((item) => String(item?.content || '')).join('')
        : ''
      const draft = draftContent
        ? [{
            id: `agent-draft:${turnId}`,
            role: 'assistant',
            kind: 'draft',
            status: 'complete',
            content: draftContent,
            streamMeta: { threadId, turnId },
          }]
        : []
      return {
        turn,
        messages: [...turnMessages, ...draft],
        executionItems: [...(executionByTurn.get(turnId) || []), ...streamed],
      }
    })
  const unboundMessages = messagesByTurn.get('') || []
  const unboundExecution = executionByTurn.get('') || []
  if (unboundMessages.length || unboundExecution.length) {
    groups.unshift({
      turn: { id: 'legacy-unbound', sequence: 0, status: 'completed' },
      messages: unboundMessages,
      executionItems: unboundExecution,
    })
  }
  return groups
}

export function agentConversationHasRunningTurn(turns = []) {
  return turns.some((turn) => ['queued', 'running', 'waiting'].includes(String(turn?.status || '')))
}

export function agentConversationHasActiveTurn(turns = []) {
  return turns.some((turn) => ['pending', 'queued', 'running', 'waiting'].includes(String(turn?.status || '')))
}

export function shouldCollapseAgentConversationReasoning(status = '') {
  return TERMINAL_TURN_STATUSES.has(String(status || ''))
}

export function agentConversationCanFollowup(node, { missing = false } = {}) {
  return !missing && node?.capabilitySnapshot?.childMessaging === true
}

function firstEventAt(items = []) {
  const times = items.map((item) => Number(item?.createdAt || 0)).filter((value) => value > 0)
  return times.length > 0 ? Math.min(...times) : 0
}

/**
 * Where each turn's started agents live: the node that ran that turn, which a follow-up can change
 * (even to a later run). Turns of one node split its children by their first-event times. A turn
 * saved without its execution node falls back to the selected one.
 */
export function buildAgentTurnScopes(turnGroups = [], { runId = '', nodeId = '' } = {}) {
  const owners = turnGroups.map((group) => {
    const turn = group?.turn || {}
    const owner = turn.executionRunId && turn.executionNodeId
      ? { runId: String(turn.executionRunId), nodeId: String(turn.executionNodeId) }
      : { runId: String(runId || ''), nodeId: String(nodeId || '') }
    return owner.runId && owner.nodeId ? owner : null
  })
  const starts = turnGroups.map((group) => firstEventAt(group?.executionItems || []))
  return owners.map((owner, index) => {
    if (!owner) return null
    const same = (other) => other && other.runId === owner.runId && other.nodeId === owner.nodeId
    const first = owners.findIndex(same) === index
    const until = owners.slice(index + 1).map((other, offset) => (same(other) ? starts[index + 1 + offset] : 0))
      .find((value) => value > 0) ?? Infinity
    // A later turn with no recorded event claims none, so no agent shows twice.
    return { ...owner, from: first ? 0 : starts[index] || Infinity, until }
  })
}
