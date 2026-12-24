export function createBaseArgs(overrides = {}) {
  const history = [
    { role: 'system', content: 'You are ADDOM.' },
    { role: 'user', content: 'Continue.' },
  ]
  const captured = {
    sentEvents: [],
    timelineEvents: [],
  }
  const args = {
    captured,
    args: {
      history,
      round: 1,
      rollingUsage: {},
      userMessage: 'Continue.',
      errorDiagnostics: {},
      providerId: 'openai',
      model: 'gpt-5.4',
      activeToolDefinitions: {},
      providerRuntimeSettings: {
        openai: {
          usePreviousResponseId: false,
          useConversationState: false,
          enableBackgroundMode: false,
        },
      },
      activeProjectId: 'project-precall',
      activeThreadId: 'thread-precall',
      activeTurnId: 'turn-precall',
      apiKey: 'sk-test',
      continuityRuntime: {
        async applyBeforeModelCall() {
          return {
            history,
            compaction: null,
          }
        },
      },
      modelContext: { limitTokens: 200_000 },
      loop: { abortController: new AbortController() },
      send: (channel, payload) => {
        captured.sentEvents.push({ channel, payload })
      },
      persistTimelineEvent: (kind, payload) => {
        captured.timelineEvents.push({ kind, payload })
      },
      buildPreCallContinuityInput: () => ({
        preCallOccupancyEstimateTokens: 12_000,
        continuityInput: {
          history,
          round: 1,
          rollingTotalTokens: 0,
          contextOccupancyTokens: 12_000,
          userMessage: 'Continue.',
        },
      }),
      compactHistoryForContextWindow: async () => ({
        compacted: false,
        history,
      }),
      applyCompactionIfNeeded: () => {},
      estimateHistoryTokens: () => 12_000,
      resolveOpenAIThreadContinuation: () => ({
        previousResponseId: '',
        conversationId: '',
        invalidReason: '',
      }),
      pushUniqueRuntimeValue: () => {},
      ...overrides,
    },
  }
  return args
}
