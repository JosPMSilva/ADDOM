import React from 'react'
import { useSettingsTranslator } from './settings-panel-ui-utils.mjs'
import SettingsSection from './SettingsSection.jsx'
import Icon from '../ui/Icon.jsx'
import FieldRow from '../ui/FieldRow.jsx'
import { normalizeAppearanceSettings } from '../../../common/ui/appearance-settings.mjs'
import {
  CODE_FONT_IDS,
  UI_FONT_IDS,
  fontDisplayName,
  fontSampleStack,
} from '../../../common/ui/font-settings.mjs'
import { handleSettingsRadioKeyDown } from './settings-radio-keyboard.mjs'

// Three welcome lines in the current highlighting colors.
const CODE_SAMPLE = [
  [['keyword', 'let '], ['variable', 'who'], ['text', ' = '], ['string', "'world'"]],
  [['entity', 'hello'], ['text', '('], ['variable', 'who'], ['text', ', '], ['constant', '2026'], ['text', ')']],
  [['comment', '// welcome aboard']],
]

function CodeFontSample({ stack }) {
  return (
    <pre
      aria-hidden="true"
      className="overflow-hidden rounded-[5px] px-2 py-1.5 text-[10px] leading-[1.45]"
      style={{ fontFamily: stack, backgroundColor: 'var(--color-syntax-background)' }}
    >
      {CODE_SAMPLE.map((line, lineIndex) => (
        <span key={lineIndex} className="block whitespace-pre">
          {line.map(([token, text], index) => (
            <span key={index} style={{ color: `var(--color-syntax-${token})` }}>{text}</span>
          ))}
        </span>
      ))}
    </pre>
  )
}

function CodeFontPicker({ ids, value, label, onSelect, translatedName }) {
  return (
    <div
      className="grid grid-cols-4 gap-2"
      role="radiogroup"
      aria-label={label}
      data-ui="code-font-picker"
      onKeyDown={handleSettingsRadioKeyDown}
    >
      {ids.map((id) => {
        const selected = value === id
        const name = fontDisplayName('code', id) || translatedName(id)
        return (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={name}
            title={name}
            tabIndex={selected ? 0 : -1}
            data-font-option={id}
            data-selected={selected ? 'true' : 'false'}
            onClick={() => !selected && onSelect(id)}
            className={[
              'flex min-w-0 flex-col gap-1.5 rounded-md border p-1.5 text-left transition-colors',
              selected
                ? 'border-accent bg-surface-panel text-text-primary'
                : 'border-surface-border bg-surface text-text-secondary hover:border-accent/40 hover:text-text-primary',
            ].join(' ')}
          >
            {/* The default card uses the shipped stack, whatever is applied right now. */}
            <CodeFontSample stack={fontSampleStack('code', id) || 'var(--font-default-mono)'} />
            <span className="truncate px-0.5 text-[12px] font-medium leading-none">{name}</span>
          </button>
        )
      })}
    </div>
  )
}

// One dropdown; each font's name is written in that font, so the list previews the change.
// A customizable select (appearance: base-select, Chrome 135+) styles each option; it stays a real select.
function FontSelect({ kind, ids, value, label, onSelect, translatedName }) {
  const defaultStack = kind === 'code' ? 'var(--font-default-mono)' : 'var(--font-default-sans)'
  const stackFor = (id) => fontSampleStack(kind, id) || defaultStack
  const selectRef = React.useRef(null)
  const optionNames = ids.map((id) => fontDisplayName(kind, id) || translatedName(id))
  const optionNamesKey = optionNames.join('\n')
  // Each font puts a little blank space before its first letter, so names in different fonts start
  // a fraction of a pixel apart. Measure that space and pull each name back by it.
  React.useEffect(() => {
    const select = selectRef.current
    const context = typeof document !== 'undefined' ? document.createElement('canvas').getContext?.('2d') : null
    if (!select || !context) return undefined
    let cancelled = false
    const align = () => {
      if (cancelled) return
      for (const option of select.options) {
        const style = window.getComputedStyle(option)
        // Measured at ten times the size: canvas reports whole pixels.
        context.font = `${style.fontWeight} ${Number.parseFloat(style.fontSize) * 10}px ${style.fontFamily}`
        const inkLeft = context.measureText(option.textContent || '').actualBoundingBoxLeft / 10
        const padding = Number.parseFloat(style.getPropertyValue('--font-option-padding')) || 10
        option.style.paddingInlineStart = Number.isFinite(inkLeft) ? `${padding + inkLeft}px` : ''
      }
    }
    // Fonts nobody uses yet are not loaded, and canvas would measure the fallback; load each
    // option's font first (FontFaceSet.load, MDN, read 2026-11-19).
    const loads = [...select.options].map((option) => {
      const style = window.getComputedStyle(option)
      return document.fonts?.load?.(`${style.fontWeight} ${style.fontSize} ${style.fontFamily}`, option.textContent || '')
        ?.catch(() => [])
    })
    void Promise.all(loads).then(align)
    return () => { cancelled = true }
  }, [ids, value, optionNamesKey])
  return (
    <select
      ref={selectRef}
      id={`${kind}-font-select`}
      aria-label={label}
      value={value}
      onChange={(event) => onSelect(event.target.value)}
      data-ui={`${kind}-font-select`}
      className="settings-select"
      style={{ fontFamily: stackFor(value) }}
    >
      {ids.map((id, index) => (
        <option key={id} value={id} data-font-option={id} style={{ fontFamily: stackFor(id) }}>
          {optionNames[index]}
        </option>
      ))}
    </select>
  )
}

export default function SettingsFontBlock({ appearanceSettings = null, onAppearancePatch = () => {} }) {
  const t = useSettingsTranslator(['settings'])
  const normalized = React.useMemo(() => normalizeAppearanceSettings(appearanceSettings), [appearanceSettings])
  const uiLabel = t('settings:blocks.fonts.uiLabel', { defaultValue: 'Interface font' })
  const codeLabel = t('settings:blocks.fonts.codeLabel', { defaultValue: 'Code font' })
  const translatedName = (id) => (id === 'system'
    ? t('settings:blocks.fonts.system', { defaultValue: 'System' })
    : t('settings:blocks.fonts.default', { defaultValue: 'Default' }))

  return (
    <SettingsSection
      title={(
        <>
          <Icon name="text-aa" className="text-accent" size={18} />
          {' '}
          {t('settings:sections.general.fonts.title', { defaultValue: 'Fonts' })}
        </>
      )}
      description={t('settings:blocks.fonts.description', {
        defaultValue: 'System uses the fonts of your operating system. A missing font falls back to the next one.',
      })}
    >
      <FieldRow
        label={uiLabel}
        htmlFor="ui-font-select"
        description={t('settings:blocks.fonts.uiHint', {
          defaultValue: 'Chat, sidebar, menus, and settings. Default is the system font (Segoe UI on Windows).',
        })}
      >
        <FontSelect
          kind="ui"
          ids={UI_FONT_IDS}
          value={normalized.uiFont}
          label={uiLabel}
          translatedName={translatedName}
          onSelect={(id) => onAppearancePatch({ uiFont: id })}
        />
      </FieldRow>
      <FieldRow
        layout="stack"
        label={codeLabel}
        description={t('settings:blocks.fonts.codeHint', { defaultValue: 'The editor, plus code blocks, inline code, and commands in chat.' })}
      >
        <CodeFontPicker
          ids={CODE_FONT_IDS}
          value={normalized.codeFont}
          label={codeLabel}
          translatedName={translatedName}
          onSelect={(id) => onAppearancePatch({ codeFont: id })}
        />
      </FieldRow>
    </SettingsSection>
  )
}
