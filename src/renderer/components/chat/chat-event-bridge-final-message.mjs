export function finalMessageMetaFromPayload(payload = {}, threadId = '') {
  return {
    phase: payload.phase,
    questionUser: payload.questionUser,
    threadId,
    providerId: payload.providerId,
    model: payload.model,
    authMethod: payload.authMethod,
    transportMode: payload.transportMode,
    finalDocument: payload.finalDocument,
    sourceEventId: payload.sourceEventId,
    providerHistoryParts: Array.isArray(payload.providerHistoryParts) ? payload.providerHistoryParts : undefined,
    generatedArtifacts: Array.isArray(payload.generatedArtifacts) ? payload.generatedArtifacts : undefined,
    declinedActions: payload.declinedActions,
  }
}
