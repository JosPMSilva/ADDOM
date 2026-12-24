import React from 'react'
import { useSettingsTranslator } from './settings-panel-ui-utils.mjs'
import { requestAppConfirm } from '../../store/useAppStore.js'
import MoaRoleForm from './MoaRoleForm.jsx'
import { SETTINGS_BUTTON } from './settings-controls.mjs'
import MoaRolesSection from './MoaRolesSection.jsx'
import AgentStarterRoles from './AgentStarterRoles.jsx'
import { availableStarterRoles } from './agent-starter-roles.mjs'
import Icon from '../ui/Icon.jsx'
import MoaTemplateGallery from './MoaTemplateGallery.jsx'
import {
  EMPTY_ROLE_FORM,
  ROLE_FORM_MODES,
  createRoleFormFromTemplate,
  createRoleFormFromExisting,
  validateRoleForm,
  toPersistedRole,
  resolveRoleFormSaveError,
} from './moa-role-editor.mjs'
import { buildProviderModelSelectionList } from '../../../common/api-clients/model-catalog-visibility.mjs'
import { providerIsSelectable, providerIsUsable, sortProvidersByAvailability } from '../../../common/api-clients/provider-readiness.mjs'

const VIEW_ROLES = 'roles'
const VIEW_CATALOG = 'catalog'
const VIEW_ROLE_FORM = 'role_form'

export default function MoaAgentsSection({
  moaRoles = [],
  setMoaRoles,
  providers,
  modelCatalogVisibility,
  roleTemplates,
}) {
  const t = useSettingsTranslator(['settings', 'core'])
  const [view, setView] = React.useState(VIEW_ROLES)
  const [editingId, setEditingId] = React.useState(null)
  const [form, setForm] = React.useState(EMPTY_ROLE_FORM)
  const [formError, setFormError] = React.useState('')
  const [showSystemPrompt, setShowSystemPrompt] = React.useState(false)
  // Add role opens a blank role or a starter template; with no roles yet it starts open.
  const [addOpen, setAddOpen] = React.useState(() => moaRoles.length === 0)
  const addPanelId = React.useId()
  const starters = availableStarterRoles(roleTemplates, moaRoles)

  const configuredProviders = sortProvidersByAvailability((providers ?? []).filter(providerIsSelectable))
  const activeFormProvider = configuredProviders.find((provider) => provider.id === form.providerId)
  const activeFormModels = React.useMemo(() => buildProviderModelSelectionList({
    providerId: activeFormProvider?.id,
    models: activeFormProvider?.models ?? [],
    modelCatalogVisibility,
    selectedModel: form.model,
    // Agents work only through tool calls, so audio, image and other tool-less routes are left out.
    toolsOnly: true,
  }), [activeFormProvider?.id, activeFormProvider?.models, form.model, modelCatalogVisibility])
  const customModelInputEnabled = String(activeFormProvider?.id || '').trim().toLowerCase() === 'openrouter'

  const persistRoles = React.useCallback((nextRoles) => {
    const finalRoles = (Array.isArray(nextRoles) ? nextRoles : []).map((role) => ({ ...role, canWriteFiles: role.canWriteFiles === true }))
    setMoaRoles(finalRoles)
    window.addom.settings.setMoaRoles(finalRoles).catch(() => {})
  }, [setMoaRoles])

  const returnToRoles = React.useCallback(() => {
    setEditingId(null)
    setForm(EMPTY_ROLE_FORM)
    setFormError('')
    setShowSystemPrompt(false)
    setAddOpen(false)
    setView(VIEW_ROLES)
  }, [])

  const openAddForm = React.useCallback(() => {
    setEditingId(null)
    setForm(EMPTY_ROLE_FORM)
    setFormError('')
    setShowSystemPrompt(false)
    setView(VIEW_ROLE_FORM)
  }, [])

  const openTemplateForm = React.useCallback((template, existingRole = null) => {
    setEditingId(existingRole?.id || null)
    setForm(createRoleFormFromTemplate(template, { existingRole }))
    setFormError('')
    setShowSystemPrompt(true)
    setView(VIEW_ROLE_FORM)
  }, [])

  const openEditForm = React.useCallback((role) => {
    setEditingId(role.id)
    setForm(createRoleFormFromExisting(role))
    setFormError('')
    setShowSystemPrompt(false)
    setView(VIEW_ROLE_FORM)
  }, [])

  const handleSave = React.useCallback(() => {
    const persistedRoleKey = editingId
      ? String(moaRoles.find((role) => role.id === editingId)?.roleKey || '')
      : ''
    const error = validateRoleForm({
      form,
      moaRoles,
      editingId,
      persistedRoleKey,
      mode: ROLE_FORM_MODES.basic,
    })
    const saveError = resolveRoleFormSaveError({
      validationError: error,
      providerUsable: providerIsUsable(activeFormProvider),
    })
    if (saveError?.kind === 'validation') {
      setFormError(saveError.i18nKey
        ? t(`core:chat.roleConfirmation.errors.${saveError.i18nKey}`, { defaultValue: saveError.error })
        : saveError.error)
      return
    }
    if (saveError) {
      setFormError(t('core:agentFailureNotice.providerUnavailable', { defaultValue: 'This provider is unavailable. Start the local service or choose another provider.' }))
      return
    }
    const nextRoles = editingId
      ? moaRoles.map((role) => (
        role.id === editingId
          ? toPersistedRole(form, { id: role.id, roleKey: role.roleKey, mode: ROLE_FORM_MODES.basic })
          : role
      ))
      : [...moaRoles, toPersistedRole(form, {
        id: `role_${Date.now()}_${globalThis.crypto.randomUUID().slice(0, 8)}`,
        roleKey: persistedRoleKey,
        mode: ROLE_FORM_MODES.basic,
      })]
    persistRoles(nextRoles)
    returnToRoles()
  }, [activeFormProvider, editingId, form, moaRoles, persistRoles, returnToRoles, t])

  const handleDelete = React.useCallback(async (id) => {
    const confirmed = await requestAppConfirm({
      title: t('settings:blocks.moaAgents.roles.removeDialog.title', { defaultValue: 'Remove Agent Role' }),
      message: t('settings:blocks.moaAgents.roles.removeDialog.message', { defaultValue: 'Remove this agent role?' }),
      confirmLabel: t('settings:blocks.moaAgents.roles.removeDialog.confirm', { defaultValue: 'Remove Role' }),
      cancelLabel: t('core:common.cancel', { defaultValue: 'Cancel' }),
      tone: 'danger',
    })
    if (confirmed) {
      persistRoles(moaRoles.filter((role) => role.id !== id))
      returnToRoles()
    }
  }, [moaRoles, persistRoles, returnToRoles, t])

  const backToRolesLabel = t('settings:blocks.moaAgents.backToRoles', { defaultValue: 'Back to roles' })

  return (
    <div data-ui="settings-subagents-manager">
      {view === VIEW_ROLES ? (
        <>
          <div className="flex items-center justify-between gap-3 pb-2.5" data-ui="agent-roles-header">
            <span className="px-1 text-[12px] text-text-secondary">
              {moaRoles.length > 0 ? t('core:agentSetup.roles', { defaultValue: 'Roles: {{total}}', total: moaRoles.length }) : null}
            </span>
            <div className="flex items-center gap-2">
              {/* Both header actions share one weight and carry an icon, so neither reads as a plain label. */}
              <button type="button" className={SETTINGS_BUTTON} onClick={() => setView(VIEW_CATALOG)} data-ui="agent-skill-catalog">
                <Icon name="books" size={14} />
                {t('settings:blocks.moaAgents.roles.skills', { defaultValue: 'Skills' })}
              </button>
              <button
                type="button"
                className={SETTINGS_BUTTON}
                onClick={() => setAddOpen((open) => !open)}
                aria-expanded={addOpen}
                aria-controls={addPanelId}
                data-ui="agent-add-role"
              >
                <Icon name="plus" size={14} />
                {t('settings:blocks.moaAgents.roles.addRole', { defaultValue: 'Add role' })}
                {/* Shows whether the starter list below is open. */}
                <span aria-hidden="true" className="settings-chevron" data-dir={addOpen ? 'up' : 'down'} />
              </button>
            </div>
          </div>
          {addOpen ? (
            <AgentStarterRoles id={addPanelId} starters={starters} onBlank={openAddForm} onChoose={openTemplateForm} />
          ) : null}
          <MoaRolesSection moaRoles={moaRoles} providers={providers} onEdit={openEditForm} />
        </>
      ) : null}

      {view === VIEW_CATALOG ? (
        <div className="rounded-lg bg-surface-panel/55 px-4 py-3">
          <button type="button" onClick={returnToRoles} className={`${SETTINGS_BUTTON} mb-3 -ml-1 !border-transparent !px-1.5`} data-ui="agent-skill-catalog-back">
            <Icon name="arrow-left" size={14} />
            {backToRolesLabel}
          </button>
          <MoaTemplateGallery roleTemplates={roleTemplates} onUseTemplate={openTemplateForm} existingRoles={moaRoles} />
        </div>
      ) : null}

      {view === VIEW_ROLE_FORM ? (
        <div className="rounded-lg bg-surface-panel/55 px-4 py-3">
        <MoaRoleForm
          form={form}
          editingId={editingId}
          formError={formError}
          showSystemPrompt={showSystemPrompt}
          setShowSystemPrompt={setShowSystemPrompt}
          setForm={setForm}
          configuredProviders={configuredProviders}
          allProviders={providers}
          activeFormProvider={activeFormProvider}
          activeFormModels={activeFormModels}
          customModelInputEnabled={customModelInputEnabled}
          allowWriteToggle
          allowSystemPrompt
          onSave={handleSave}
          onCancel={returnToRoles}
          onDelete={() => handleDelete(editingId)}
          embedded
        />
        </div>
      ) : null}
    </div>
  )
}
