import React from 'react'
import { useSettingsTranslator } from './settings-panel-ui-utils.mjs'
import { templateLabelFor } from './moa-role-editor.mjs'
import { providerIsSelectable } from '../../../common/api-clients/provider-readiness.mjs'

// The template line is left out when it only repeats the role name.
function templateNote(role, t) {
  if (!role.templateLabel) return ''
  const label = templateLabelFor(role, t)
  return String(label).trim().toLowerCase() === String(role.name || '').trim().toLowerCase() ? '' : label
}

export default function MoaRolesSection({ moaRoles = [], providers = [], onEdit }) {
  const t = useSettingsTranslator(['settings', 'core'])

  if (moaRoles.length === 0) {
    return (
      <p className="rounded-lg bg-surface-panel/55 px-4 py-4 text-[13px] text-text-muted" data-ui="agent-roles-list">
        {t('core:agentSetup.empty', {
          defaultValue: 'Add an agent role or start from a template.',
        })}
      </p>
    )
  }

  return (
    <div className="overflow-hidden rounded-lg bg-surface-panel/55" data-ui="agent-roles-list">
      {moaRoles.map((role) => {
        const provider = providers.find(entry => entry.id === role.providerId)
        return (
        <button
          key={role.id}
          type="button"
          onClick={() => onEdit(role)}
          aria-label={`${t('settings:blocks.moaAgents.roles.edit', { defaultValue: 'Edit' })} ${role.name}`}
          className="relative flex min-h-[3.25rem] w-full items-center justify-between gap-6 px-4 py-3 text-left transition-colors before:absolute before:inset-x-4 before:top-0 before:border-t before:border-divider first:before:hidden hover:bg-text-primary/[0.04] focus-inset"
        >
          <span className="min-w-0 flex-1">
            <p className="truncate text-[13px] font-medium text-text-primary">{role.name}</p>
            <p className="mt-0.5 truncate text-[12px] text-text-muted">
              {provider?.name || role.providerId} / {provider?.models?.find(model => model.id === role.model)?.label || role.model}
              {/* A role whose provider has no key or sign-in cannot start; say so where the route is named. */}
              {providerIsSelectable(provider) ? null : (
                <span className="text-warning"> · {t('settings:blocks.moaAgents.roles.providerNotSetUp', { defaultValue: 'Provider not set up' })}</span>
              )}
            </p>
            {templateNote(role, t) ? <p className="mt-0.5 truncate text-[12px] text-text-muted">{templateNote(role, t)}</p> : null}
          </span>
          <span aria-hidden="true" className="settings-chevron mr-1" data-dir="right" />
        </button>
        )
      })}
    </div>
  )
}
