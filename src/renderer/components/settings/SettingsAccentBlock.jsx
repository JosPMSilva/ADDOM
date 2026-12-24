import React from 'react'
import { useSettingsTranslator } from './settings-panel-ui-utils.mjs'
import SettingsSection from './SettingsSection.jsx'
import Icon from '../ui/Icon.jsx'
import FieldRow from '../ui/FieldRow.jsx'
import {
  ACCENT_CUSTOM,
  ACCENT_IDS,
  applyAccentToPalette,
  resolveAccentSwatchColor,
} from '../../../common/ui/accent-settings.mjs'
import { normalizeAppearanceSettings } from '../../../common/ui/appearance-settings.mjs'
import { resolveThemePalette } from '../../../common/ui/theme-color-contract.mjs'
import { clearThemePreview, previewThemeSettings } from '../../theme/appearance-runtime.mjs'
import { handleSettingsRadioKeyDown } from './settings-radio-keyboard.mjs'

const ACCENT_LABEL_DEFAULTS = Object.freeze({
  neutral: 'Neutral',
  sage: 'Sage',
  amber: 'Amber',
  clay: 'Clay',
  iris: 'Iris',
  teal: 'Teal',
  custom: 'Custom',
})

// Muted rainbow at roughly the accent lightness, so the custom control reads as "pick a hue".
const HUE_STOPS = '#d79a9a, #d5ad84, #b9bb84, #8fc29b, #7cc2c1, #8fb3dc, #aeaddf, #cf9fcf, #d79a9a'
const HUE_TRACK = `linear-gradient(90deg, ${HUE_STOPS})`
const HUE_WHEEL = `conic-gradient(${HUE_STOPS})`

export default function SettingsAccentBlock({
  appearanceSettings = null,
  resolvedAppearance = 'dark',
  onAccentChange = () => {},
}) {
  const t = useSettingsTranslator(['settings'])
  const normalized = React.useMemo(() => normalizeAppearanceSettings(appearanceSettings), [appearanceSettings])
  const [hueDraft, setHueDraft] = React.useState(normalized.accentHue)
  React.useEffect(() => { setHueDraft(normalized.accentHue) }, [normalized.accentHue])

  const basePalette = React.useMemo(() => resolveThemePalette(resolvedAppearance), [resolvedAppearance])
  const swatchFor = React.useCallback((accent, accentHue) => (
    resolveAccentSwatchColor(applyAccentToPalette(basePalette, { accent, accentHue }).colors)
  ), [basePalette])

  const endPreview = React.useCallback(() => { clearThemePreview() }, [])
  React.useEffect(() => endPreview, [endPreview])
  const preview = React.useCallback((accent, accentHue = normalized.accentHue) => {
    previewThemeSettings({ appearance: { accent, accentHue } })
  }, [normalized.accentHue])
  const commitHue = React.useCallback(() => {
    endPreview()
    if (hueDraft !== normalized.accentHue || normalized.accent !== ACCENT_CUSTOM) {
      onAccentChange({ accent: ACCENT_CUSTOM, accentHue: hueDraft })
    }
  }, [endPreview, hueDraft, normalized.accent, normalized.accentHue, onAccentChange])

  const label = (id) => t(`settings:blocks.accent.options.${id}`, { defaultValue: ACCENT_LABEL_DEFAULTS[id] })

  return (
    <SettingsSection
      title={(
        <>
          <Icon name="drop" className="text-accent" size={18} />
          {' '}
          {t('settings:sections.general.accent.title', { defaultValue: 'Accent' })}
        </>
      )}
      description={t('settings:blocks.accent.description', {
        defaultValue: 'Color for selections, focus rings, active tabs, and primary buttons. Every option keeps text readable.',
      })}
    >
      <FieldRow
        label={t('settings:blocks.accent.label', { defaultValue: 'Accent color' })}
        status={label(normalized.accent)}
      >
        <div
          className="flex items-center gap-1.5"
          role="radiogroup"
          aria-label={t('settings:blocks.accent.label', { defaultValue: 'Accent color' })}
          data-ui="accent-picker"
          onKeyDown={handleSettingsRadioKeyDown}
          onPointerLeave={endPreview}
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) endPreview()
          }}
        >
          {ACCENT_IDS.map((id) => {
            const selected = normalized.accent === id
            const custom = id === ACCENT_CUSTOM
            return (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={selected}
                aria-label={label(id)}
                title={label(id)}
                tabIndex={selected ? 0 : -1}
                data-accent={id}
                data-selected={selected ? 'true' : 'false'}
                onPointerEnter={() => preview(id)}
                onFocus={() => preview(id)}
                onClick={() => {
                  if (!selected) onAccentChange({ accent: id, accentHue: normalized.accentHue })
                }}
                className={[
                  'flex h-7 w-7 items-center justify-center rounded-full border-2 transition-colors',
                  selected ? 'border-accent' : 'border-transparent hover:border-surface-border',
                ].join(' ')}
              >
                <span
                  aria-hidden="true"
                  className="h-[1.125rem] w-[1.125rem] rounded-full ring-1 ring-inset ring-black/10"
                  style={custom
                    ? { backgroundImage: HUE_WHEEL }
                    : { backgroundColor: swatchFor(id, normalized.accentHue) }}
                />
              </button>
            )
          })}
        </div>
      </FieldRow>
      {normalized.accent === ACCENT_CUSTOM ? (
        <FieldRow
          label={t('settings:blocks.accent.hue', { defaultValue: 'Hue' })}
          htmlFor="accent-hue"
        >
          <div className="flex items-center gap-2" data-ui="accent-hue">
            <span
              aria-hidden="true"
              className="h-4 w-4 shrink-0 rounded-full border border-surface-border"
              style={{ backgroundColor: swatchFor(ACCENT_CUSTOM, hueDraft) }}
            />
            <input
              id="accent-hue"
              type="range"
              min={0}
              max={359}
              step={1}
              value={hueDraft}
              aria-valuetext={`${hueDraft}°`}
              onChange={(event) => {
                const nextHue = Number(event.target.value)
                setHueDraft(nextHue)
                preview(ACCENT_CUSTOM, nextHue)
              }}
              onPointerUp={commitHue}
              onKeyUp={commitHue}
              onBlur={commitHue}
              data-ui-range=""
              className="w-40"
              style={{ '--range-track': HUE_TRACK }}
            />
            <span className="w-11 shrink-0 text-right text-[13px] tabular-nums text-text-primary">{hueDraft}°</span>
          </div>
        </FieldRow>
      ) : null}
    </SettingsSection>
  )
}
