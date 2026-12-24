import React from 'react'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import { subagentStepLabel } from '../delegation-approval-view.mjs'
import { delegationNoticeFacts } from './agent-delegation-notice.mjs'

// One quiet line while agents work for this request: how many, the
// subagent step they were given (left out when off, since it would read as if these agents were
// off), and a way to change the setting
// for the next request. It never asks anything; the cards do that.
export default function AgentDelegationNotice({ policy, consumedExtraAgents, onChange }) {
  const { t } = useRendererTranslation(['core'])
  const facts = delegationNoticeFacts({ policy, consumedExtraAgents })
  if (!facts) return null
  const parts = [
    t('core:agentDelegationNotice.delegating', { count: facts.requested }),
    facts.extraUsed > 0 && facts.extraLimit > 0
      ? t('core:agentDelegationNotice.subagentsUsed', { used: facts.extraUsed, limit: facts.extraLimit })
      : facts.step === 'off' ? '' : t('core:agentDelegationNotice.subagents', { step: subagentStepLabel(facts.step, t) }),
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
