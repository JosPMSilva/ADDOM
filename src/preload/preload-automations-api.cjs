function createAutomationsApi({ invokeVersioned, subVersioned }) {
  return {
    list: () => invokeVersioned('automations:list', {}),
    runs: (id, before = 0) => invokeVersioned('automations:runs', { id, before }),
    save: ({ id = '', value }) => invokeVersioned('automations:save', { id, value }),
    editProposal: (id, value) => invokeVersioned('automations:edit-proposal', { id, value }),
    pause: (id) => invokeVersioned('automations:pause', { id }),
    resume: (id) => invokeVersioned('automations:resume', { id }),
    runNow: (id) => invokeVersioned('automations:run-now', { id }),
    stop: (id) => invokeVersioned('automations:stop', { id }),
    delete: (id) => invokeVersioned('automations:delete', { id }),
    opened: ({ threadId = '', runId = '', automationId = '' }) => invokeVersioned('automations:opened', { threadId, runId, automationId }),
    onChanged: (cb) => subVersioned('automations:changed', cb),
    onEnded: (cb) => subVersioned('automations:ended', cb),
  }
}

module.exports = { createAutomationsApi }
