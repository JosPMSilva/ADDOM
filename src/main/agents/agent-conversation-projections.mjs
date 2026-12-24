export function projectConversation(value) {
  return {
    schemaVersion: 1,
    id: value.id,
    ...(value.shortId ? { shortId: value.shortId } : {}),
    projectId: value.projectId,
    rootThreadId: value.rootThreadId,
    parentConversationId: value.parentConversationId,
    creatorTurnId: value.creatorTurnId,
    ownerKind: value.ownerKind,
    ownerId: value.ownerId,
    createdByKind: value.createdByKind,
    createdById: value.createdById,
    roleId: value.roleId,
    providerRoute: { ...value.providerRoute },
    scope: value.scope,
    status: value.status,
    createdAt: value.createdAt,
    updatedAt: value.updatedAt,
  }
}

export function projectTurn(value) {
  return {
    schemaVersion: 1,
    id: value.id,
    conversationId: value.conversationId,
    sequence: value.sequence,
    authorKind: value.authorKind,
    authorId: value.authorId,
    sourceTurnId: value.sourceTurnId,
    requestedAction: value.requestedAction,
    status: value.status,
    finalMessageId: value.finalMessageId,
    createdAt: value.createdAt,
    startedAt: value.startedAt,
    finishedAt: value.finishedAt,
  }
}

export function projectMessage(value) {
  return {
    schemaVersion: 1,
    id: value.id,
    conversationId: value.conversationId,
    turnId: value.turnId,
    sequence: value.sequence,
    kind: value.kind,
    authorKind: value.authorKind,
    authorId: value.authorId,
    sourceConversationId: value.sourceConversationId,
    sourceTurnId: value.sourceTurnId,
    contentParts: value.contentParts.map((part) => ({ ...part })),
    createdAt: value.createdAt,
  }
}

export function projectMailbox(value) {
  return {
    schemaVersion: 1,
    id: value.id,
    messageId: value.messageId,
    conversationId: value.conversationId,
    targetTurnId: value.targetTurnId,
    authorKind: value.authorKind,
    authorId: value.authorId,
    enqueueSequence: value.enqueueSequence,
    deliveryState: value.deliveryState,
    deliveryAttempts: value.deliveryAttempts,
    createdAt: value.createdAt,
    deliveredAt: value.deliveredAt,
  }
}
