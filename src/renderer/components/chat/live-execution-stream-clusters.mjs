import {
  executionLabelLanguage,
  isDelegationOffItem,
  resolveExecutionToolLabelParts,
  resolveShortToolIdentity,
  resolveStoppedToolState,
  translateExecutionLabel,
} from './live-execution-stream-labels.mjs'

const SUCCESS_STATES = new Set(['succeeded', 'done', 'completed', 'success'])
const SETTLED_STATES = new Set([...SUCCESS_STATES, 'failed', 'error', 'cancelled', 'canceled', 'interrupted'])
const DEFAULT_CLUSTER_THRESHOLD = 3
/** A group of steps this size or smaller shows short names for what it touched, not only counts. */
const SMALL_CLUSTER_IDENTITY_LIMIT = 3

const KIND_PART_ORDER = [
  'file_edit',
  'file_rename',
  'file_save_attachment',
  'file_write',
  'folder_create',
  'file_read',
  'file_outline',
  'file_list',
  'file_show',
  'image_generate',
  'git_status',
  'git_diff',
  'git_log',
  'git_commit',
  'git_restore',
  'file_delete',
  'file_rollback',
  'search',
  'conversation_search',
  'conversation_read',
  'tool_lookup',
  'guide_read',
  'automation_read',
  'automation_change',
  'saved_output_read',
  'command',
  'command_check',
  'web_search',
  'web',
  'browser',
  'agent',
  'agent_start',
  'agent_message',
  'agent_message_received',
  'agent_wait',
  'agent_change',
  'agent_stop',
  'agent_list',
  'agent_catalog',
  'plan',
  'plan_read',
  'question',
  'task_list',
  'tool',
]

const ACTIVE_STATES = new Set(['queued', 'active', 'running', 'pending'])

function normalizeState(value = '') {
  return String(value || '').trim().toLowerCase()
}

export function isSettledToolItem(item = {}) {
  return item?.kind === 'tool'
    && item?.toolKind !== 'command_summary'
    && SETTLED_STATES.has(normalizeState(item?.state))
}

function groupItemsByToolKind(items = []) {
  const groups = new Map()
  for (const item of items) {
    // In a count, the plan is a plan update: "Wrote 1 file" would read as a file of the project.
    const kind = item?.toolName === 'plan_document_write' ? 'plan' : String(item?.toolKind || 'tool').trim().toLowerCase()
    const key = KIND_PART_ORDER.includes(kind) ? kind : 'tool'
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(item)
  }
  return groups
}

function resolveClusterItemIdentity(item = {}) {
  const existing = String(item?.identity || '').trim()
  if (existing) return existing
  const inputDetail = String(
    item?.inputDetail
    || item?.expandedEvidence?.input
    || '',
  ).trim()
  return resolveShortToolIdentity(item?.toolKind, inputDetail)
}

// These labels name files, so two edits to one file count once, as in the turn's file count.
const FILE_COUNT_KINDS = new Set(['file_edit', 'file_write', 'folder_create', 'file_read', 'file_outline', 'file_list', 'file_show', 'file_save_attachment', 'file_delete'])

function clusterFileTargets(items) {
  const paths = new Set()
  let unnamed = 0
  for (const item of items) {
    const input = item?.toolInput?.args && typeof item.toolInput.args === 'object' ? item.toolInput.args : item?.toolInput
    const multiTargets = Array.isArray(input?.targetOperations) && input.targetOperations.length > 0
      ? input.targetOperations.map((op) => String(op?.operation === 'move' ? (op.to || op.from || op.path || '') : (op?.path || '')).trim().replace(/\\/g, '/')).filter(Boolean)
      : Array.isArray(input?.targetPaths) && input.targetPaths.length > 0
        ? input.targetPaths.map((p) => String(p || '').trim().replace(/\\/g, '/')).filter(Boolean)
        : []
    if (multiTargets.length > 0) {
      for (const target of multiTargets) paths.add(target)
      continue
    }
    const path = String(
      item?.pathKey
      || item?.fullIdentity
      || item?.expandedEvidence?.input
      || item?.inputDetail
      || item?.identity
      || '',
    ).trim().replace(/\\/g, '/')
    if (path) paths.add(path)
    else unnamed += 1
  }
  return { paths, unnamed }
}

function formatCountPartDefault(kind = 'tool', count = 0) {
  if (count <= 0) return ''
  if (kind === 'file_edit') return `Edited ${count} file${count === 1 ? '' : 's'}`
  if (kind === 'file_write') return `Wrote ${count} file${count === 1 ? '' : 's'}`
  if (kind === 'file_read') return `Read ${count} file${count === 1 ? '' : 's'}`
  if (kind === 'file_outline') return `Outlined ${count} file${count === 1 ? '' : 's'}`
  if (kind === 'file_list') return count === 1 ? 'Listed a folder' : `Listed ${count} folders`
  if (kind === 'folder_create') return count === 1 ? 'Created a folder' : `Created ${count} folders`
  if (kind === 'file_show') return `Showed ${count} file${count === 1 ? '' : 's'}`
  if (kind === 'image_generate') return count === 1 ? 'Generated an image' : `Generated ${count} images`
  if (kind === 'file_delete') return `Deleted ${count} file${count === 1 ? '' : 's'}`
  if (kind === 'search') return count === 1 ? 'Ran a search' : `Ran ${count} searches`
  if (kind === 'conversation_search') return count === 1 ? 'Searched earlier conversation' : `Searched earlier conversation ${count} times`
  if (kind === 'conversation_read') return count === 1 ? 'Reopened an earlier source' : `Reopened ${count} earlier sources`
  if (kind === 'tool_lookup') return count === 1 ? 'Looked up tools' : `Looked up tools ${count} times`
  if (kind === 'guide_read') return count === 1 ? 'Read a design guide' : `Read ${count} design guides`
  if (kind === 'automation_read') return count === 1 ? 'Checked automations' : `Checked automations ${count} times`
  if (kind === 'automation_change') return count === 1 ? 'Updated an automation' : `Updated automations ${count} times`
  if (kind === 'saved_output_read') return count === 1 ? 'Read saved output' : `Read saved output ${count} times`
  if (kind === 'command') return count === 1 ? 'Ran a command' : `Ran ${count} commands`
  if (kind === 'command_check') return count === 1 ? 'Checked background commands' : `Checked background commands ${count} times`
  if (kind === 'web_search') return count === 1 ? 'Searched the web' : `Searched the web ${count} times`
  if (kind === 'web') return count === 1 ? 'Fetched a page' : `Fetched ${count} pages`
  if (kind === 'browser') return count === 1 ? 'Used the browser' : `Used the browser ${count} times`
  if (kind === 'agent') return `Ran ${count} agent${count === 1 ? '' : 's'}`
  if (kind === 'agent_start') return count === 1 ? 'Started an agent' : `Started ${count} agents`
  if (kind === 'agent_message') return count === 1 ? 'Sent a message to an agent' : `Sent ${count} messages to agents`
  if (kind === 'agent_message_received') return count === 1 ? 'Received a message from an agent' : `Received ${count} messages from agents`
  if (kind === 'agent_wait') return count === 1 ? 'Waited for an agent' : `Waited for ${count} agents`
  if (kind === 'agent_stop') return count === 1 ? 'Stopped an agent' : `Stopped ${count} agents`
  if (kind === 'agent_change') return count === 1 ? 'Applied an agent’s change' : `Applied ${count} agent changes`
  if (kind === 'agent_list') return count === 1 ? 'Checked on agents' : `Checked on agents ${count} times`
  if (kind === 'agent_catalog') return count === 1 ? 'Checked available agents' : `Checked available agents ${count} times`
  if (kind === 'plan') return 'Updated plan'
  if (kind === 'plan_read') return count === 1 ? 'Read plan' : `Read plan ${count} times`
  if (kind === 'question') return 'Asked for your input'
  if (kind === 'task_list') return 'Updated task list'
  return `Ran ${count} tool${count === 1 ? '' : 's'}`
}

// Verb-first locales store counts as "Verb · N files"; in a sentence of steps a space reads better.
// Verb-final locales write the whole phrase in their own order and pass through unchanged.
export function formatCountPart(kind = 'tool', count = 0) {
  const resolvedKind = KIND_PART_ORDER.includes(kind) ? kind : 'tool'
  if (resolvedKind.startsWith('git_') || ['file_rename', 'file_rollback', 'file_save_attachment'].includes(resolvedKind)) {
    const label = resolveExecutionToolLabelParts({ toolKind: resolvedKind, state: 'succeeded' }).label
    return count === 1 ? label : `${label} × ${count}`
  }
  return translateExecutionLabel(`clusters.${resolvedKind}`, formatCountPartDefault(kind, count), { count }).replace(' · ', ' ')
}

const MORE_FILE_VERBS = { file_edit: 'Edited', file_read: 'Read', file_write: 'Wrote' }

// Live, the first tool stays on its own row. Count only distinct files beyond that row.
function additionalFilesLabel(kind, paths, precedingTool) {
  const verb = MORE_FILE_VERBS[kind]
  if (!verb || precedingTool?.toolKind !== kind || precedingTool.toolName === 'plan_document_write'
    || !SUCCESS_STATES.has(normalizeState(precedingTool.state))) return ''
  const first = clusterFileTargets([precedingTool])
  if (!first.paths.size) return ''
  const count = paths.difference(first.paths).size
  if (!count) return ''
  return translateExecutionLabel(`clusters.${kind}_more`, `${verb} ${count} more file${count === 1 ? '' : 's'}`, { count })
}

function formatKindClusterPart(kind, items, { enrichIdentities, precedingTool }) {
  let count = items.length
  if (kind === 'agent') count = items.reduce((total, item) => total + (item.agentCount ?? 1), 0)
  if (FILE_COUNT_KINDS.has(kind)) {
    const { paths, unnamed } = clusterFileTargets(items)
    count = paths.size + unnamed
    if (precedingTool && !unnamed && !(enrichIdentities && count === 1)) {
      const label = additionalFilesLabel(kind, paths, precedingTool)
      if (label) return label
    }
  }
  if (count <= 0) return ''
  // A search pattern is often code that would fill the row; the opened step shows it.
  if (enrichIdentities && count === 1 && kind !== 'search') {
    const item = items[0] || {}
    // A browser step's own label already names its action, and its target when that has a name.
    // So does a command left in the background (it was started, it has not run yet), and one the
    // agent described in its own words.
    if ((kind === 'browser' || item.startedInBackground || item.namedByReason) && item.label) return item.label
    const identity = resolveClusterItemIdentity(item)
    if (identity) {
      const inputDetail = String(
        item?.inputDetail
        || item?.expandedEvidence?.input
        || identity,
      ).trim()
      const parts = resolveExecutionToolLabelParts({
        toolKind: kind,
        state: String(item?.state || 'succeeded'),
        inputDetail,
      })
      if (parts?.label) {
        const suffix = items.length === 1 ? String(item?.identitySuffix || '').trim() : ''
        return suffix ? `${parts.label} ${suffix}` : parts.label
      }
    }
  }
  return formatCountPart(kind, count)
}

/** Interrupted or cancelled steps that hold nothing must not count as stopped in the group's
   line. */
function isEmptyIdentityFailure(item = {}) {
  const state = normalizeState(item?.state)
  if (state !== 'interrupted' && state !== 'cancelled' && state !== 'canceled') return false
  const identity = String(item?.identity || '').trim()
  const input = String(
    item?.inputDetail
    || item?.expandedEvidence?.input
    || '',
  ).trim()
  return !identity && !input
}

// Failures whose recorded category tells the reader more than "failed"; older records have none.
const FAILURE_BREAKDOWN = Object.freeze([
  ['rateLimited', ['site_rate_limited', 'throttled'], '{{count}} rate-limited'],
  ['siteBlocked', ['site_blocked'], '{{count}} blocked by the site'],
])

function withFailureBreakdown(summary = '', failedItems = []) {
  const parts = []
  for (const [key, categories, fallback] of FAILURE_BREAKDOWN) {
    const count = failedItems.filter((item) => categories.includes(item?.failureCategory)).length
    if (count > 0) parts.push(translateExecutionLabel(`clusters.${key}`, fallback.replace('{{count}}', count), { count }))
  }
  if (parts.length === 0) return summary
  const breakdown = parts.join(', ')
  return translateExecutionLabel('clusters.withBreakdown', `${summary} (${breakdown})`, { summary, breakdown })
}

function isDeniedToolItem(item = {}) {
  const state = normalizeState(item?.state)
  return (state === 'failed' || state === 'error') && item?.statusMark === '–'
}

// The latest step under way keeps its own words ("Running npm test"), so the row never says it already ran.
function formatActivePart(items = [], identities = true) {
  const item = items[items.length - 1]
  if (!item) return ''
  const inputDetail = identities ? String(item.inputDetail || resolveClusterItemIdentity(item) || '').trim() : ''
  const label = item.toolKind === 'browser' ? '' : resolveExecutionToolLabelParts({ toolKind: item.toolKind, state: 'active', inputDetail })?.label
  return String(label || item.label || '').trim()
}

// The group in one sentence, in three pieces: what the steps did, how some of them ended (failed, denied,
// stopped), and the step still running. A narrow row clips the first piece first, so a failure mark is never
// left unexplained. `newest` is the part of the first piece that tells the latest step, so that part can
// move on its own; it is empty when another piece tells it.
export function toolClusterSummaryPieces(items = [], { identities = true, precedingTool = null } = {}) {
  const source = (Array.isArray(items) ? items : []).filter((item) => !isEmptyIdentityFailure(item))
  if (source.length === 0) return { done: translateExecutionLabel('clusters.tool', 'Ran 0 tools', { count: 0 }), outcome: '', active: '' }

  // An action the user denied or whose approval expired did not fail; it is counted on its own, and a
  // delegation the setting stopped is named after the setting.
  const offItems = source.filter((item) => isDelegationOffItem(item))
  const deniedItems = source.filter((item) => isDeniedToolItem(item) && !offItems.includes(item))
  const failedItems = source.filter((item) => {
    const state = normalizeState(item?.state)
    return (state === 'failed' || state === 'error') && !deniedItems.includes(item) && !offItems.includes(item)
  })
  // User stops and interruptions are reported separately so they never read as failures.
  const cancelledCount = source.filter((item) => resolveStoppedToolState(item?.state) === 'cancelled').length
  const interruptedCount = source.filter((item) => resolveStoppedToolState(item?.state) === 'interrupted').length
  const failedCount = failedItems.length
  if (failedCount === source.length) {
    return { done: withFailureBreakdown(translateExecutionLabel('clusters.allFailed', `${failedCount} tool${failedCount === 1 ? '' : 's'} failed`, { count: failedCount }), failedItems), outcome: '', active: '' }
  }
  if (cancelledCount === source.length) {
    return { done: translateExecutionLabel('clusters.allCancelled', `${cancelledCount} tool${cancelledCount === 1 ? '' : 's'} cancelled`, { count: cancelledCount }), outcome: '', active: '' }
  }
  if (interruptedCount === source.length) {
    return { done: translateExecutionLabel('clusters.allInterrupted', `${interruptedCount} tool${interruptedCount === 1 ? '' : 's'} interrupted`, { count: interruptedCount }), outcome: '', active: '' }
  }

  const activeItems = source.filter((item) => ACTIVE_STATES.has(normalizeState(item?.state)))
  const succeededItems = source.filter((item) => (
    !activeItems.includes(item) && !failedItems.includes(item) && !deniedItems.includes(item) && !offItems.includes(item) && !resolveStoppedToolState(item?.state)
  ))
  const enrichIdentities = identities && succeededItems.length > 0
    && succeededItems.length <= SMALL_CLUSTER_IDENTITY_LIMIT
  const groups = groupItemsByToolKind(succeededItems)
  const parts = []
  const latest = source.at(-1)
  let newestPart = -1
  let fileReadPart = -1
  for (const kind of KIND_PART_ORDER) {
    const group = groups.get(kind)
    if (!group?.length) continue
    // Next to file reads it is usually the rest of a file already counted.
    if (kind === 'saved_output_read' && groups.has('file_read')) {
      if (group.includes(latest)) newestPart = fileReadPart
      continue
    }
    const part = formatKindClusterPart(kind, group, { enrichIdentities, precedingTool })
    if (!part) continue
    parts.push(part)
    if (kind === 'file_read') fileReadPart = parts.length - 1
    if (group.includes(latest)) newestPart = parts.length - 1
  }
  // "1 failed" after "Read 1 file" reads as a failed read, so it counts steps unless every step is of one kind.
  const oneKind = groupItemsByToolKind([...succeededItems, ...failedItems]).size === 1
  const doneCount = parts.length
  if (failedCount > 0) {
    const failed = oneKind
      ? translateExecutionLabel('clusters.failed', `${failedCount} failed`, { count: failedCount })
      : [...groupItemsByToolKind(failedItems).keys()].every((kind) => kind === 'web')
        ? translateExecutionLabel('clusters.pagesFailed', `${failedCount} page${failedCount === 1 ? '' : 's'} not opened`, { count: failedCount })
        : translateExecutionLabel('header.failedSteps', `${failedCount} step${failedCount === 1 ? '' : 's'} failed`, { count: failedCount })
    parts.push(withFailureBreakdown(failed, failedItems))
  }
  if (deniedItems.length > 0) parts.push(translateExecutionLabel('clusters.denied', `${deniedItems.length} denied`, { count: deniedItems.length }))
  if (offItems.length > 0) parts.push(translateExecutionLabel('status.delegationOff', 'Agent delegation off'))
  if (cancelledCount > 0) parts.push(translateExecutionLabel('clusters.cancelled', `${cancelledCount} cancelled`, { count: cancelledCount }))
  if (interruptedCount > 0) parts.push(translateExecutionLabel('clusters.interrupted', `${interruptedCount} interrupted`, { count: interruptedCount }))
  const activePart = formatActivePart(activeItems, identities)
  const words = parts.map((part, index) => (index === 0 ? part : continueSummary(part)))
  const active = activePart && words.length > 0 ? `, ${continueSummary(activePart)}` : activePart
  if (doneCount === 0) return { done: words.join(', ') || (active ? '' : formatCountPart('tool', source.length)), outcome: '', active }
  return {
    done: words.slice(0, doneCount).join(', '),
    outcome: words.slice(doneCount).map((word) => `, ${word}`).join(''),
    active,
    newest: active ? '' : words[newestPart] || '',
  }
}

export function formatToolClusterSummary(items = [], options = {}) {
  const { done, outcome, active } = toolClusterSummaryPieces(items, options)
  return done + outcome + active
}

// The summary reads as one sentence, so a later part starts in lowercase ("Fetched 3 pages,
// started 2 agents"). German keeps its capitals, which mark nouns, and a word that starts with
// two capitals is a name or acronym.
function continueSummary(part = '') {
  const language = executionLabelLanguage()
  if (/^de\b/i.test(language)) return part
  const toLower = (value) => {
    try { return value.toLocaleLowerCase(language) } catch { return value.toLowerCase() }
  }
  const [first = '', second = ''] = Array.from(part)
  const lower = toLower(first)
  if (lower === first || (second && second !== toLower(second))) return part
  return lower + part.slice(first.length)
}

// A settled run keeps the same tool items from one live event to the next (see the item cache in
// live-execution-stream-items.mjs), so its projected cluster object (including summary) is reused
// while its members and label language are unchanged.
const clusterProjectionCache = new WeakMap()

function cachedProjectedCluster(clusterItems) {
  const language = executionLabelLanguage()
  const hit = clusterProjectionCache.get(clusterItems[0])
  if (hit && hit.language === language && hit.members.length === clusterItems.length
    && hit.members.every((member, index) => member === clusterItems[index])) {
    return hit.cluster
  }
  const firstId = String(clusterItems[0]?.id || 'tool')
  const cluster = {
    // The first tool is the durable anchor for this contiguous run. Appending
    // settled tools must not remount an open disclosure or discard its focus.
    id: `cluster:${firstId}`,
    kind: 'cluster',
    label: formatToolClusterSummary(clusterItems),
    statusMark: '',
    accessibleStatus: '',
    expandable: true,
    items: clusterItems,
  }
  clusterProjectionCache.set(clusterItems[0], { language, members: clusterItems, cluster })
  return cluster
}

/**
 * Groups neighboring finished tool steps into one line. Breaks on commentary/reasoning/stage/active
 * tools.
 */
export function projectExecutionStreamClusters(items = [], {
  threshold = DEFAULT_CLUSTER_THRESHOLD,
  collapseSettled = true,
} = {}) {
  const source = Array.isArray(items) ? items : []
  if (!collapseSettled || source.length === 0) return source.slice()

  const projected = []
  let index = 0
  while (index < source.length) {
    const item = source[index]
    if (!isSettledToolItem(item)) {
      projected.push(item)
      index += 1
      continue
    }

    let end = index
    while (end < source.length && isSettledToolItem(source[end])) end += 1
    const clusterItems = source.slice(index, end)
    if (clusterItems.length < threshold) {
      for (const entry of clusterItems) projected.push(entry)
    } else {
      projected.push(cachedProjectedCluster(clusterItems))
    }
    index = end
  }
  return projected
}
