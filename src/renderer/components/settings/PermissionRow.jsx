import React from 'react'
import FieldRow from '../ui/FieldRow.jsx'
import SettingsSwitch from './SettingsSwitch.jsx'
import { useSettingsTranslator } from './settings-panel-ui-utils.mjs'

export default function PermissionRow({
  label,
  description,
  locked,
  enabled = true,
  disabled = false,
  onToggle,
}) {
  const t = useSettingsTranslator(['settings', 'core'])
  const isDisabled = disabled === true
  return (
    <FieldRow label={label} description={description} className={isDisabled ? 'opacity-60' : ''}>
      {locked ? (
        <span className="text-[12px] font-medium text-success">
          {t('settings:common.permissionRow.alwaysOn', { defaultValue: 'Always on' })}
        </span>
      ) : (
        <SettingsSwitch
          checked={!!enabled}
          disabled={isDisabled}
          label={String(label || t('settings:common.permissionRow.toggleSetting', { defaultValue: 'Toggle setting' }))}
          title={isDisabled ? t('settings:common.permissionRow.unavailable', { defaultValue: 'Unavailable' }) : undefined}
          onChange={() => onToggle?.()}
        />
      )}
    </FieldRow>
  )
}
