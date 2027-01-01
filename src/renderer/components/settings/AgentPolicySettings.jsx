import React from 'react'
import { AGENT_POLICY_HARD_CEILINGS } from '../../../common/agents/agent-policy-profile.mjs'
import { normalizeAgentSettings } from '../../../common/agents/agent-settings.mjs'
import { SUBAGENT_STEPS } from '../../../common/agents/agent-delegation-grant.mjs'
import { providerHasCredential } from '../../../common/api-clients/provider-credential-state.mjs'
import { useSettingsTranslator } from './settings-panel-ui-utils.mjs'
import FieldRow from '../ui/FieldRow.jsx'
import SettingsSwitch from './SettingsSwitch.jsx'
import SettingsUnitInput from './SettingsUnitInput.jsx'
import { SETTINGS_BUTTON, SETTINGS_SELECT } from './settings-controls.mjs'
import AgentStepSlider from './AgentStepSlider.jsx'
import { LocalModelsAdvanced, LocalModelsRow } from './AgentLocalModelSettings.jsx'
import { isLocalModelProvider } from '../../../common/agents/agent-local-models.mjs'
import { createLatestAgentSettingsSave } from './agent-settings-save.mjs'
import { profileForAgentControls, SUBAGENT_STOP_COUNTS } from './agent-controls-profile.mjs'

// Subagent depth is not here: the Subagents per task setting decides it (saved
// maxDepth is kept as is and applies only to runs without a delegation grant).
// Agents at once controls concurrency; token usage is reported without an unproven cap.
// Run time has no limit unless agents.max_duration_ms is set in advanced.toml.
const LIMIT_ROWS = Object.freeze([
  { field: 'maxDescendants', label: 'Agents per request', unit: 'agents', min: 1 },
  { field: 'maxCostUsd', label: 'Cost limit per turn', unit: 'usd', min: 0, step: 0.01 },
])

// Stops for the Agents at once slider, up to the hard ceiling.
const LIVE_AGENT_STOPS = Object.freeze([1, 2, 3, 4, 6, 8, 12, 16, 24, 32, 48, AGENT_POLICY_HARD_CEILINGS.maxLiveAgents])
// Subagents per task. Off is the switch, so the slider starts at +1.
const SUBAGENT_STOPS = Object.freeze(SUBAGENT_STEPS.filter((step) => step !== 'off'))
const DEFAULT_SUBAGENT_STEP = 'plus_2'

// A row that only applies while the switch above it is on sits indented under that switch.
function SwitchRow({ label, description, dataUi, nested = false, checked, disabled, onClick }) {
  return (
    <div data-ui={dataUi} data-nested={nested ? 'true' : undefined} className="contents">
      <FieldRow label={label} description={description} className={nested ? 'pl-5' : ''}>
        <SettingsSwitch checked={checked} disabled={disabled} label={label} onChange={() => onClick?.()} />
      </FieldRow>
    </div>
  )
}

const UNIT_LABELS = Object.freeze({
  agents: 'agents',
  levels: 'levels',
  usd: 'USD',
})

function buildLimitDraft(limits = {}) {
  return Object.fromEntries(LIMIT_ROWS.map(({ field }) => [
    field,
    Number(limits[field]),
  ]))
}

function buildLimitsFromDraft(draft = {}) {
  return Object.fromEntries(LIMIT_ROWS.map(({ field }) => [
    field,
    Number(draft[field]),
  ]))
}

function isDraftValid(limitDraft, capDraft, fanoutThresholdDraft) {
  const limitsValid = LIMIT_ROWS.every(({ field, min }) => {
    const value = Number(limitDraft[field])
    return String(limitDraft[field]).trim() !== '' && Number.isFinite(value) && value >= min
  })
  const threshold = Number(fanoutThresholdDraft)
  return limitsValid
    && String(fanoutThresholdDraft).trim() !== ''
    && Number.isFinite(threshold)
    && threshold >= 1
    && threshold <= AGENT_POLICY_HARD_CEILINGS.maxDescendants
    && Object.values(capDraft).every((value) => (
    String(value).trim() !== '' && Number.isFinite(Number(value)) && Number(value) >= 1
    ))
}

export default function AgentPolicySettings({
  agentSettings,
  setAgentSettings,
  providers = [],
}) {
  const t = useSettingsTranslator(['settings', 'core'])
  const settings = React.useMemo(() => normalizeAgentSettings(agentSettings), [agentSettings])
  const [advancedOpen, setAdvancedOpen] = React.useState(false)
  const [limitDraft, setLimitDraft] = React.useState(() => buildLimitDraft(settings.limits))
  const [fanoutThresholdDraft, setFanoutThresholdDraft] = React.useState(
    () => settings.fanoutConfirmationThreshold,
  )
  const [capDraft, setCapDraft] = React.useState(() => ({ ...settings.providerConcurrencyCaps }))
  const [runLimits, setRunLimits] = React.useState(null)
  const lastSubagentStepRef = React.useRef(settings.subagentStep === 'off' ? DEFAULT_SUBAGENT_STEP : settings.subagentStep)
  const [dirty, setDirty] = React.useState(false)
  const [saveState, setSaveState] = React.useState('idle')
  const unitLabel = (unit) => t(`settings:blocks.moaAgents.runtime.units.${unit}`, { defaultValue: UNIT_LABELS[unit] || unit })

  React.useEffect(() => {
    let cancelled = false
    const api = typeof window !== 'undefined' ? window.addom?.settings : null
    if (typeof api?.get !== 'function') return undefined
    Promise.resolve(api.get()).then((current) => {
      if (cancelled || !current?.moaPolicy) return
      setRunLimits(current.moaPolicy)
    }).catch(() => {})
    return () => { cancelled = true }
  }, [])

  React.useEffect(() => {
    if (dirty) return
    setLimitDraft(buildLimitDraft(settings.limits))
    setFanoutThresholdDraft(settings.fanoutConfirmationThreshold)
    setCapDraft({ ...settings.providerConcurrencyCaps })
  }, [dirty, settings])

  const [saveLatest] = React.useState(createLatestAgentSettingsSave)
  const persistAgentSettings = React.useCallback((next, previous = settings) => saveLatest({
    next: normalizeAgentSettings(next),
    previous,
    apply: setAgentSettings,
    write: (agentSettings) => window.addom.settings.set({ agentSettings }),
    onState: setSaveState,
  }), [saveLatest, setAgentSettings, settings])

  const handleToggle = React.useCallback(() => {
    persistAgentSettings({ ...settings, enabled: !settings.enabled })
  }, [persistAgentSettings, settings])

  const handleAskBeforeToggle = React.useCallback(() => {
    persistAgentSettings({ ...settings, askBeforeDelegating: !settings.askBeforeDelegating })
  }, [persistAgentSettings, settings])

  const handleLiveAgentsCommit = React.useCallback((maxLiveAgents) => {
    persistAgentSettings({
      ...settings,
      defaultProfile: profileForAgentControls(maxLiveAgents, settings.subagentStep),
      limits: { ...settings.limits, maxLiveAgents },
    })
  }, [persistAgentSettings, settings])

  const subagentsOn = settings.subagentStep !== 'off'
  const handleAutomationsToggle = React.useCallback(() => {
    persistAgentSettings({ ...settings, setAutomations: !settings.setAutomations })
  }, [persistAgentSettings, settings])

  const handleSubagentsToggle = React.useCallback(() => {
    if (subagentsOn) lastSubagentStepRef.current = settings.subagentStep
    const subagentStep = subagentsOn ? 'off' : lastSubagentStepRef.current
    persistAgentSettings({
      ...settings,
      subagentStep,
      defaultProfile: profileForAgentControls(settings.limits.maxLiveAgents, subagentStep),
    })
  }, [persistAgentSettings, settings, subagentsOn])

  const handleSubagentStepCommit = React.useCallback((subagentStep) => {
    lastSubagentStepRef.current = subagentStep
    persistAgentSettings({
      ...settings,
      subagentStep,
      defaultProfile: profileForAgentControls(settings.limits.maxLiveAgents, subagentStep),
    })
  }, [persistAgentSettings, settings])

  const configuredProviders = React.useMemo(() => (
    (Array.isArray(providers) ? providers : [])
      .filter((provider) => providerHasCredential(provider))
      .map((provider) => ({
        id: String(provider.id || '').trim().toLowerCase(),
        name: String(provider.name || provider.id || '').trim(),
      }))
      .filter((provider) => provider.id)
  ), [providers])
  // Local providers need no key, so "set up" means ADDOM found one running. The cap applies either way.
  const localProviderSetUp = (Array.isArray(providers) ? providers : [])
    .some((provider) => isLocalModelProvider(provider?.id) && provider?.localAvailable === true)
  const handleLocalModelsChange = React.useCallback((localModels) => {
    persistAgentSettings({ ...settings, localModels })
  }, [persistAgentSettings, settings])

  const providerNames = React.useMemo(() => new Map(
    configuredProviders.map((provider) => [provider.id, provider.name]),
  ), [configuredProviders])
  const availableProviders = configuredProviders.filter(({ id }) => !(id in capDraft))
  const runLimitsAvailable = !!runLimits
    && typeof window !== 'undefined'
    && typeof window.addom?.settings?.setMoaAgentLimits === 'function'
  const draftValid = isDraftValid(limitDraft, capDraft, fanoutThresholdDraft)
  const writeAccessEnabled = runLimits?.agentWriteAccessEnabled !== false

  const handleWriteAccessToggle = React.useCallback(async () => {
    if (!runLimitsAvailable) return
    setSaveState('saving')
    try {
      const saved = await window.addom.settings.setMoaAgentLimits({ agentWriteAccessEnabled: !writeAccessEnabled })
      setRunLimits((current) => ({ ...current, ...saved }))
      setSaveState('saved')
    } catch {
      setSaveState('error')
    }
  }, [runLimitsAvailable, writeAccessEnabled])

  const handleAdvancedSave = React.useCallback(async () => {
    if (!draftValid) return
    const saved = await persistAgentSettings({
      ...settings,
      fanoutConfirmationThreshold: Number(fanoutThresholdDraft),
      limits: { ...settings.limits, ...buildLimitsFromDraft(limitDraft) },
      providerConcurrencyCaps: capDraft,
    })
    if (saved) setDirty(false)
  }, [capDraft, draftValid, fanoutThresholdDraft, limitDraft, persistAgentSettings, settings])

  const handleDiscard = React.useCallback(() => {
    setLimitDraft(buildLimitDraft(settings.limits))
    setFanoutThresholdDraft(settings.fanoutConfirmationThreshold)
    setCapDraft({ ...settings.providerConcurrencyCaps })
    setDirty(false)
    setSaveState('idle')
  }, [settings])

  return (
    <section className="contents" data-ui="agent-policy-settings">
      <SwitchRow
        label={t('settings:blocks.moaAgents.runtime.delegation', { defaultValue: 'Agent delegation' })}
        description={settings.enabled
          ? t('settings:blocks.moaAgents.runtime.delegationEnabled', { defaultValue: 'The assistant can hand tasks to agents.' })
          : t('settings:blocks.moaAgents.runtime.delegationDisabled', { defaultValue: 'Roles stay available to configure while delegation is off.' })}
        checked={settings.enabled}
        disabled={saveState === 'saving'}
        onClick={handleToggle}
      />

      {settings.enabled ? (
        <SwitchRow
          dataUi="agent-ask-before-delegating"
          nested
          label={t('settings:blocks.moaAgents.runtime.askBeforeDelegating', { defaultValue: 'Ask before delegating' })}
          description={t('settings:blocks.moaAgents.runtime.askBeforeDelegatingDescription', {
            defaultValue: 'The assistant asks you before it starts any agents.',
          })}
          checked={settings.askBeforeDelegating}
          disabled={saveState === 'saving'}
          onClick={handleAskBeforeToggle}
        />
      ) : null}

      {runLimitsAvailable ? (
        <SwitchRow
          dataUi="agent-write-access"
          label={t('settings:blocks.moaAgents.runtime.writeAccess', { defaultValue: 'Agents can change files' })}
          description={t('settings:blocks.moaAgents.runtime.writeAccessDescription', {
            defaultValue: 'The assistant decides which tasks may change files and reviews agent changes before applying them.',
          })}
          checked={writeAccessEnabled}
          disabled={saveState === 'saving'}
          onClick={handleWriteAccessToggle}
        />
      ) : null}

      <AgentStepSlider
        dataUi="agent-live-agents"
        label={t('settings:blocks.moaAgents.runtime.liveAgents', { defaultValue: 'Agents at once' })}
        description={t('settings:blocks.moaAgents.runtime.liveAgentsDescription', {
          defaultValue: 'How many agents can work at the same time, subagents included.',
        })}
        stops={LIVE_AGENT_STOPS}
        value={settings.limits.maxLiveAgents}
        disabled={saveState === 'saving'}
        onCommit={handleLiveAgentsCommit}
      />

      <SwitchRow
        dataUi="agent-subagents-enabled"
        label={t('settings:blocks.moaAgents.runtime.subagentsEnabled', { defaultValue: 'Agents can start subagents' })}
        description={t('settings:blocks.moaAgents.runtime.subagentsEnabledDescription', {
          defaultValue: 'Agents can hand parts of their work to subagents.',
        })}
        checked={subagentsOn}
        disabled={saveState === 'saving'}
        onClick={handleSubagentsToggle}
      />

      {subagentsOn ? (
        <AgentStepSlider
          dataUi="agent-subagent-step"
          nested
          label={t('settings:blocks.moaAgents.runtime.subagentStep', { defaultValue: 'Subagents per task' })}
          description={t('settings:blocks.moaAgents.runtime.subagentStepDescription', {
            defaultValue: 'How many subagents your agents can start for one task.',
          })}
          stops={SUBAGENT_STOPS}
          value={settings.subagentStep}
          formatStop={(step) => SUBAGENT_STOP_COUNTS[step]
            ?? t(`settings:blocks.moaAgents.runtime.subagentSteps.${step}`, { defaultValue: 'Very high' })}
          disabled={saveState === 'saving'}
          onCommit={handleSubagentStepCommit}
        />
      ) : null}

      <SwitchRow
        dataUi="agent-set-automations"
        label={t('settings:blocks.moaAgents.runtime.setAutomations', { defaultValue: 'Agents can set automations' })}
        description={t('settings:blocks.moaAgents.runtime.setAutomationsDescription', {
          defaultValue: 'When you ask for something later or repeatedly, agents can propose an automation, and you confirm each one. Turning this off pauses the ones they set.',
        })}
        checked={settings.setAutomations}
        disabled={saveState === 'saving'}
        onClick={handleAutomationsToggle}
      />

      {localProviderSetUp ? (
        <LocalModelsRow limits={settings.localModels} disabled={saveState === 'saving'} onChange={handleLocalModelsChange} />
      ) : null}

      <div data-ui="agent-policy-advanced">
        <button
          type="button"
          aria-expanded={advancedOpen}
          onClick={() => setAdvancedOpen((open) => !open)}
          className="flex min-h-[3.25rem] w-full items-center justify-between gap-4 border-t border-divider py-3 text-left"
        >
          <span>
            <span className="block text-[13px] font-medium text-text-primary">
              {t('settings:blocks.moaAgents.runtime.advanced', { defaultValue: 'Advanced limits' })}
            </span>
          </span>
          <span aria-hidden="true" className="settings-chevron mr-2" data-dir={advancedOpen ? 'up' : 'down'} />
        </button>

        {advancedOpen ? (
          <div data-ui="agent-policy-advanced-body">
            {localProviderSetUp ? (
              <LocalModelsAdvanced
                limits={settings.localModels}
                subagentsOn={subagentsOn}
                disabled={saveState === 'saving'}
                onChange={handleLocalModelsChange}
              />
            ) : null}
            <FieldRow
              className="pl-5"
              label={t('settings:blocks.moaAgents.runtime.fanoutConfirmationThreshold', {
                defaultValue: 'Ask before launching more than',
              })}
            >
              <SettingsUnitInput
                min="1"
                max={AGENT_POLICY_HARD_CEILINGS.maxDescendants}
                value={fanoutThresholdDraft}
                unit={t('settings:blocks.moaAgents.runtime.agentsUnit', { defaultValue: 'agents' })}
                onChange={(event) => {
                  setFanoutThresholdDraft(event.target.value)
                  setDirty(true)
                  setSaveState('idle')
                }}
              />
            </FieldRow>
            {LIMIT_ROWS.map(({ field, label, unit, min, step = 1 }) => (
              <FieldRow
                key={field}
                className="pl-5"
                label={t(`settings:blocks.moaAgents.runtime.limits.${field}`, { defaultValue: label })}
                description={field === 'maxDescendants'
                  ? t('settings:blocks.moaAgents.runtime.agentsPerRequestDescription', { defaultValue: 'How many agents the assistant can ask for in one request. Extra subagents can add more.' })
                  : null}
              >
                <SettingsUnitInput
                  min={min}
                  step={step}
                  value={limitDraft[field]}
                  unit={unitLabel(unit)}
                  onChange={(event) => {
                    setLimitDraft((current) => ({ ...current, [field]: event.target.value }))
                    setDirty(true)
                    setSaveState('idle')
                  }}
                />
              </FieldRow>
            ))}
            {Object.entries(capDraft).map(([providerId, value]) => (
              <FieldRow
                key={providerId}
                className="pl-5"
                label={providerNames.get(providerId) || providerId}
                description={t('settings:blocks.moaAgents.runtime.providerOverrideDescription', { defaultValue: 'Agents at once for this provider.' })}
              >
                <SettingsUnitInput
                  min="1"
                  value={value}
                  unit={unitLabel('agents')}
                  aria-label={`${providerNames.get(providerId) || providerId} concurrency`}
                  onChange={(event) => {
                    setCapDraft((current) => ({ ...current, [providerId]: event.target.value }))
                    setDirty(true)
                    setSaveState('idle')
                  }}
                />
                <button
                  type="button"
                  onClick={() => {
                    setCapDraft((current) => {
                      const next = { ...current }
                      delete next[providerId]
                      return next
                    })
                    setDirty(true)
                    setSaveState('idle')
                  }}
                  className={SETTINGS_BUTTON}
                >
                  {t('settings:blocks.moaAgents.runtime.removeOverride', { defaultValue: 'Remove' })}
                </button>
              </FieldRow>
            ))}
            <FieldRow
              className="pl-5"
              label={t('settings:blocks.moaAgents.runtime.providerOverrides', { defaultValue: 'Provider overrides' })}
              description={Object.keys(capDraft).length === 0
                ? t('settings:blocks.moaAgents.runtime.noProviderOverrides', { defaultValue: 'No provider-specific limits.' })
                : null}
            >
              {availableProviders.length > 0 ? (
                <select
                  value=""
                  onChange={(event) => {
                    const providerId = event.target.value
                    if (!providerId) return
                    setCapDraft((current) => ({ ...current, [providerId]: settings.limits.maxLiveAgents }))
                    setDirty(true)
                    setSaveState('idle')
                  }}
                  className={SETTINGS_SELECT}
                >
                  <option value="">
                    {t('settings:blocks.moaAgents.runtime.addOverrideShort', { defaultValue: 'Add…' })}
                  </option>
                  {availableProviders.map((provider) => (
                    <option key={provider.id} value={provider.id}>{provider.name}</option>
                  ))}
                </select>
              ) : null}
            </FieldRow>

            {/* "Agents can change files" already says this when it is shown. */}
            {runLimitsAvailable ? null : (
              <p className="border-t border-divider py-3 pl-5 text-[12px] leading-[1.125rem] text-text-muted">
                {t('settings:blocks.moaAgents.runtime.isolationDescription', {
                  defaultValue: 'Agent file changes are kept apart until the assistant reviews and applies them.',
                })}
              </p>
            )}

            {dirty ? (
              <div className="flex items-center justify-end gap-2 border-t border-divider py-3">
                <button type="button" onClick={handleDiscard} className={SETTINGS_BUTTON}>
                  {t('settings:blocks.moaAgents.runtime.discard', { defaultValue: 'Discard' })}
                </button>
                <button
                  type="button"
                  onClick={handleAdvancedSave}
                  disabled={!draftValid || saveState === 'saving'}
                  className="inline-flex h-7 items-center rounded-md bg-primary-fill px-2.5 text-[13px] font-medium text-on-primary hover:bg-primary-fill-hover disabled:opacity-50"
                >
                  {saveState === 'saving'
                    ? t('core:common.saving', { defaultValue: 'Saving…' })
                    : t('settings:blocks.moaAgents.runtime.saveChanges', { defaultValue: 'Save changes' })}
                </button>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      {saveState === 'error' ? (
        <p role="status" className="pb-3 text-[12px] text-danger-soft">
          {t('core:common.saveFailed', { defaultValue: 'Could not save' })}
        </p>
      ) : null}
    </section>
  )
}
