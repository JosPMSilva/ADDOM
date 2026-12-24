import {
  cloneContractInput, deepFreeze, validateEnum, validateInteger,
  validateInternalId, validateSchemaVersion,
} from './agent-contract-utils.mjs'

// Who works under a run's delegation grant: each helper's branch, nesting depth and how it was
// admitted. Subagents per task counts the extra admissions; a follow-up or retry reuses its row.
const ADMISSION_KINDS = ['initial', 'extra']
const STATUSES = ['live', 'finished']

function participant(record, id) {
  validateInternalId(id, 'participantId')
  const found = record.participants.find(row => row.participantId === id)
  if (!found) throw new TypeError('run participant is not admitted')
  return found
}

export function validateAgentRunParticipants(input) {
  const record = cloneContractInput(input, 'run participants')
  validateSchemaVersion(record.schemaVersion)
  validateInternalId(record.runId, 'runId')
  validateInteger(record.revision, 'revision', { min: 1 })
  if (!Array.isArray(record.participants)) throw new TypeError('run participants must be an array')
  const ids = new Set()
  for (const row of record.participants) {
    validateInternalId(row.participantId, 'participantId')
    if (ids.has(row.participantId)) throw new TypeError('duplicate run participant')
    ids.add(row.participantId)
    validateEnum(row.admissionKind, 'participant.admissionKind', ADMISSION_KINDS)
    validateInternalId(row.branchTaskId, 'participant.branchTaskId')
    validateInteger(row.logicalDepth, 'participant.logicalDepth', { min: 1 })
    validateEnum(row.status, 'participant.status', STATUSES)
  }
  return deepFreeze(record)
}

export function createAgentRunParticipants({ runId }) {
  return validateAgentRunParticipants({ schemaVersion: 1, runId, revision: 1, participants: [] })
}

export function countExtraParticipants(record) {
  return record.participants.filter(row => row.admissionKind === 'extra').length
}

/** Pure step: callers persist the returned record atomically with the admission. */
export function applyAgentRunParticipantsCommand(input, command) {
  const original = validateAgentRunParticipants(input)
  const record = cloneContractInput(original, 'run participants')
  switch (command.type) {
    case 'admit': {
      validateInternalId(command.participantId, 'participantId')
      if (record.participants.some(row => row.participantId === command.participantId)) {
        throw new TypeError('run participant already admitted')
      }
      record.participants.push({
        participantId: command.participantId,
        admissionKind: validateEnum(command.admissionKind, 'admissionKind', ADMISSION_KINDS),
        branchTaskId: validateInternalId(command.branchTaskId, 'branchTaskId'),
        logicalDepth: validateInteger(command.logicalDepth ?? 1, 'logicalDepth', { min: 1 }),
        status: 'live',
      })
      break
    }
    case 'resume': participant(record, command.participantId).status = 'live'; break
    case 'finish': participant(record, command.participantId).status = 'finished'; break
    default: throw new TypeError('unknown run participants command')
  }
  if (JSON.stringify(record) !== JSON.stringify(original)) record.revision += 1
  return validateAgentRunParticipants(record)
}
