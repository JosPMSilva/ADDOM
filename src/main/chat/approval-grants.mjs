/**
 * approval-grants.mjs - "Allow for the rest of this turn" and per-project "Always allow this
 * command" for ADDOM's own run_command approvals. Ordinary browser actions can receive a
 * turn grant scoped to the approved origin and project; elevated actions still ask separately.
 * Any approved browser action also lets the turn's later read-only looks at that same site
 * (page text, screenshot, logs) run without a new card: they send no new request.
 * Allowing one field of a form lets the turn fill in that form's other fields; its buttons,
 * keys, passwords and payment cards still ask, and so does another page.
 * Scripts the agent runs in a page ask each time, except that a page served from this computer (localhost)
 * can receive its own turn grant for scripts on that exact address.
 * A web fetch can receive a turn grant for its site, so later fetches there skip the card.
 *
 * Both are offered only for commands that stay inside the project: no network, no install, no
 * paths or working directory outside the project, no privileged operation, no environment
 * override and no elevation. Unclassified commands (for example `node -e ...`) qualify, because
 * they are what Ask mode prompts for; anything else keeps prompting every time.
 */
import { getSettings, setSettingsPatch } from '../settings.mjs'
import path from 'node:path'
import { SITE_WWW_PREFIX } from '../utils/ssrf-guard.mjs'
import { isLoopbackNetworkHost } from '../tools/command-tools-intent-analysis.mjs'
import {
  addApprovalCommandRule,
  hasApprovalCommandRule,
  normalizeApprovalCommandText,
} from '../../common/chat/approval-command-rules.mjs'

const MAX_TRACKED_TURNS = 200
const BLOCKING_RISK_SIGNALS = new Set([
  'package_runner_cached',
  'unknown_network_intent',
  'external_network_intent',
  'private_network_target',
  'privileged_host_operation',
  'env_override_requested',
  'global_or_system_install',
  'cwd_outside_workspace',
  'external_path_hint',
  'path_traversal_ref',
  'absolute_path_ref',
  'cwd_resolution_failed',
])

const turnGrants = new Map()

// Search grants cover only the same resolved folder, never writes, a different project,
// or the new destination of a retargeted junction. The query may change within that scope.
function fileSearchGrantScope(toolName, policy, projectFolder) {
  if (!['find_files', 'search_code'].includes(normalizeId(toolName).toLowerCase())
    || policy?.type !== 'file_tool_policy_v1' || policy.hostAccessRequired !== true
    || policy.policyDecision !== 'prompt' || policy.confirmEachTime === true
    || policy.dataFolderAccess?.dataAccess === true || policy.consentClasses?.length > 0
    || policy.changeKinds?.length !== 0 || policy.pathRefs?.length !== 1
    || !policy.pathRefs[0].outsideWorkspace || !normalizeId(projectFolder)) return ''
  const target = normalizeId(policy.pathRefs[0].realTargetPath)
  if (!target || !path.isAbsolute(target)) return ''
  const scope = [path.resolve(projectFolder), path.normalize(target)]
  return JSON.stringify(['file_search', ...scope.map(value => process.platform === 'win32' ? value.toLowerCase() : value)])
}

function normalizeId(value) {
  return String(value ?? '').trim()
}

function isRunCommandLikeTool(toolName = '') {
  const name = normalizeId(toolName).toLowerCase()
  return name === 'run_command' || name === 'local_shell'
}

export function isProjectScopedRunCommandPolicy(policy = null) {
  if (!policy || typeof policy !== 'object') return false
  if (normalizeId(policy.type) !== 'run_command_policy_v1') return false
  if (policy.confirmEachTime === true || policy.consentClasses?.length > 0 || policy.dataFolderAccess?.dataAccess === true) return false
  if (!['workspace_safe', 'unknown'].includes(normalizeId(policy.profileHint))) return false
  if (policy.elevationRequired === true || policy.cwdOutsideWorkspace === true || policy.longRunning === true) return false
  if (policy.install?.isInstallLike === true || policy.privilegedHostOperation?.detected === true) return false
  if (normalizeId(policy.pathScope) === 'external_requested') return false
  if (normalizeId(policy.networkIntent) && normalizeId(policy.networkIntent) !== 'none') return false
  const decision = normalizeId(policy.policyDecision).toLowerCase()
  if (decision === 'deny' || decision === 'require_elevation' || decision === 'route_to_sandbox') return false
  const signals = Array.isArray(policy.riskSignals) ? policy.riskSignals : []
  return !signals.some((signal) => BLOCKING_RISK_SIGNALS.has(normalizeId(signal)))
}

function commandFromToolInput(toolInput = {}) {
  const input = toolInput && typeof toolInput === 'object' ? toolInput : {}
  return normalizeApprovalCommandText(input.command ?? input.cmd ?? '')
}

export const ORDINARY_BROWSER_ACTIONS = new Set([
  'navigate', 'inspect', 'read_text', 'click', 'type', 'press', 'find_elements', 'list_options',
  'console_messages', 'network_errors', 'screenshot', 'scroll', 'wait_for', 'get_page_info',
  'select_option', 'hover', 'accessibility_tree', 'double_click', 'right_click', 'drag', 'answer_dialog', 'fill_form',
])

// Looks at the page already open; none of them sends a request or changes the page.
const BROWSER_READ_ACTIONS = new Set([
  'inspect', 'read_text', 'find_elements', 'list_options', 'console_messages', 'network_errors',
  'screenshot', 'get_page_info', 'accessibility_tree',
])

function browserReadScope(browserScope) {
  return browserScope ? `read:${browserScope}` : ''
}

// One form in one loaded document: a new page, tab or form asks again.
function browserFormScope(browserScope, policy) {
  const form = normalizeId(policy?.form)
  const page = policy?.documentIdentity
  if (!browserScope || !form || !page) return ''
  return JSON.stringify(['form', browserScope, page.pageId, page.documentTimeOrigin, form])
}

function browserGrantScope(toolName, policy, projectFolder) {
  if (normalizeId(toolName).toLowerCase() !== 'browser_action'
    || policy?.type !== 'browser_action_policy_v1'
    || !ORDINARY_BROWSER_ACTIONS.has(normalizeId(policy.action))
    || !['browser_private_network', 'browser_public_network'].includes(policy.approvalClass)
    || !['private_network', 'public_network'].includes(policy.targetClass)
    || !['prompt', 'approve'].includes(policy.policyDecision)
    || policy.elevated === true || !normalizeId(projectFolder)) return ''
  try {
    const url = new URL(policy.targetOrigin)
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return ''
    const project = path.resolve(projectFolder)
    // The navigation guard lets a site's apex <-> www redirect through; the grant follows it.
    const site = `${url.protocol}//${url.host.replace(SITE_WWW_PREFIX, '')}`
    return JSON.stringify(['browser', process.platform === 'win32' ? project.toLowerCase() : project, site])
  } catch { return '' }
}

// Scripts on a page this computer serves (a dev server the user is working on), for that exact address. It is
// separate from the grant for ordinary actions, and other sites' scripts always ask.
function localScriptGrantScope(toolName, policy, projectFolder) {
  if (normalizeId(toolName).toLowerCase() !== 'browser_action' || policy?.type !== 'browser_action_policy_v1'
    || policy.action !== 'execute_js' || policy.approvalClass !== 'browser_private_execute_js'
    || policy.targetClass !== 'private_network' || policy.policyDecision !== 'prompt' || !normalizeId(projectFolder)) return ''
  try {
    const url = new URL(policy.targetOrigin)
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || !isLoopbackNetworkHost(url.hostname)) return ''
    const project = path.resolve(projectFolder)
    return JSON.stringify(['page_script', process.platform === 'win32' ? project.toLowerCase() : project, url.origin])
  } catch { return '' }
}

// A fetch grant covers later fetch_page calls to the same public site in the same turn:
// a research question reads several pages of one site. Another site still asks.
function fetchGrantScope(toolName, policy, toolInput) {
  if (normalizeId(toolName).toLowerCase() !== 'fetch_page' || policy?.policyDecision === 'deny') return ''
  try {
    const url = new URL(normalizeId(toolInput?.url))
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return ''
    return JSON.stringify(['fetch_page', `${url.protocol}//${url.host.replace(SITE_WWW_PREFIX, '').toLowerCase()}`])
  } catch { return '' }
}

// An image grant covers more images in the same turn: a design often needs a few.
function imageGrantScope(toolName) {
  return normalizeId(toolName).toLowerCase() === 'generate_image' ? 'generate_image' : ''
}

export function resolveApprovalGrantOptions({ toolName = '', policy = null, toolInput = {}, projectFolder = '' } = {}) {
  if (fileSearchGrantScope(toolName, policy, projectFolder)) return { restOfTurn: true, alwaysAllowCommand: false }
  if (browserGrantScope(toolName, policy, projectFolder)) return { restOfTurn: true, alwaysAllowCommand: false }
  if (imageGrantScope(toolName)) return { restOfTurn: true, alwaysAllowCommand: false }
  if (fetchGrantScope(toolName, policy, toolInput)) return { restOfTurn: true, alwaysAllowCommand: false }
  if (localScriptGrantScope(toolName, policy, projectFolder)) return { restOfTurn: true, alwaysAllowCommand: false }
  if (!isRunCommandLikeTool(toolName) || !isProjectScopedRunCommandPolicy(policy)) {
    return { restOfTurn: false, alwaysAllowCommand: false }
  }
  return {
    restOfTurn: true,
    alwaysAllowCommand: Boolean(normalizeId(projectFolder) && commandFromToolInput(toolInput)),
  }
}

function turnKey(threadId, turnId) {
  const thread = normalizeId(threadId)
  const turn = normalizeId(turnId)
  return thread && turn ? `${thread}::${turn}` : ''
}

/**
 * Returns the grant source that auto-approves this step, or '' when the user must be asked.
 */
export function resolveApprovalGrantSource({
  threadId = '',
  turnId = '',
  projectFolder = '',
  toolName = '',
  policy = null,
  toolInput = {},
  settings = null,
} = {}) {
  const searchScope = fileSearchGrantScope(toolName, policy, projectFolder)
  if (searchScope) return turnGrants.get(turnKey(threadId, turnId))?.has(searchScope) ? 'turn_grant' : ''
  const fetchScope = fetchGrantScope(toolName, policy, toolInput)
  if (fetchScope) return turnGrants.get(turnKey(threadId, turnId))?.has(fetchScope) ? 'turn_grant' : ''
  const imageScope = imageGrantScope(toolName)
  if (imageScope) return turnGrants.get(turnKey(threadId, turnId))?.has(imageScope) ? 'turn_grant' : ''
  const scriptScope = localScriptGrantScope(toolName, policy, projectFolder)
  if (scriptScope) return turnGrants.get(turnKey(threadId, turnId))?.has(scriptScope) ? 'turn_grant' : ''
  const browserScope = browserGrantScope(toolName, policy, projectFolder)
  if (browserScope) {
    const scopes = turnGrants.get(turnKey(threadId, turnId))
    if (scopes?.has(browserScope)) return 'turn_grant'
    const formScope = browserFormScope(browserScope, policy)
    if (formScope && scopes?.has(formScope)) return 'turn_grant'
    return BROWSER_READ_ACTIONS.has(normalizeId(policy.action)) && scopes?.has(browserReadScope(browserScope)) ? 'turn_grant' : ''
  }
  if (!isRunCommandLikeTool(toolName) || !isProjectScopedRunCommandPolicy(policy)) return ''
  const key = turnKey(threadId, turnId)
  if (key && turnGrants.get(key)?.has('run_command')) return 'turn_grant'
  const rules = (settings && typeof settings === 'object' ? settings : getSettings())?.approvalCommandRules
  if (hasApprovalCommandRule(rules, projectFolder, commandFromToolInput(toolInput))) return 'project_command_rule'
  return ''
}

export async function recordApprovalGrant({
  approvalMeta = null,
  threadId = '',
  turnId = '',
  projectFolder = '',
  toolName = '',
  policy = null,
  toolInput = {},
  writeSettings = setSettingsPatch,
  readSettings = getSettings,
} = {}) {
  const grant = approvalMeta?.grant && typeof approvalMeta.grant === 'object' ? approvalMeta.grant : null
  const browserScope = browserGrantScope(toolName, policy, projectFolder)
  const addTurnScope = (scope) => {
    const key = turnKey(threadId, turnId)
    if (!key) return false
    const scopes = turnGrants.get(key) || new Set()
    scopes.add(scope)
    turnGrants.delete(key)
    turnGrants.set(key, scopes)
    while (turnGrants.size > MAX_TRACKED_TURNS) turnGrants.delete(turnGrants.keys().next().value)
    return true
  }
  // A plain Allow on a site: later read-only looks at it in this turn need no new card.
  if (browserScope) addTurnScope(browserReadScope(browserScope))
  const formScope = browserFormScope(browserScope, policy)
  if (formScope) addTurnScope(formScope)
  if (!grant) return ''
  const options = resolveApprovalGrantOptions({ toolName, policy, toolInput, projectFolder })
  if (grant.scope === 'rest_of_turn' && options.restOfTurn) {
    return addTurnScope(browserScope || fileSearchGrantScope(toolName, policy, projectFolder)
      || imageGrantScope(toolName) || fetchGrantScope(toolName, policy, toolInput) || localScriptGrantScope(toolName, policy, projectFolder) || 'run_command') ? 'turn_grant' : ''
  }
  if (grant.scope === 'always_allow_command' && options.alwaysAllowCommand) {
    const current = readSettings()?.approvalCommandRules
    await writeSettings({
      approvalCommandRules: addApprovalCommandRule(current, projectFolder, commandFromToolInput(toolInput)),
    })
    return 'project_command_rule'
  }
  return ''
}

export function clearApprovalTurnGrants(threadId = '', turnId = '') {
  const key = turnKey(threadId, turnId)
  if (key) turnGrants.delete(key)
}
