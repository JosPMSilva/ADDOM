import React from 'react'
import { useSettingsTranslator } from './settings-panel-ui-utils.mjs'
import AgentStepSlider from './AgentStepSlider.jsx'
import FieldRow from '../ui/FieldRow.jsx'
import { SETTINGS_SELECT } from './settings-controls.mjs'
import { normalizeLocalModelLimits } from '../../../common/agents/agent-local-models.mjs'

// 0 is "No limit" on the slider and "Only the total" in Advanced.
const TOTAL_STOPS = Object.freeze([1, 2, 3, 4, 6, 8, 0])
const SPLIT_OPTIONS = Object.freeze([0, 1, 2, 3, 4, 6, 8])

/** Main Agents page row; shown only while a local provider is set up. */
export function LocalModelsRow({ limits, disabled = false, onChange }) {
  const t = useSettingsTranslator(['settings', 'core'])
  const current = normalizeLocalModelLimits(limits)
  return (
    <AgentStepSlider
      dataUi="agent-local-models"
      label={t('settings:blocks.moaAgents.runtime.localModels.label', { defaultValue: 'Local models at once' })}
      description={t('settings:blocks.moaAgents.runtime.localModels.description', {
        defaultValue: 'Ollama and LM Studio agents, plus a local chat reply. Others wait their turn so your computer stays responsive.',
      })}
      stops={TOTAL_STOPS}
      value={current.total}
      formatStop={(stop) => (stop === 0
        ? t('settings:blocks.moaAgents.runtime.localModels.noLimit', { defaultValue: 'No limit' })
        : String(stop))}
      disabled={disabled}
      onCommit={(total) => onChange({ ...current, total })}
    />
  )
}

function SplitSelect({ field, label, current, disabled, onChange }) {
  const t = useSettingsTranslator(['settings', 'core'])
  return (
    <div className="contents" data-ui={`agent-local-${field}`}>
      <FieldRow label={label} className="pl-5">
        <select
          value={current[field]}
          disabled={disabled}
          aria-label={label}
          onChange={(event) => onChange({ ...current, [field]: Number(event.target.value) })}
          className={SETTINGS_SELECT}
        >
          {SPLIT_OPTIONS.map((value) => (
            <option key={value} value={value}>
              {value === 0
                ? t('settings:blocks.moaAgents.runtime.localModels.onlyTotal', { defaultValue: 'Only the total' })
                : value}
            </option>
          ))}
        </select>
      </FieldRow>
    </div>
  )
}

/** Advanced: separate local caps for agents and for subagents, inside the total. */
export function LocalModelsAdvanced({ limits, subagentsOn, disabled = false, onChange }) {
  const t = useSettingsTranslator(['settings', 'core'])
  const current = normalizeLocalModelLimits(limits)
  const total = t('settings:blocks.moaAgents.runtime.localModels.label', { defaultValue: 'Local models at once' })
  return (
    <>
      <p className="border-t border-divider py-3 pl-5 text-[12px] text-text-muted" data-ui="agent-local-split-hint">
        {t('settings:blocks.moaAgents.runtime.localModels.splitHint', { defaultValue: 'These only split “{{total}}”; they never add to it.', total })}
      </p>
      <SplitSelect
        field="agents"
        label={t('settings:blocks.moaAgents.runtime.localModels.agents', { defaultValue: 'Of these, agents' })}
        current={current}
        disabled={disabled}
        onChange={onChange}
      />
      {subagentsOn ? (
        <SplitSelect
          field="subagents"
          label={t('settings:blocks.moaAgents.runtime.localModels.subagents', { defaultValue: 'Of these, subagents' })}
          current={current}
          disabled={disabled}
          onChange={onChange}
        />
      ) : null}
    </>
  )
}
