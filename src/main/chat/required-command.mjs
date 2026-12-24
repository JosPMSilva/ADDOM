// /pipeline, /review and /council run inside the user's turn, before the root model answers, as a
// composer agent pick does: their agents show in this turn's stream, and their results reach the
// root model as an ADDOM notice. The root model then answers with the turn's normal instructions
// and tools, so the request keeps the thread's cached prefix.
import { APPLICATION_NOTICE_KIND } from '../../common/chat/turn-user-message.mjs'
import { createMoaEventEmitter } from './moa-event-persistence.mjs'
import { enabledCustomPipelines, getPipelineById } from '../moa/pipeline-definitions.mjs'
import { executePipeline } from '../moa/pipeline-executor.mjs'
import { executeCouncil } from '../moa/council-mode.mjs'
import { getRoleTemplateById } from '../moa/role-templates.mjs'
import { getSettings } from '../settings.mjs'
import * as vault from '../vault.mjs'
import { normalizeRequiredCommand } from './required-command-input.mjs'

export const COMMAND_RESULT_KIND = 'command_result'
const MAX_STEP_OUTPUT_CHARS = 24_000

const clean = (value) => String(value ?? '').trim()

/**
 * A step whose agent the user has not saved runs on its built-in template, on the chat's own route.
 * A saved agent with the step's name, or one the user made from the step's template, always wins.
 */
export function pipelineRolesWithTemplates(pipeline, moaRoles = [], { providerId = '', model = '' } = {}) {
  const roles = Array.isArray(moaRoles) ? [...moaRoles] : []
  const named = (name) => roles.some((role) => clean(role?.name).toLowerCase() === clean(name).toLowerCase())
  for (const step of Array.isArray(pipeline?.steps) ? pipeline.steps : []) {
    if (!step?.roleName || named(step.roleName) || clean(step.roleId)) continue
    const fromTemplate = clean(step.templateId)
      && roles.find((role) => clean(role?.templateId).toLowerCase() === clean(step.templateId).toLowerCase())
    if (fromTemplate) {
      // The step finds its agent by name, so the saved agent answers to the step's name too.
      roles.push({ ...fromTemplate, name: step.roleName })
      continue
    }
    if (!clean(providerId) || !clean(model)) continue
    const template = getRoleTemplateById(step.templateId)
    if (!template) continue
    roles.push({
      id: `pipeline-template:${template.id}`,
      name: step.roleName,
      providerId: clean(providerId),
      model: clean(model),
      // As when the user adds this template in Settings; writes stay under the agent write policy.
      canWriteFiles: template.suggestedCanWriteFiles === true,
      systemPrompt: clean(template.defaultSystemPrompt).slice(0, 2_000),
      templateId: template.id,
    })
  }
  return roles
}

// Edits a step's agent staged: kept in its workspace for the user to review, not in the project yet.
function stagedFiles(step) {
  const envelope = step?.envelope || {}
  const rows = [...(Array.isArray(envelope.stagedChanges) ? envelope.stagedChanges : []),
    ...(Array.isArray(envelope.agents) ? envelope.agents : []).flatMap((agent) => (Array.isArray(agent?.stagedChanges) ? agent.stagedChanges : []))]
  return [...new Set(rows.map((row) => clean(row?.filePath || row?.path)).filter(Boolean))]
}

function pipelineNotice(pipeline, result, request) {
  const steps = (Array.isArray(result?.steps) ? result.steps : []).map((step, index) => {
    const output = clean(step.output)
    const text = output.length > MAX_STEP_OUTPUT_CHARS ? `${output.slice(0, MAX_STEP_OUTPUT_CHARS)}\n[cut]` : output
    const staged = stagedFiles(step)
    const stagedLine = staged.length
      ? `\n\nStaged edits, not applied to the project (the user reviews and applies them from the agent): ${staged.join(', ')}`
      : ''
    return `## Step ${index + 1}: ${clean(step.roleName) || clean(step.stepId)} (${clean(step.status) || 'completed'})\n\n${text || '(no output)'}${stagedLine}`
  })
  return [
    `ADDOM ran the "${clean(pipeline.name)}" workflow for the user's request (${request || 'no focus given'}).`,
    'Each step ran as an agent; their results follow. Present them to the user in a clear, structured form.',
    ...steps,
  ].join('\n\n')
}

function failure(message) {
  return Object.assign(new Error(message), { code: 'command_failed' })
}

function pipelineFailure(pipeline, result) {
  const failed = (result?.steps || []).find((step) => clean(step.status).toLowerCase() !== 'completed')
  const envelope = failed?.envelope || {}
  const reason = (envelope.errors || []).map((error) => clean(error?.message)).filter(Boolean)[0]
    || (envelope.agents || []).map((agent) => clean(agent?.error)).filter(Boolean)[0]
    || clean(result?.message || result?.error)
  const step = failed ? ` at step "${clean(failed.roleName) || clean(failed.stepId)}"` : ''
  return failure(`The "${clean(pipeline?.name)}" workflow failed${step}: ${reason || 'unknown error'}`)
}

export async function runRequiredCommandBeforeRoot({
  requiredCommand = null,
  history = [],
  loop = null,
  projectFolder = '',
  projectId = '',
  moaRoles = [],
  providerId = '',
  model = '',
  activeThreadId = '',
  activeTurnId = '',
  send = () => {},
  persistTimelineEvent = () => null,
  stepSequence = 0,
  run = { executePipeline, executeCouncil },
} = {}) {
  const command = normalizeRequiredCommand(requiredCommand)
  if (!command || loop?.cancelled) return { stepSequence, handled: false }
  const sequence = stepSequence + 1
  const stepId = `${activeTurnId}:step:${sequence}`
  const emitMoaEvent = createMoaEventEmitter({ send, persistTimelineEvent, activeThreadId, activeTurnId, stepId, stepSequence: sequence })
  const shared = { projectId, threadId: activeThreadId, turnId: activeTurnId, stepId, projectFolder,
    vaultGetKey: vault.getKey, emitMoaEvent, abortSignal: loop?.abortController?.signal }
  const roles = Array.isArray(moaRoles) ? moaRoles : (getSettings()?.moaRoles || [])
  let content = ''
  if (command.kind === 'pipeline') {
    const pipeline = getPipelineById(command.pipelineId, { customPipelines: enabledCustomPipelines(getSettings()) })
    if (!pipeline) throw failure(`No workflow "${command.pipelineId}". Type /pipeline and a space to pick one.`)
    const result = await run.executePipeline(pipeline, { ...shared, initialContext: command.context,
      moaRoles: pipelineRolesWithTemplates(pipeline, roles, { providerId, model }) })
    if (!result?.ok) throw pipelineFailure(pipeline, result)
    content = pipelineNotice(pipeline, result, command.context)
  } else {
    const result = await run.executeCouncil({ ...shared, instruction: command.instruction, moaRoles: roles })
    if (!result?.ok || !result.synthesisPrompts) throw failure(`Council failed: ${clean(result?.message || result?.error) || 'unknown error'}`)
    content = [
      'ADDOM asked a council of agents the user\'s question; their answers follow. Write the consensus report as instructed.',
      clean(result.synthesisPrompts.systemPrompt),
      clean(result.synthesisPrompts.userPrompt),
    ].filter(Boolean).join('\n\n')
  }
  if (loop?.cancelled) return { stepSequence: sequence, handled: false }
  // The command's agents are this turn's actions, though the root model ran no tool.
  if (loop) loop.commandAgentsRan = true
  const recorded = persistTimelineEvent(COMMAND_RESULT_KIND, {
    role: 'user', content, meta: { threadId: activeThreadId, turnId: activeTurnId, command: command.kind }, turn: activeTurnId,
  })
  history.push({ role: 'user', content, addomHistory: { kind: APPLICATION_NOTICE_KIND, turnId: activeTurnId,
    ...(Number(recorded?.event?.eventId) > 0 ? { sourceEventId: Number(recorded.event.eventId) } : {}) } })
  return { stepSequence: sequence, handled: true }
}
