function createAgentsApi({ invokeVersioned, sendVersioned, subVersioned }) {

  return {
    listRoleTemplates: () => invokeVersioned('agents:list-role-templates'),
    onFanoutConfirmRequest: (cb) => subVersioned('agents:fanout-confirm-request', cb),
    respondFanoutConfirm: (requestId, decision) => sendVersioned('agents:fanout-confirm-response', {
      requestId: String(requestId || ''),
      decision: String(decision || ''),
    }),
  }
}

module.exports = {
  createAgentsApi,
}
