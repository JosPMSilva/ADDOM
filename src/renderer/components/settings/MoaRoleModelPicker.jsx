import React from 'react'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import { resolveModelToolWarning } from '../chat/provider-model-selector-view-model.mjs'
import { buildRoleModelOptions } from './moa-role-model-options.mjs'
import { useHasObservedToolUse } from '../../store/chat/observed-tool-models.mjs'
import FieldRow from '../ui/FieldRow.jsx'
import { SETTINGS_INPUT, SETTINGS_SELECT } from './settings-controls.mjs'

// layout="row" draws a settings row (the role editor), with leading/trailing controls beside the
// model list; the default stacks label and fields.
export default function MoaRoleModelPicker({ id, provider, models = [], value = '', onChange, customInputEnabled = false, layout = 'stack', rowLabel = null, leading = null, trailing = null, status = null }) {
  const { t } = useRendererTranslation(['core', 'settings'])
  const [search, setSearch] = React.useState('')
  const allOptions = buildRoleModelOptions(models, value)
  const options = buildRoleModelOptions(models, value, search)
  const matchingOptions = buildRoleModelOptions(allOptions, '', search)
  const toolUseObserved = useHasObservedToolUse(provider?.id, value)
  const warning = resolveModelToolWarning(provider, value, 'execute', { toolUseObserved })
  const row = layout === 'row'
  const inputClass = row
    ? `${SETTINGS_INPUT} w-64`
    : 'w-full rounded-md border border-surface-border bg-surface px-3 py-2 text-[13px] text-text-primary outline-none transition-colors placeholder-text-muted/60 hover:border-border-hover focus:border-accent/50 focus:ring-1 focus:ring-accent/20'
  const selectClass = row ? SETTINGS_SELECT : 'settings-select settings-select-boxed'
  const modelIdLabel = t('core:agentFailureNotice.modelId', { defaultValue: 'Model ID from this provider' })
  const label = t('core:chat.roleConfirmation.model', { defaultValue: 'Model' })

  const searchField = allOptions.length > 20 ? <input
    type="search" value={search} onChange={(event) => setSearch(event.target.value)}
    aria-label={t('settings:blocks.moaAgents.roles.searchModels', { defaultValue: 'Search models…' })}
    placeholder={t('settings:blocks.moaAgents.roles.searchModels', { defaultValue: 'Search models…' })}
    aria-controls={id} className={row ? `${SETTINGS_INPUT} w-40` : inputClass}
  /> : null
  const picker = allOptions.length > 0 ? <select id={id} value={value} onChange={(event) => onChange(event.target.value)} className={selectClass}>
    <option value="">{t('core:chat.roleConfirmation.selectModel', { defaultValue: 'Select model...' })}</option>
    {[...new Set(options.map((model) => model.group || ''))].map((group) => <optgroup key={group} label={group || label}>
      {options.filter((model) => (model.group || '') === group).map((model) => <option key={model.id} value={model.id}>{model.label || model.id}</option>)}
    </optgroup>)}
  </select> : <input id={id} type="text" placeholder={modelIdLabel} value={value} onChange={(event) => onChange(event.target.value)} className={inputClass} />
  const customField = customInputEnabled && allOptions.length > 0 ? <input
    type="text" value={value} onChange={(event) => onChange(event.target.value)} className={inputClass}
    aria-label={modelIdLabel}
    placeholder={t('settings:blocks.moaAgents.roles.openRouterRoutePlaceholder', { defaultValue: 'Or enter a custom OpenRouter route ID' })}
  /> : null
  const noMatches = search && matchingOptions.length === 0
    ? t('settings:blocks.moaAgents.roles.noModelMatches', { defaultValue: 'No models match your search.' })
    : null
  const warningText = warning === 'toolsUnavailable'
    ? t('core:contextSafety.toolsUnavailable', { defaultValue: 'This model cannot use project tools. Execute will answer from the conversation only.' })
    : warning
      ? t('core:contextSafety.toolsUnverified', { defaultValue: 'Tool support is unverified for this model. Execute may answer without reading files.' })
      : null

  if (row) {
    const rowStatus = warningText || noMatches
      ? <span className={warningText ? 'text-warning-soft' : undefined} role="status">{warningText || noMatches}</span>
      : status
    return (
      <FieldRow htmlFor={id} label={rowLabel || label} status={rowStatus}>
        <div className="flex flex-col items-end gap-2">
          <div className="flex flex-wrap items-center justify-end gap-1">{leading}{searchField}{picker}{trailing}</div>
          {customField}
        </div>
      </FieldRow>
    )
  }

  return <>
    <label htmlFor={id} className="text-xs text-text-secondary">{label}</label>
    {searchField}
    {picker}
    {noMatches && <p role="status" className="text-xs text-text-tertiary">{noMatches}</p>}
    {customField}
    {warningText && <p className="text-xs text-warning-soft" role="status">{warningText}</p>}
  </>
}
