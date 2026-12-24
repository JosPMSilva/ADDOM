import React from 'react'
import MoaRoleModelPicker from './MoaRoleModelPicker.jsx'
import FieldRow from '../ui/FieldRow.jsx'
import SettingsSwitch from './SettingsSwitch.jsx'
import { providerIsUsable } from '../../../common/api-clients/provider-readiness.mjs'
import { useSettingsTranslator } from './settings-panel-ui-utils.mjs'
import { templateLabelFor } from './moa-role-editor.mjs'
import { formatEffortLabel } from '../chat/chat-composer-control-rail-labels.mjs'
import { roleEffortOptions } from './role-effort-options.mjs'
import { SETTINGS_BUTTON, SETTINGS_INPUT, SETTINGS_SELECT } from './settings-controls.mjs'

// The role editor is three settings rows (name, model, file changes) and a footer.
// Provider, model and reasoning effort share the Model row, read left to right.
export default function MoaRoleForm({
  form,
  editingId,
  formError,
  showSystemPrompt,
  setShowSystemPrompt,
  setForm,
  configuredProviders,
  allProviders = [],
  activeFormProvider,
  activeFormModels,
  customModelInputEnabled = false,
  onSave,
  onCancel,
  onDelete,
  allowWriteToggle = true,
  allowSystemPrompt = true,
  embedded = false,
}) {
  const t = useSettingsTranslator(['settings', 'core'])
  const effortOptions = React.useMemo(
    () => roleEffortOptions(activeFormProvider, form.model),
    [activeFormProvider, form.model],
  )
  // A role can keep a provider that is not set up on this device; the list still names it.
  const savedProviderMissing = Boolean(form.providerId) && !configuredProviders.some((p) => p.id === form.providerId)
  const savedProviderName = (allProviders || []).find((p) => p?.id === form.providerId)?.name || form.providerId
  const templateLabel = form.templateLabel ? templateLabelFor(form, t) : ''
  const modelLabel = t('core:chat.roleConfirmation.model', { defaultValue: 'Model' })
  const providerMissingHint = savedProviderMissing
    ? t('settings:blocks.moaAgents.roles.providerNotSetUpHint', { defaultValue: '{{name}} is not set up on this device. Add a key or sign in under Providers to pick from its models.', name: savedProviderName })
    : null

  const providerSelect = (
    <select
      id="agent-role-provider"
      aria-label={t('core:chat.roleConfirmation.provider', { defaultValue: 'Provider' })}
      value={form.providerId}
      onChange={(e) => setForm((f) => ({ ...f, providerId: e.target.value, model: '', reasoningEffort: '' }))}
      className={SETTINGS_SELECT}
    >
      {savedProviderMissing
        ? <option value={form.providerId}>{savedProviderName}</option>
        : <option value="">{t('settings:blocks.moaAgents.roles.providerPlaceholder', { defaultValue: 'Select provider...' })}</option>}
      {configuredProviders.map((p) => (
        <option key={p.id} value={p.id} disabled={!providerIsUsable(p)}>{p.name}{!providerIsUsable(p) ? ` — ${t('core:providerAvailability', { defaultValue: 'Unavailable' })}` : ''}</option>
      ))}
    </select>
  )

  // A saved effort this route does not offer stays visible, marked, so it can be set back to Default.
  const staleEffort = form.reasoningEffort && !effortOptions.includes(form.reasoningEffort) ? form.reasoningEffort : ''
  const effortSelect = effortOptions.length > 0 || staleEffort ? (
    <select
      id="agent-role-effort"
      data-ui="agent-role-effort"
      aria-label={t('settings:blocks.moaAgents.roles.effortLabel', { defaultValue: 'Reasoning effort' })}
      title={t('settings:blocks.moaAgents.roles.effortHintSentence', { defaultValue: 'Used when the assistant does not set one.' })}
      value={form.reasoningEffort || ''}
      onChange={(e) => setForm((f) => ({ ...f, reasoningEffort: e.target.value }))}
      className={SETTINGS_SELECT}
    >
      <option value="">{t('settings:blocks.moaAgents.roles.effortDefault', { defaultValue: 'Default effort' })}</option>
      {effortOptions.map((level) => (
        <option key={level} value={level}>{formatEffortLabel(level, t)}</option>
      ))}
      {staleEffort ? (
        <option value={staleEffort} data-ui="agent-role-effort-unavailable">
          {formatEffortLabel(staleEffort, t)} — {t('core:providerAvailability', { defaultValue: 'Unavailable' })}
        </option>
      ) : null}
    </select>
  ) : null

  return (
    <div className={embedded ? '' : 'mt-3 border-t border-divider pt-3'} data-ui="agent-role-form">
      <div className="[&>*:first-child]:border-t-0">
        <FieldRow
          htmlFor="agent-role-name"
          label={t('core:agentSetup.name', { defaultValue: 'Role name' })}
          status={templateLabel
            ? t('settings:blocks.moaAgents.roles.fromTemplate', { defaultValue: 'From the {{name}} template', name: templateLabel })
            : null}
        >
          <input
            id="agent-role-name"
            type="text"
            placeholder={t('settings:blocks.moaAgents.roles.namePlaceholderShort', { defaultValue: 'e.g. Security Reviewer' })}
            value={form.name}
            onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
            className={`${SETTINGS_INPUT} w-64`}
          />
        </FieldRow>

        {activeFormProvider ? (
          <MoaRoleModelPicker
            key={activeFormProvider.id}
            id="agent-role-model"
            layout="row"
            rowLabel={modelLabel}
            leading={providerSelect}
            trailing={effortSelect}
            provider={activeFormProvider}
            models={activeFormModels}
            value={form.model}
            onChange={(model) => setForm((previous) => ({ ...previous, model, reasoningEffort: '' }))}
            customInputEnabled={customModelInputEnabled}
          />
        ) : (
          // Without a set-up provider there is no model list; the saved model ID can still be typed.
          <FieldRow htmlFor="agent-role-model" label={modelLabel} status={providerMissingHint}>
            <div className="flex flex-wrap items-center justify-end gap-1">
              {providerSelect}
              {form.providerId ? (
                <input
                  id="agent-role-model"
                  type="text"
                  data-ui="agent-role-saved-model"
                  placeholder={t('core:agentFailureNotice.modelId', { defaultValue: 'Model ID from this provider' })}
                  value={form.model}
                  onChange={(e) => setForm((f) => ({ ...f, model: e.target.value, reasoningEffort: '' }))}
                  className={`${SETTINGS_INPUT} w-44`}
                />
              ) : null}
            </div>
          </FieldRow>
        )}

        {allowWriteToggle ? (
          <FieldRow
            label={t('settings:blocks.moaAgents.roles.canWriteFiles', { defaultValue: 'Can change files' })}
            description={t('settings:blocks.moaAgents.roles.canWriteFilesDescription', { defaultValue: 'Its changes are reviewed before they reach your project.' })}
          >
            <SettingsSwitch
              checked={form.canWriteFiles}
              label={t('settings:blocks.moaAgents.roles.canWriteFiles', { defaultValue: 'Can change files' })}
              onChange={() => setForm((f) => ({ ...f, canWriteFiles: !f.canWriteFiles }))}
            />
          </FieldRow>
        ) : null}

        {allowSystemPrompt ? (
          // A disclosure row: the text box opens under the row that opens it.
          <div className="border-t border-divider">
            <button
              type="button"
              aria-expanded={showSystemPrompt}
              onClick={() => setShowSystemPrompt((v) => !v)}
              className="flex min-h-[3.25rem] w-full items-center justify-between gap-4 py-3 text-left"
              data-ui="agent-role-instructions-toggle"
            >
              <span>
                <span className="block text-[13px] font-medium text-text-primary">
                  {t('settings:blocks.moaAgents.roles.instructionsLabel', { defaultValue: 'Role instructions' })}
                </span>
                <span className="mt-0.5 block text-[12px] leading-[1.125rem] text-text-secondary">
                  {form.systemPrompt
                    ? t('settings:blocks.moaAgents.roles.instructionsSet', { defaultValue: '{{count}} characters', count: form.systemPrompt.length })
                    : t('settings:blocks.moaAgents.roles.instructionsOptional', { defaultValue: 'Optional. Added to every task this role gets.' })}
                </span>
              </span>
              <span aria-hidden="true" className="settings-chevron mr-2" data-dir={showSystemPrompt ? 'up' : 'down'} />
            </button>
            {showSystemPrompt ? (
              <textarea
                rows={6}
                aria-label={t('settings:blocks.moaAgents.roles.instructionsLabel', { defaultValue: 'Role instructions' })}
                placeholder={t('settings:blocks.moaAgents.roles.instructionsPlaceholder', { defaultValue: 'Optional instructions for this agent role (max 2000 chars)' })}
                value={form.systemPrompt}
                onChange={(e) => setForm((f) => ({ ...f, systemPrompt: e.target.value.slice(0, 2000) }))}
                className="mb-3 w-full resize-y rounded-md border border-surface-border bg-surface px-3 py-2 font-mono text-[12px] leading-5 text-text-primary outline-none transition-colors placeholder:text-text-muted hover:border-border-hover focus:border-accent/50 focus:ring-1 focus:ring-accent/20"
              />
            ) : null}
          </div>
        ) : null}
      </div>

      {formError ? <p role="alert" className="py-2 text-[12px] text-danger-soft">{formError}</p> : null}

      <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
        {editingId ? (
          <button type="button" onClick={onDelete} className={`${SETTINGS_BUTTON} -ml-2.5 !border-transparent !text-danger-soft hover:!bg-danger-bg`}>
            {t('settings:blocks.moaAgents.roles.removeRole', { defaultValue: 'Remove role' })}
          </button>
        ) : <span />}
        <div className="flex items-center gap-2">
          <button type="button" onClick={onCancel} className={SETTINGS_BUTTON}>
            {t('core:common.cancel', { defaultValue: 'Cancel' })}
          </button>
          <button
            type="button"
            onClick={onSave}
            className="inline-flex h-7 items-center rounded-md bg-primary-fill px-2.5 text-[13px] font-medium text-on-primary transition-colors hover:bg-primary-fill-hover"
          >
            {editingId
              ? t('settings:blocks.moaAgents.roles.saveChanges', { defaultValue: 'Save changes' })
              : t('settings:blocks.moaAgents.roles.addRoleAction', { defaultValue: 'Add role' })}
          </button>
        </div>
      </div>
    </div>
  )
}
