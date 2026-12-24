import { deriveMoaRoleKey, resolveMoaRoleKey } from '../../../common/moa/moa-role-keys.mjs'

export const EMPTY_ROLE_FORM = Object.freeze({
  name: '',
  providerId: '',
  model: '',
  systemPrompt: '',
  canWriteFiles: false,
  reasoningEffort: '',
  templateId: '',
  templateVersion: 0,
  templateLabel: '',
})

export const ROLE_FORM_MODES = Object.freeze({
  basic: 'basic',
  advanced: 'advanced',
  developer: 'developer',
})

function clean(value) {
  return String(value ?? '').trim()
}

export function getRoleTemplateInstallState(template = {}, moaRoles = []) {
  const templateId = clean(template?.id).toLowerCase()
  if (!templateId) return { state: 'available', role: null }
  const role = (Array.isArray(moaRoles) ? moaRoles : []).find((item) => (
    clean(item?.templateId).toLowerCase() === templateId
  )) || null
  if (!role) return { state: 'available', role: null }
  const installedVersion = Number(role.templateVersion || 0) || 0
  const availableVersion = Number(template.version || 1) || 1
  return {
    state: installedVersion < availableVersion ? 'update_available' : 'added',
    role,
  }
}

// Built-in templates are named as the Skill Catalog names them; others keep the label they were saved with.
export function templateLabelFor(role, t) {
  const fallback = String(role?.templateLabel || '')
  const id = String(role?.templateId || '').trim()
  return id ? t(`settings:blocks.moaAgents.templateGallery.skills.${id}.label`, { defaultValue: fallback }) : fallback
}

export function createRoleFormFromTemplate(template = {}, { existingRole = null } = {}) {
  const tpl = template && typeof template === 'object' ? template : {}
  const existing = existingRole && typeof existingRole === 'object' ? existingRole : null
  return {
    ...EMPTY_ROLE_FORM,
    name: clean(existing?.name || tpl.defaultName || tpl.label),
    providerId: clean(existing?.providerId),
    model: clean(existing?.model),
    systemPrompt: String(tpl.defaultSystemPrompt || '').slice(0, 2000),
    canWriteFiles: existing ? existing.canWriteFiles === true : tpl.suggestedCanWriteFiles === true,
    reasoningEffort: clean(existing?.reasoningEffort),
    templateId: clean(tpl.id),
    templateVersion: Number(tpl.version || 1) || 1,
    templateLabel: clean(tpl.label),
  }
}

export function createRoleFormFromExisting(role = {}) {
  return {
    ...EMPTY_ROLE_FORM,
    name: clean(role.name),
    providerId: clean(role.providerId),
    model: clean(role.model),
    systemPrompt: String(role.systemPrompt ?? ''),
    canWriteFiles: !!role.canWriteFiles,
    reasoningEffort: clean(role.reasoningEffort),
    templateId: clean(role.templateId),
    templateVersion: Number(role.templateVersion || 0) || 0,
    templateLabel: clean(role.templateLabel),
  }
}

export function validateRoleForm({
  form,
  moaRoles = [],
  editingId = null,
  persistedRoleKey = '',
}) {
  if (!clean(form?.name)) return 'Role name is required.'
  if (!clean(form?.providerId)) return 'Provider is required.'
  if (!clean(form?.model)) return 'Model is required.'
  const duplicate = (Array.isArray(moaRoles) ? moaRoles : []).find((role) => (
    clean(role.name).toLowerCase() === clean(form.name).toLowerCase()
    && String(role.id || '') !== String(editingId || '')
  ))
  if (duplicate) return `A role named "${clean(form.name)}" already exists.`
  const nextRoleKey = deriveMoaRoleKey({
    roleKey: persistedRoleKey,
    name: form?.name,
  })
  const duplicateRoleKey = (Array.isArray(moaRoles) ? moaRoles : []).find((role) => (
    resolveMoaRoleKey(role) === nextRoleKey
    && String(role.id || '') !== String(editingId || '')
  ))
  if (duplicateRoleKey) return `A role key for "${clean(form.name)}" already exists. Rename the role to make it unique.`
  return ''
}

const ROLE_FORM_ERROR_KEYS = Object.freeze({
  'Role name is required.': 'roleNameRequired',
  'Provider is required.': 'providerRequired',
  'Model is required.': 'modelRequired',
})

/** Missing fields are reported before provider availability, so an empty provider never reads as an offline one. */
export function resolveRoleFormSaveError({ validationError = '', providerUsable = false } = {}) {
  if (validationError) {
    return { kind: 'validation', error: validationError, i18nKey: ROLE_FORM_ERROR_KEYS[validationError] || '' }
  }
  return providerUsable ? null : { kind: 'providerUnavailable' }
}

export function toPersistedRole(
  form = {},
  { id = '', roleKey = '' } = {},
) {
  const persisted = {
    id: clean(id),
    roleKey: deriveMoaRoleKey({
      roleKey,
      name: form?.name,
      id,
    }),
    name: clean(form.name),
    providerId: clean(form.providerId),
    model: clean(form.model).slice(0, 120),
    canWriteFiles: !!form.canWriteFiles,
  }
  const systemPrompt = clean(form.systemPrompt)
  if (systemPrompt) persisted.systemPrompt = systemPrompt.slice(0, 2000)
  if (clean(form.reasoningEffort)) persisted.reasoningEffort = clean(form.reasoningEffort).toLowerCase()
  if (clean(form.templateId)) persisted.templateId = clean(form.templateId).slice(0, 80)
  if (Number(form.templateVersion) > 0) persisted.templateVersion = Number(form.templateVersion)
  if (clean(form.templateLabel)) persisted.templateLabel = clean(form.templateLabel).slice(0, 80)
  return persisted
}
