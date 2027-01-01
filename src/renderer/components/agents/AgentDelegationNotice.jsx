import React from 'react'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import { delegationNoticeFacts } from './agent-delegation-notice.mjs'

// One quiet line while agents work under a setting that held them back: the subagent limit they
// reached or the effort that was lowered, and a way to change it for the next request.
export default function AgentDelegationNotice({ policy, consumedExtraAgents, onChange }) {
  const { t } = useRendererTranslation(['core'])
  const facts = delegationNoticeFacts({ policy, consumedExtraAgents })
  if (!facts?.limited) return null
  const parts = [
    facts.limitReached
      ? t('core:agentDelegationNotice.subagentsUsed', { used: facts.extraUsed, limit: facts.extraLimit })
      : '',
    facts.effortLowered > 0 ? t('core:agentDelegationNotice.effortLowered', { count: facts.effortLowered }) : '',
  ].filter(Boolean)
  return (
    <p role="status" className="flex min-w-0 flex-wrap items-baseline gap-x-1 text-[11px] text-text-tertiary" data-ui="agent-delegation-notice">
      <span className="min-w-0">{parts.join(' · ')}</span>
      {onChange ? <>
        <span aria-hidden="true">·</span>
        <button type="button" onClick={onChange} data-ui="agent-delegation-notice-change"
          title={t('core:agentDelegationNotice.changeHint')}
          className="rounded underline-offset-2 hover:text-text-secondary hover:underline">
          {t('core:agentDelegationNotice.change')}
        </button>
      </> : null}
    </p>
  )
}
