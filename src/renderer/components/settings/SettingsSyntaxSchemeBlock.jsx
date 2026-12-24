import React from 'react'
import { useSettingsTranslator } from './settings-panel-ui-utils.mjs'
import SettingsSection from './SettingsSection.jsx'
import Icon from '../ui/Icon.jsx'
import FieldRow from '../ui/FieldRow.jsx'
import { normalizeAppearanceSettings } from '../../../common/ui/appearance-settings.mjs'
import { SYNTAX_SCHEME_IDS } from '../../../common/ui/syntax-schemes.mjs'
import { resolveAppThemePalette } from '../../../common/ui/theme-resolver.mjs'
import { clearThemePreview, previewThemeSettings } from '../../theme/appearance-runtime.mjs'
import { handleSettingsRadioKeyDown } from './settings-radio-keyboard.mjs'

const SCHEME_LABELS = Object.freeze({ matched: 'Matched', github: 'GitHub', one: 'Atom One' })

// A three-line sample painted with a scheme's token colors.
const SAMPLE = [
  [['syntaxKeyword', 'const '], ['syntaxVariable', 'hue'], ['syntaxText', ' = '], ['syntaxString', "'warm'"]],
  [['syntaxEntity', 'paint'], ['syntaxText', '('], ['syntaxVariable', 'hue'], ['syntaxText', ', '], ['syntaxConstant', '0.8'], ['syntaxText', ')']],
  [['syntaxComment', '// make it yours']],
]

function SchemeSample({ specialized }) {
  return (
    <pre
      aria-hidden="true"
      className="overflow-hidden rounded-[5px] px-2 py-1.5 font-mono text-[10px] leading-[1.45]"
      style={{ backgroundColor: specialized.syntaxBackground }}
    >
      {SAMPLE.map((line, lineIndex) => (
        <span key={lineIndex} className="block whitespace-pre">
          {line.map(([token, text], index) => (
            <span key={index} style={{ color: specialized[token] }}>{text}</span>
          ))}
        </span>
      ))}
    </pre>
  )
}

export default function SettingsSyntaxSchemeBlock({
  appearanceSettings = null,
  backgroundToneSettings = null,
  resolvedAppearance = 'dark',
  onAppearancePatch = () => {},
}) {
  const t = useSettingsTranslator(['settings'])
  const normalized = React.useMemo(() => normalizeAppearanceSettings(appearanceSettings), [appearanceSettings])
  const schemes = React.useMemo(() => SYNTAX_SCHEME_IDS.map((id) => ({
    id,
    specialized: resolveAppThemePalette({
      appearance: resolvedAppearance,
      backgroundTone: backgroundToneSettings,
      appearanceSettings: { ...normalized, syntax: id },
    }).specialized,
  })), [backgroundToneSettings, normalized, resolvedAppearance])
  const endPreview = React.useCallback(() => { clearThemePreview() }, [])
  React.useEffect(() => endPreview, [endPreview])
  const label = (id) => t(`settings:blocks.syntaxScheme.schemes.${id}`, { defaultValue: SCHEME_LABELS[id] })

  return (
    <SettingsSection
      title={(
        <>
          <Icon name="code" className="text-accent" size={18} />
          {' '}
          {t('settings:sections.general.syntaxScheme.title', { defaultValue: 'Code highlighting' })}
        </>
      )}
      description={t('settings:blocks.syntaxScheme.description', {
        defaultValue: 'Colors for code in chat and in the editor. Matched follows your theme, tone, and accent.',
      })}
    >
      <FieldRow
        layout="stack"
        label={t('settings:blocks.syntaxScheme.label', { defaultValue: 'Color scheme' })}
        description={t('settings:blocks.syntaxScheme.hint', {
          defaultValue: 'Every scheme keeps code readable on its background.',
        })}
      >
        <div
          className="grid grid-cols-4 gap-2"
          role="radiogroup"
          aria-label={t('settings:blocks.syntaxScheme.label', { defaultValue: 'Color scheme' })}
          data-ui="syntax-scheme-picker"
          onKeyDown={handleSettingsRadioKeyDown}
          onPointerLeave={endPreview}
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) endPreview()
          }}
        >
          {schemes.map(({ id, specialized }) => {
            const selected = normalized.syntax === id
            return (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={selected}
                aria-label={label(id)}
                tabIndex={selected ? 0 : -1}
                data-syntax-scheme={id}
                data-selected={selected ? 'true' : 'false'}
                onPointerEnter={() => previewThemeSettings({ appearance: { syntax: id } })}
                onFocus={() => previewThemeSettings({ appearance: { syntax: id } })}
                onClick={() => !selected && onAppearancePatch({ syntax: id })}
                className={[
                  'flex min-w-0 flex-col gap-1.5 rounded-md border p-1.5 text-left transition-colors',
                  selected
                    ? 'border-accent bg-surface-panel text-text-primary'
                    : 'border-surface-border bg-surface text-text-secondary hover:border-accent/40 hover:text-text-primary',
                ].join(' ')}
              >
                <SchemeSample specialized={specialized} />
                <span className="truncate px-0.5 text-[12px] font-medium leading-none">{label(id)}</span>
              </button>
            )
          })}
        </div>
      </FieldRow>
    </SettingsSection>
  )
}
