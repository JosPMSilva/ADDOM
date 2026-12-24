import { LOCAL_MODEL_WAIT_REASONS } from '../../../common/agents/agent-local-models.mjs'

export function localModelWaitLabel(node, t) {
  if (!['queued', 'waiting'].includes(node?.status) || !LOCAL_MODEL_WAIT_REASONS.includes(node.localModelWaitReason)) return ''
  return t('core:agentNavigator.waitingLocalModel', { defaultValue: 'Waiting for a free local model' })
}
