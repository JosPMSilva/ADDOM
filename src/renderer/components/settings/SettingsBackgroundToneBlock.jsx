import React from 'react'
import { useSettingsTranslator } from './settings-panel-ui-utils.mjs'
import SettingsSection from './SettingsSection.jsx'
import Icon from '../ui/Icon.jsx'
import FieldRow from '../ui/FieldRow.jsx'
import {
  DEFAULT_BACKGROUND_TONE_SETTINGS,
  backgroundToneSettingsKey,
  listBackgroundTonePresets,
  normalizeBackgroundToneSettings,
} from '../../../common/ui/background-tone-settings.mjs'
import { resolveThemePalette } from '../../../common/ui/theme-color-contract.mjs'
import { handleSettingsRadioKeyDown } from './settings-radio-keyboard.mjs'
import {
  clearThemePreview,
  previewBackgroundToneSettings,
} from '../../theme/appearance-runtime.mjs'
import { TONE_LABEL_DEFAULTS } from './background-tone-labels.mjs'

/** A miniature workspace (sidebar, panel, text, accent) painted in one tone. */
function ToneMiniature({ ladder, text }) {
  return (
    <span
      aria-hidden="true"
      data-ui="background-tone-miniature"
      className="flex h-full w-full overflow-hidden rounded-[4px] border"
      style={{ backgroundColor: ladder.surface, borderColor: ladder.surfaceBorder }}
    >
      <span
        className="w-2.5 shrink-0 border-r"
        style={{ backgroundColor: ladder.surfaceSidebar || ladder.surface, borderColor: ladder.surfaceBorder }}
      />
      <span className="flex min-w-0 flex-1 flex-col justify-center gap-[3px] px-1">
        <span
          className="flex flex-col gap-[2px] rounded-[2px] border px-[3px] py-[3px]"
          style={{ backgroundColor: ladder.surfacePanel, borderColor: ladder.surfaceBorder }}
        >
          <span className="h-[2px] w-4/5 rounded-full" style={{ backgroundColor: text.textPrimary }} />
          <span className="h-[2px] w-1/2 rounded-full" style={{ backgroundColor: text.textMuted }} />
        </span>
        <span className="h-[3px] w-2/5 rounded-full" style={{ backgroundColor: text.accent }} />
      </span>
    </span>
  )
}

export default function SettingsBackgroundToneBlock({
  backgroundToneSettings = null,
  onBackgroundToneChange = () => {},
  resolvedAppearance = 'dark',
  disabled = false,
}) {
  const t = useSettingsTranslator(['settings'])
  const normalized = React.useMemo(
    () => normalizeBackgroundToneSettings(backgroundToneSettings),
    [backgroundToneSettings],
  )
  // Dark and light each remember their own tone; the picker edits the active one.
  const toneKey = backgroundToneSettingsKey(resolvedAppearance)
  const activeTone = normalized[toneKey]
  const presets = React.useMemo(() => listBackgroundTonePresets(resolvedAppearance), [resolvedAppearance])
  const defaultTone = DEFAULT_BACKGROUND_TONE_SETTINGS[toneKey]
  const textColors = React.useMemo(() => resolveThemePalette(resolvedAppearance).colors, [resolvedAppearance])

  // Hovering or focusing an option previews it app-wide; leaving the picker
  // (or closing settings) restores the saved tone.
  const previewTone = React.useCallback((toneId) => {
    if (disabled) return
    previewBackgroundToneSettings({ ...normalized, [toneKey]: toneId })
  }, [disabled, normalized, toneKey])
  const endPreview = React.useCallback(() => { clearThemePreview() }, [])
  React.useEffect(() => endPreview, [endPreview, resolvedAppearance])

  return (
    <SettingsSection
      title={(
        <>
          <Icon name="palette" className="text-accent" size={18} />
          {' '}
          {t('settings:sections.general.backgroundTone.title', { defaultValue: 'Background' })}
        </>
      )}
      description={t('settings:blocks.backgroundTone.perModeDescription', {
        defaultValue: 'Choose a workspace tone. Dark and Light each remember their own; {{name}} is the default.',
        name: t(`settings:blocks.backgroundTone.tones.${defaultTone}`, {
          defaultValue: TONE_LABEL_DEFAULTS[defaultTone],
        }),
      })}
    >
      <FieldRow
        status={t(`settings:blocks.backgroundTone.tones.${activeTone}`, { defaultValue: TONE_LABEL_DEFAULTS[activeTone] || activeTone })}
        label={toneKey === 'lightTone'
          ? t('settings:blocks.backgroundTone.lightTone', { defaultValue: 'Light workspace tone' })
          : t('settings:blocks.backgroundTone.darkTone', { defaultValue: 'Dark workspace tone' })}
        description={t('settings:blocks.backgroundTone.toneDescription', {
          defaultValue: 'Shifts the shared surface, panel, and border stack together.',
        })}
      >
        <div
          className="flex items-center gap-1.5"
          role="radiogroup"
          aria-label={t('settings:blocks.backgroundTone.tone', { defaultValue: 'Workspace tone' })}
          aria-disabled={disabled}
          data-ui="background-tone-picker"
          data-tone-mode={toneKey === 'lightTone' ? 'light' : 'dark'}
          onKeyDown={handleSettingsRadioKeyDown}
          onPointerLeave={endPreview}
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) endPreview()
          }}
        >
          {presets.map((preset) => {
            const selected = preset.id === activeTone
            const label = t(`settings:blocks.backgroundTone.tones.${preset.id}`, {
              defaultValue: TONE_LABEL_DEFAULTS[preset.id] || preset.id,
            })
            return (
              <button
                key={preset.id}
                type="button"
                role="radio"
                aria-checked={selected}
                aria-label={label}
                title={label}
                disabled={disabled}
                tabIndex={selected ? 0 : -1}
                data-background-tone={preset.id}
                data-selected={selected ? 'true' : 'false'}
                onPointerEnter={() => previewTone(preset.id)}
                onFocus={() => previewTone(preset.id)}
                onClick={() => {
                  if (disabled || selected) return
                  onBackgroundToneChange({ ...normalized, [toneKey]: preset.id })
                }}
                className={[
                  'h-8 w-11 rounded-md border p-[3px] transition-colors',
                  selected ? 'border-accent ring-1 ring-accent' : 'border-surface-border hover:border-accent/50',
                  disabled ? 'cursor-not-allowed opacity-45' : '',
                ].join(' ')}
              >
                <ToneMiniature ladder={preset.ladder} text={{ ...textColors, ...preset.ladder }} />
              </button>
            )
          })}
        </div>
      </FieldRow>
    </SettingsSection>
  )
}
