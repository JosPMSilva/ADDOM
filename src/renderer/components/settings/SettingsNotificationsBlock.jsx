import React from 'react'
import SettingsSection from './SettingsSection.jsx'
import SettingsSwitch from './SettingsSwitch.jsx'
import FieldRow from '../ui/FieldRow.jsx'
import { useSettingsTranslator } from './settings-panel-ui-utils.mjs'

export default function SettingsNotificationsBlock({ turnEndEnabled = true, onChangeTurnEnd = () => {} }) {
  const t = useSettingsTranslator(['settings', 'core'])
  const label = t('settings:blocks.notifications.turnEndLabel', { defaultValue: 'When ADDOM finishes' })
  return (
    <SettingsSection>
      <FieldRow
        label={label}
        description={t('settings:blocks.notifications.turnEndDescription', {
          defaultValue: 'Tells you when a turn finishes or stops with an error while ADDOM is in the background. Questions and approvals always notify you.',
        })}
      >
        <SettingsSwitch
          checked={turnEndEnabled}
          label={label}
          dataUi="settings-notify-turn-end"
          onChange={onChangeTurnEnd}
        />
      </FieldRow>
    </SettingsSection>
  )
}
