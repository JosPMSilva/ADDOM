// A message the assistant, a parent agent or ADDOM wrote to this agent must not look like something
// the user typed. Only the user's own follow-ups keep the user bubble; the rest read as a labelled
// brief. Records written before the sender kind was kept say "orchestrator" for a helper's brief
// too; one whose author is this agent's helper parent is that helper's, since the assistant (the
// root) is never in the ancestry.
export function agentAuthorLabel(message, { parentLabel = '', parentNodeId = '', t }) {
  const recorded = String(message?.authorKind || '')
  const fromParentAgent = recorded === 'orchestrator' && parentNodeId && String(message?.authorId || '') === parentNodeId
  const kind = fromParentAgent ? 'agent' : recorded
  if (kind === 'user') return ''
  if (kind === 'agent') {
    const name = String(parentLabel || '').trim()
    return name
      ? t('core:agentConversation.author.agentNamed', { defaultValue: 'From {{name}}', name })
      : t('core:agentConversation.author.agent', { defaultValue: 'From its parent agent' })
  }
  if (kind === 'system') return t('core:agentConversation.author.system', { defaultValue: 'From ADDOM' })
  return t('core:agentConversation.author.orchestrator', { defaultValue: 'From the assistant' })
}
