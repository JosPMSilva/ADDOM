import crypto from 'node:crypto'
import { recordNetworkApprovalDenial } from './network-approval-state.mjs'
import { requestApproval, getApprovalTimeoutMs } from './approval-flow.mjs'
import { prepareToolApprovalInput } from './chat-tool-step.mjs'
import {
  buildApprovalPolicyForTool,
  shouldShortCircuitToolByPolicy,
} from './run-command-approval-policy.mjs'
import { resolveRunCommandApprovalExecution } from './run-command-approval-execution.mjs'
import { automationCallPolicy } from '../automations/automation-tool.mjs'
import { automationTurn } from '../automations/automation-turns.mjs'
import { needsUserAtComputer } from '../automations/unattended-actions.mjs'
import { isConfirmEachTimePolicy, resolveToolApprovalPromptDecision } from './tool-approval-rules.mjs'
import {
  hasExactFileAccessGrantForTurn,
  recordExactFileAccessGrantForTurn,
} from './file-access-turn-state.mjs'
import { commitProjectedTimelineEvent } from './canonical-root-event-writer.mjs'
import {
  recordApprovalGrant,
  resolveApprovalGrantOptions,
  resolveApprovalGrantSource,
} from './approval-grants.mjs'
import {
  recordGlobalRunCommandApprovalTelemetryShown,
  recordGlobalRunCommandApprovalTelemetryDecision,
  recordGlobalRunCommandPolicyTelemetryEvent,
  recordGlobalToolApprovalPromptDecisionTelemetry,
} from './run-command-policy-telemetry.mjs'

const APPROVAL_WAIT_TIMEOUT_MS = getApprovalTimeoutMs()

function isRunCommandLikeTool(toolName = '') {
  const normalizedToolName = String(toolName || '').trim().toLowerCase()
  return normalizedToolName === 'run_command' || normalizedToolName === 'local_shell'
}

function buildBrowserActionPolicyActivityMeta({
  toolName,
  approvalPolicy,
  approvalPromptSource = '',
  approvalPromptAction = '',
  approvalPromptShown = false,
} = {}) {
  if (String(toolName || '').trim().toLowerCase() !== 'browser_action') return {}
  const policy = approvalPolicy && typeof approvalPolicy === 'object' ? approvalPolicy : null
  if (!policy || String(policy.type || '').trim() !== 'browser_action_policy_v1') return {}
  const autoApprovedBy = (
    approvalPromptShown !== true
    && String(approvalPromptAction || '').trim().toLowerCase() === 'approve'
  )
    ? String(approvalPromptSource || '').trim().toLowerCase()
    : ''
  return {
    browserActionPolicy: {
      action: String(policy.action || '').trim(),
      targetClass: String(policy.targetClass || '').trim(),
      targetOrigin: String(policy.targetOrigin || '').trim(),
      targetHost: String(policy.targetHost || '').trim(),
      resolvedAddresses: Array.isArray(policy.resolvedAddresses)
        ? policy.resolvedAddresses.map((value) => String(value || '').trim()).filter(Boolean)
        : [],
      approvalClass: String(policy.approvalClass || '').trim(),
      policyDecision: String(policy.policyDecision || '').trim(),
      elevated: policy.elevated === true,
      autoApprovedBy,
    },
  }
}

// A confirm-each-time approval covers this one action only: it carries no turn, session or project grant.
function confirmOnceApprovalMeta(toolName, approvalMeta) {
  if (isRunCommandLikeTool(toolName)) return { runCommand: { hostFullAccess: true } }
  const meta = approvalMeta && typeof approvalMeta === 'object' ? approvalMeta : {}
  return {
    ...(meta.fileSystem ? { fileSystem: { hostFullAccess: meta.fileSystem.hostFullAccess === true } } : {}),
    ...(meta.terminalSession ? { terminalSession: { hostFullAccess: meta.terminalSession.hostFullAccess === true } } : {}),
  }
}

/** Decides one step, and decides it again when the thread switches to Full access while its card waits. */
export async function resolveToolApprovalForStep(step = {}) {
  const outcome = await decideToolApprovalForStep(step)
  if (outcome.cancelled || outcome.denyReason !== 'mode_changed') return outcome
  const decided = await decideToolApprovalForStep({ ...step, settings: { ...step.settings, permissionMode: 'full_access' } })
  return { ...decided, approvalWaitMs: (outcome.approvalWaitMs || 0) + (decided.approvalWaitMs || 0) }
}

async function decideToolApprovalForStep({
  sender,
  wid,
  tc,
  toolInput,
  toolEventInput,
  stepId,
  approvalActivityStepId = stepId,
  stepSequence,
  stepStartedAt,
  activeThreadId,
  activeTurnId,
  projectFolder,
  loop,
  settings,
  hostFullAccessApprovedForTurn = false,
  // Folders of the skills this turn lists (set by the round context); reads there skip the outside-project prompt.
  trustedSkillReadRoots = loop?.trustedSkillReadRoots ?? [],
  send,
  sendTurnState = () => {},
  persistTimelineEvent,
  requestApprovalFn = requestApproval,
  approvalOrigin = null,
} = {}) {
  const {
    previewPrevContent,
    approvalToolInput,
    applyPreviewContent,
    ownBackgroundJob,
  } = await prepareToolApprovalInput({
    tc,
    toolInput,
    projectFolder,
    threadId: activeThreadId,
    fileSystemHostFullAccess: String(settings?.permissionMode || '').trim().toLowerCase() === 'full_access',
  })

  const approvalId = `${wid}-${Date.now()}-${crypto.randomUUID().slice(0, 12)}`
  const approvalPolicy = tc.name === 'automations' ? automationCallPolicy(toolInput, {
    threadId: activeThreadId, turnId: activeTurnId, projectId: loop?.projectId, providerId: loop?.providerId, model: loop?.model,
    effort: settings?.providerRuntimeSettings?.[loop?.providerId]?.reasoningEffort, permissionMode: settings?.permissionMode, routes: loop?.agentRouteContext?.routes,
  }) : await buildApprovalPolicyForTool({
    toolName: tc.name,
    toolInput: approvalToolInput,
    projectFolder,
    commandSafetySettings: { ...settings.commandSafety, agentDelegationEnabled: settings.agentSettings?.enabled !== false },
    permissionMode: settings?.permissionMode,
    threadId: activeThreadId,
    turnId: activeTurnId,
    trustedSkillReadRoots,
  })
  const ruleDecision = resolveToolApprovalPromptDecision({
    toolName: tc.name,
    projectFolder,
    approvalPolicy,
    permissionMode: settings?.permissionMode,
    toolInput: approvalToolInput,
    networkApprovalState: loop,
    ownBackgroundJob,
  })
  const confirmEachTime = isConfirmEachTimePolicy(approvalPolicy)
  const fileSearch = ['find_files', 'search_code'].includes(tc.name)
  const approvalPromptDecision = !fileSearch && !confirmEachTime && hasExactFileAccessGrantForTurn({
    threadId: activeThreadId,
    turnId: activeTurnId,
    approvalPolicy,
  })
    ? {
      action: 'approve',
      source: 'exact_file_turn_reuse',
      permissionMode: settings?.permissionMode,
      approvalMeta: {
        fileSystem: { hostFullAccess: true, exactPathThisTurn: true, reusedFromTurnApproval: true },
      },
    }
    : ruleDecision
  const autoApproveHostFullAccessForTurn = (
    isRunCommandLikeTool(tc.name)
    && approvalPromptDecision?.action !== 'deny'
    && hostFullAccessApprovedForTurn
    && !confirmEachTime
    && approvalPolicy
    && typeof approvalPolicy === 'object'
    && String(approvalPolicy.type || '') === 'run_command_policy_v1'
    && approvalPolicy.elevationRequired === true
    && String(approvalPolicy.executionTarget || 'host') === 'host'
    && String(approvalPolicy.policyDecision || '').trim().toLowerCase() === 'require_elevation'
  )
  const automation = automationTurn(activeThreadId, activeTurnId)
  const leftToUser = Boolean(automation) && needsUserAtComputer({ toolName: tc.name, approvalPolicy, toolInput: approvalToolInput })
  if (leftToUser) automation.onNeedsYou('protected_action')
  const shortCircuit = leftToUser ? { action: 'deny', denyReason: 'automation_needs_user' } : shouldShortCircuitToolByPolicy({
    toolName: tc.name,
    approvalPolicy,
  })
  const autoApproveByRuleOrAccess = (
    !shortCircuit
    && !autoApproveHostFullAccessForTurn
    && approvalPromptDecision
    && approvalPromptDecision.action === 'approve'
  )
  const accessModeShortCircuit = (
    !shortCircuit
    && !autoApproveHostFullAccessForTurn
    && approvalPromptDecision
    && approvalPromptDecision.action === 'deny'
  )
  // A turn grant or a per-project command rule answers the prompt the user would otherwise see.
  const grantAutoApproveSource = (
    !shortCircuit
    && !autoApproveByRuleOrAccess
    && !accessModeShortCircuit
    && !autoApproveHostFullAccessForTurn
    && !confirmEachTime
  )
    ? resolveApprovalGrantSource({
      threadId: activeThreadId,
      turnId: activeTurnId,
      projectFolder,
      toolName: tc.name,
      policy: approvalPolicy,
      toolInput: approvalToolInput,
      settings,
    })
    : ''
  const approvalPromptShown = (
    !shortCircuit
    && !autoApproveByRuleOrAccess
    && !accessModeShortCircuit
    && !autoApproveHostFullAccessForTurn
    && !grantAutoApproveSource
  )
  if (
    !shortCircuit
    && !autoApproveHostFullAccessForTurn
    && approvalPromptDecision
    && approvalPromptDecision.action !== 'prompt'
  ) {
    recordGlobalToolApprovalPromptDecisionTelemetry({
      source: approvalPromptDecision.source,
      action: approvalPromptDecision.action,
      toolName: tc.name,
      commandClass: String(approvalPolicy?.commandClass || ''),
      permissionMode: String(approvalPromptDecision.permissionMode || settings?.permissionMode || 'ask'),
    })
  }
  if (
    approvalPromptShown
    && isRunCommandLikeTool(tc.name)
    && approvalPolicy
    && typeof approvalPolicy === 'object'
  ) {
    recordGlobalRunCommandApprovalTelemetryShown(approvalPolicy)
  }

  const approvalAskedAt = Date.now()
  const approval = shortCircuit?.action === 'deny'
    ? {
      decision: 'denied',
      denyReason: String(shortCircuit.denyReason || 'policy_denied'),
    }
    : accessModeShortCircuit
      ? {
        decision: 'denied',
        denyReason: String(approvalPromptDecision?.denyReason || 'policy_denied'),
      }
      : autoApproveByRuleOrAccess
        ? {
          decision: 'approved',
          approvalMeta: approvalPromptDecision.approvalMeta && typeof approvalPromptDecision.approvalMeta === 'object'
            ? approvalPromptDecision.approvalMeta
            : null,
        }
        : autoApproveHostFullAccessForTurn
          ? {
            decision: 'approved',
            approvalMeta: {
              runCommand: {
                hostFullAccess: true,
                hostFullAccessThisTurn: true,
                reusedFromTurnApproval: true,
              },
            },
          }
          : grantAutoApproveSource
            ? {
              decision: 'approved',
              approvalMeta: { grant: { autoApprovedBy: grantAutoApproveSource } },
            }
          : await requestApprovalFn(
            sender,
            approvalId,
            tc.name,
            approvalToolInput,
            projectFolder,
            previewPrevContent,
            loop,
            (phase, payload = {}) => {
              const basePayload = {
                threadId: activeThreadId,
                turnId: activeTurnId,
                stepId: approvalActivityStepId,
                sequence: stepSequence,
                startedAt: stepStartedAt,
                toolName: tc.name,
                toolInput: toolEventInput,
                ...payload,
              }

              if (phase === 'timeout') {
                commitProjectedTimelineEvent({
                  persistTimelineEvent, send, kind: 'approval_timeout',
                  options: {
                    role: 'system',
                    content: `Approval expired for ${tc.name} (timeout).`,
                    meta: basePayload,
                  },
                  channel: 'chat:approval-timeout', payload: basePayload,
                })
                return
              }

              const countdownPayload = { ...basePayload, phase }
              if (phase === 'start') {
                commitProjectedTimelineEvent({
                  persistTimelineEvent, send, kind: 'approval_countdown',
                  options: {
                    role: 'system',
                    content: `Approval countdown started for ${tc.name} (${Math.round((Number(basePayload.timeoutMs || APPROVAL_WAIT_TIMEOUT_MS)) / 1000)}s).`,
                    meta: countdownPayload,
                    lifecycle: 'active',
                    progressiveKey: `approval_countdown:${approvalId}`,
                  },
                  channel: 'chat:approval-countdown', payload: countdownPayload,
                })
                sendTurnState('waiting_for_approval', {
                  status: 'waiting_for_approval',
                  label: 'waiting for approval',
                  stepId,
                  sequence: stepSequence,
                  startedAt: stepStartedAt,
                  toolName: tc.name,
                  approvalId,
                  timeoutMs: basePayload.timeoutMs,
                })
                return
              }
              if (phase === 'warning') {
                commitProjectedTimelineEvent({
                  persistTimelineEvent, send, kind: 'approval_countdown',
                  options: {
                    role: 'system',
                    content: `Approval for ${tc.name} is about to expire (${Math.round((Number(basePayload.remainingMs || 0)) / 1000)}s left).`,
                    meta: countdownPayload,
                    lifecycle: 'active',
                    progressiveKey: `approval_countdown:${approvalId}`,
                  },
                  channel: 'chat:approval-countdown', payload: countdownPayload,
                })
              } else {
                send('chat:approval-countdown', countdownPayload)
              }
            },
            {
              threadId: activeThreadId,
              turnId: activeTurnId,
              ...(approvalPolicy
                ? {
                  policy: approvalPolicy,
                  policyDecision: approvalPolicy.policyDecision,
                  executionTarget: approvalPolicy.executionTarget,
                  elevationRequired: !!approvalPolicy.elevationRequired,
                }
                : {}),
              originSurface: String(approvalOrigin?.surface || 'chat'),
              originLabel: String(approvalOrigin?.label || 'chat composer'),
              originAgentRole: String(approvalOrigin?.agentRole || ''),
              releasedByFullAccess: !confirmEachTime,
              grantOptions: confirmEachTime
                ? { restOfTurn: false, alwaysAllowCommand: false }
                : resolveApprovalGrantOptions({
                  toolName: tc.name,
                  policy: approvalPolicy,
                  toolInput: approvalToolInput,
                  projectFolder,
                }),
            },
          )
  // Time the user took to answer the card; zero when no card was shown.
  const approvalWaitMs = approvalPromptShown ? Math.max(0, Date.now() - approvalAskedAt) : 0
  // Taken back, not answered: nothing is recorded as the user's decision.
  if (approval?.denyReason === 'mode_changed' && !loop?.cancelled) return { decision: 'denied', denyReason: 'mode_changed', approvalWaitMs }

  if (loop?.cancelled) {
    return {
      cancelled: true,
      applyPreviewContent,
      approvalId,
      approvalPolicy,
      approvalPromptSource: String(approvalPromptDecision?.source || ''),
      approvalPromptAction: String(approvalPromptDecision?.action || (approvalPromptShown ? 'prompt' : '')),
      approvalPromptShown,
      hostFullAccessApprovedForTurn,
      decision: 'denied',
      denyReason: 'cancelled',
      runCommandPolicyActivityMeta: {},
      browserActionPolicyActivityMeta: {},
      approvalEffectiveCommandSafety: settings.commandSafety,
      approvalCommandSafetyOverride: null,
      fileSystemHostFullAccess: String(settings?.permissionMode || '').trim().toLowerCase() === 'full_access',
    }
  }

  const decision = approval?.decision === 'approved' ? 'approved' : 'denied'
  const approvalPromptSource = String(grantAutoApproveSource || approvalPromptDecision?.source || '')
  const approvalPromptAction = grantAutoApproveSource ? 'approve' : String(approvalPromptDecision?.action || (approvalPromptShown ? 'prompt' : ''))
  if (
    approvalPromptShown
    && isRunCommandLikeTool(tc.name)
    && approvalPolicy
    && typeof approvalPolicy === 'object'
  ) {
    recordGlobalRunCommandApprovalTelemetryDecision({ policy: approvalPolicy, decision })
  }
  const denyReason = decision === 'approved'
    ? ''
    : String(approval?.denyReason || 'user_denied')
  const approvalMeta = confirmEachTime && decision === 'approved'
    ? confirmOnceApprovalMeta(tc.name, approval?.approvalMeta)
    : approval?.approvalMeta && typeof approval.approvalMeta === 'object'
      ? approval.approvalMeta
      : null
  recordNetworkApprovalDenial(loop, { toolName: tc.name, toolInput: approvalToolInput, approvalPolicy }, { decision, denyReason })
  const {
    runCommandPolicyActivityMeta,
    effectiveCommandSafety: approvalEffectiveCommandSafety,
    commandSafetyOverride: approvalCommandSafetyOverride,
    hostFullAccessThisTurnApproved,
    fileSystemHostFullAccess,
  } = resolveRunCommandApprovalExecution({
    toolName: tc.name,
    approvalPolicy,
    approvalMeta,
    approvalPromptSource,
    approvalPromptAction,
    approvalPromptShown,
    approvalDecision: decision,
    commandSafetySettings: { ...settings.commandSafety, agentDelegationEnabled: settings.agentSettings?.enabled !== false },
    permissionMode: settings?.permissionMode,
  })
  const browserActionPolicyActivityMeta = buildBrowserActionPolicyActivityMeta({
    toolName: tc.name,
    approvalPolicy,
    approvalPromptSource,
    approvalPromptAction,
    approvalPromptShown,
  })
  if (decision === 'approved' && hostFullAccessThisTurnApproved) {
    hostFullAccessApprovedForTurn = true
  }
  if (decision === 'approved' && approvalPromptShown && !confirmEachTime) {
    try {
      await recordApprovalGrant({
        approvalMeta,
        threadId: activeThreadId,
        turnId: activeTurnId,
        projectFolder,
        toolName: tc.name,
        policy: approvalPolicy,
        toolInput: approvalToolInput,
      })
    } catch {
      // The approval itself stands; a failed rule write only means the next run asks again.
    }
  }
  if (
    decision === 'approved'
    && approvalPromptShown
    && approvalPolicy?.type === 'file_tool_policy_v1'
    && approvalPolicy?.hostAccessRequired === true
    && !confirmEachTime
    && !fileSearch
  ) {
    recordExactFileAccessGrantForTurn({
      threadId: activeThreadId,
      turnId: activeTurnId,
      approvalPolicy,
    })
  }
  if (autoApproveHostFullAccessForTurn && decision === 'approved') {
    recordGlobalRunCommandPolicyTelemetryEvent('host_full_access_turn_reused', {
      commandClass: String(approvalPolicy?.commandClass || ''),
      policyDecision: String(approvalPolicy?.policyDecision || ''),
      executionTarget: String(approvalPolicy?.executionTarget || 'host'),
    })
  }

  return {
    cancelled: false,
    applyPreviewContent,
    approvalId,
    approvalPolicy,
    approvalPromptSource: String(approvalPromptDecision?.source || ''),
    approvalPromptAction: String(approvalPromptDecision?.action || (approvalPromptShown ? 'prompt' : '')),
    approvalPromptShown,
    approvalWaitMs,
    approvalMeta,
    decision,
    denyReason,
    runCommandPolicyActivityMeta,
    browserActionPolicyActivityMeta,
    browserFileUploadApproval: decision === 'approved' && approvalPolicy?.approvalClass === 'browser_file_upload' && approvalPolicy?.upload
      ? Object.freeze({ ...approvalPolicy.upload, targetOrigin: approvalPolicy.targetOrigin, documentIdentity: approvalPolicy.documentIdentity || null })
      : null,
    approvalEffectiveCommandSafety,
    approvalCommandSafetyOverride,
    fileSystemHostFullAccess,
    hostFullAccessApprovedForTurn,
  }
}

// The model made the same tool batch again after being told its result had not changed: the user
// decides whether it runs one more round or the turn ends. Answered on the approval card.
export async function askToContinueRepeatedCall({
  sender, wid, tc, toolInput, projectFolder, loop, activeThreadId, activeTurnId, repeatedCount,
  stepId, stepSequence, stepStartedAt, sendTurnState = () => {}, requestApprovalFn = requestApproval,
} = {}) {
  const approvalId = `${wid}-${Date.now()}-${crypto.randomUUID().slice(0, 12)}`
  const policy = { type: 'repeated_call_v1', policyDecision: 'prompt', confirmEachTime: true, repeatedCount }
  sendTurnState('waiting_for_approval', { status: 'waiting_for_approval', label: 'waiting for approval', stepId,
    sequence: stepSequence, startedAt: stepStartedAt, toolName: tc.name, approvalId, timeoutMs: APPROVAL_WAIT_TIMEOUT_MS })
  const answer = await requestApprovalFn(sender, approvalId, tc.name, toolInput, projectFolder, null, loop, () => {}, {
    threadId: activeThreadId, turnId: activeTurnId, policy, policyDecision: 'prompt',
    originSurface: 'chat', originLabel: 'chat composer', grantOptions: { restOfTurn: false, alwaysAllowCommand: false },
  })
  if (answer?.decision === 'approved') return 'continue'
  return answer?.denyReason === 'timeout' ? 'timeout' : 'end'
}
