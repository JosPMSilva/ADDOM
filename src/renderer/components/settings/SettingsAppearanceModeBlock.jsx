import React from 'react'
import { normalizeAppearanceSettings } from '../../../common/ui/appearance-settings.mjs'
import { CONTRAST_IDS } from '../../../common/ui/contrast-settings.mjs'
import { clearThemePreview, previewThemeSettings } from '../../theme/appearance-runtime.mjs'
import FieldRow from '../ui/FieldRow.jsx'
import Icon from '../ui/Icon.jsx'
import SettingsSection from './SettingsSection.jsx'
import { useSettingsTranslator } from './settings-panel-ui-utils.mjs'
import { handleSettingsRadioKeyDown } from './settings-radio-keyboard.mjs'
import { SETTINGS_INPUT, SETTINGS_SEGMENT_GROUP, settingsSegmentItem } from './settings-controls.mjs'

const APPEARANCE_OPTIONS = Object.freeze([
  { id: 'dark', icon: 'moon' },
  { id: 'light', icon: 'sun' },
  { id: 'system', icon: 'desktop' },
  { id: 'scheduled', icon: 'clock' },
])

const MODE_LABELS = Object.freeze({ dark: 'Dark', light: 'Light', system: 'System', scheduled: 'Scheduled' })
const CONTRAST_LABELS = Object.freeze({ soft: 'Soft', standard: 'Standard', high: 'High' })

export default function SettingsAppearanceModeBlock({
  appearanceSettings = null,
  resolvedAppearance = 'dark',
  onAppearanceModeChange = () => {},
  onAppearancePatch = () => {},
}) {
  const t = useSettingsTranslator(['settings'])
  const normalized = normalizeAppearanceSettings(appearanceSettings)
  const resolvedLabel = t(`settings:blocks.appearanceMode.modes.${resolvedAppearance}`, {
    defaultValue: MODE_LABELS[resolvedAppearance] || MODE_LABELS.dark,
  })

  const endPreview = React.useCallback(() => { clearThemePreview() }, [])
  React.useEffect(() => endPreview, [endPreview])
  const contrastLabel = (id) => t(`settings:blocks.appearanceMode.contrast.options.${id}`, {
    defaultValue: CONTRAST_LABELS[id],
  })

  return (
    <SettingsSection
      title={(
        <>
          <Icon name="paint-brush" className="text-accent" size={18} />
          {' '}
          {t('settings:sections.general.appearanceMode.title', { defaultValue: 'Theme' })}
        </>
      )}
      description={t('settings:blocks.appearanceMode.description', {
        defaultValue: 'Choose a light or dark interface, or follow your system setting.',
      })}
    >
      <FieldRow
        label={t('settings:blocks.appearanceMode.mode', { defaultValue: 'Color theme' })}
        description={t('settings:blocks.appearanceMode.modeDescription', {
          defaultValue: 'Updates the entire app, including editors and terminals.',
        })}
        // The highlighted option already shows a fixed choice; System and Scheduled say which theme is in use now.
        status={normalized.mode === 'system' || normalized.mode === 'scheduled'
          ? t(`settings:blocks.appearanceMode.${normalized.mode === 'system' ? 'systemResolved' : 'scheduledResolved'}`, {
              defaultValue: normalized.mode === 'system' ? 'System currently uses {{name}}.' : 'Now using {{name}}.',
              name: resolvedLabel,
            })
          : null}
      >
        <div
          className={SETTINGS_SEGMENT_GROUP}
          role="radiogroup"
          aria-label={t('settings:blocks.appearanceMode.mode', { defaultValue: 'Color theme' })}
          data-ui="appearance-mode-picker"
          onKeyDown={handleSettingsRadioKeyDown}
        >
          {APPEARANCE_OPTIONS.map((option) => {
            const selected = normalized.mode === option.id
            const label = t(`settings:blocks.appearanceMode.modes.${option.id}`, {
              defaultValue: MODE_LABELS[option.id],
            })
            return (
              <button
                key={option.id}
                type="button"
                role="radio"
                aria-checked={selected}
                tabIndex={selected ? 0 : -1}
                data-appearance-mode={option.id}
                data-selected={selected ? 'true' : 'false'}
                onClick={() => !selected && onAppearanceModeChange(option.id)}
                className={settingsSegmentItem(selected)}
              >
                <Icon name={option.icon} size={14} />
                <span>{label}</span>
              </button>
            )
          })}
        </div>
      </FieldRow>
      {normalized.mode === 'scheduled' ? (
        <FieldRow
          label={t('settings:blocks.appearanceMode.schedule.label', { defaultValue: 'Schedule' })}
          description={t('settings:blocks.appearanceMode.schedule.description', {
            defaultValue: 'Light between these times and Dark the rest of the day, using your computer’s clock.',
          })}
        >
          <div className="flex items-center gap-4" data-ui="appearance-schedule">
            {[
              ['lightAt', t('settings:blocks.appearanceMode.schedule.lightAt', { defaultValue: 'Light from' })],
              ['darkAt', t('settings:blocks.appearanceMode.schedule.darkAt', { defaultValue: 'Dark from' })],
            ].map(([field, fieldLabel]) => (
              <label key={field} className="flex items-center gap-2 text-[13px] text-text-secondary">
                <span>{fieldLabel}</span>
                <input
                  type="time"
                  defaultValue={normalized.schedule[field]}
                  key={normalized.schedule[field]}
                  onBlur={(event) => {
                    const value = event.target.value
                    if (value && value !== normalized.schedule[field]) {
                      onAppearancePatch({ schedule: { ...normalized.schedule, [field]: value } })
                    }
                  }}
                  className={SETTINGS_INPUT}
                />
              </label>
            ))}
          </div>
        </FieldRow>
      ) : null}
      <FieldRow
        label={t('settings:blocks.appearanceMode.contrast.label', { defaultValue: 'Contrast' })}
        description={t('settings:blocks.appearanceMode.contrast.description', {
          defaultValue: 'Soft narrows the gaps between panels. High strengthens borders and secondary text.',
        })}
      >
        <div
          className={SETTINGS_SEGMENT_GROUP}
          role="radiogroup"
          aria-label={t('settings:blocks.appearanceMode.contrast.label', { defaultValue: 'Contrast' })}
          data-ui="contrast-picker"
          onKeyDown={handleSettingsRadioKeyDown}
          onPointerLeave={endPreview}
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) endPreview()
          }}
        >
          {CONTRAST_IDS.map((id) => {
            const selected = normalized.contrast === id
            return (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={selected}
                data-contrast={id}
                tabIndex={selected ? 0 : -1}
                data-selected={selected ? 'true' : 'false'}
                onPointerEnter={() => previewThemeSettings({ appearance: { contrast: id } })}
                onFocus={() => previewThemeSettings({ appearance: { contrast: id } })}
                onClick={() => !selected && onAppearancePatch({ contrast: id })}
                className={settingsSegmentItem(selected)}
              >
                {contrastLabel(id)}
              </button>
            )
          })}
        </div>
      </FieldRow>
    </SettingsSection>
  )
}
