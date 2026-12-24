import React from 'react'
import SettingsSection from './SettingsSection.jsx'
import PermissionRow from './PermissionRow.jsx'
import FieldRow from '../ui/FieldRow.jsx'
import Icon from '../ui/Icon.jsx'
import { useSettingsTranslator } from './settings-panel-ui-utils.mjs'
import { SETTINGS_SELECT } from './settings-controls.mjs'
import useTerminalStore from '../../store/useTerminalStore.js'
import {
  DEFAULT_TERMINAL_SETTINGS,
  TERMINAL_DEFAULT_CWD_BEHAVIOR_OPTIONS,
  availableTerminalShellOptions,
  TERMINAL_FONT_FAMILY_OPTIONS,
  normalizeTerminalSettings,
} from '../../../common/terminal/terminal-settings.mjs'

function LabeledSelect({
  id,
  value,
  options = [],
  onChange,
}) {
  return (
    <select
      id={id}
      value={value}
      onChange={(event) => onChange?.(event.target.value)}
      className={SETTINGS_SELECT}
    >
      {options.map((option) => (
        <option key={option.value} value={option.value}>{option.label}</option>
      ))}
    </select>
  )
}

// A number with its unit inside the same 28px box.
export function NumberField({
  id,
  value,
  unit = '',
  onCommit,
}) {
  const [draftValue, setDraftValue] = React.useState(String(value ?? ''))

  React.useEffect(() => {
    setDraftValue(String(value ?? ''))
  }, [value])

  return (
    <div className="flex h-7 items-center rounded-md border border-surface-border bg-surface transition-colors focus-within:border-accent/60 focus-within:ring-1 focus-within:ring-accent/20">
      <input
        id={id}
        type="number"
        value={draftValue}
        onChange={(event) => setDraftValue(event.target.value)}
        onBlur={() => onCommit?.(draftValue)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') onCommit?.(draftValue)
        }}
        className="h-full w-16 bg-transparent px-2 text-right text-[13px] tabular-nums text-text-primary outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none"
      />
      {unit ? <span className="min-w-[3.25rem] pr-2 text-[12px] text-text-muted">{unit}</span> : null}
    </div>
  )
}

export default function SettingsTerminalBlock({
  terminalSettings = DEFAULT_TERMINAL_SETTINGS,
  onChange = () => {},
}) {
  const t = useSettingsTranslator(['settings', 'core'])
  const settings = normalizeTerminalSettings(terminalSettings, DEFAULT_TERMINAL_SETTINGS)
  const fontFamilyOptions = React.useMemo(() => TERMINAL_FONT_FAMILY_OPTIONS.map((value) => ({
    value,
    label: t(`settings:blocks.terminal.fontFamilyOptions.${value}`, { defaultValue: value }),
  })), [t])
  const storedShells = useTerminalStore((state) => state.runtimeHealth?.availableShells)
  const [probedShells, setProbedShells] = React.useState(null)
  const availableShells = storedShells?.length ? storedShells : probedShells
  React.useEffect(() => {
    if (storedShells?.length || typeof window === 'undefined') return undefined
    let cancelled = false
    Promise.resolve(window.addom?.terminal?.getRuntimeHealth?.())
      .then((health) => { if (!cancelled && Array.isArray(health?.availableShells)) setProbedShells(health.availableShells) })
      .catch(() => {})
    return () => { cancelled = true }
  }, [storedShells])
  const shellOptions = React.useMemo(() => availableTerminalShellOptions(availableShells, settings.defaultShell).map((value) => ({
    value,
    label: t(`settings:blocks.terminal.shellOptions.${value.replace(/-/g, '_')}`, { defaultValue: value }),
  })), [availableShells, settings.defaultShell, t])
  const cwdBehaviorOptions = React.useMemo(() => TERMINAL_DEFAULT_CWD_BEHAVIOR_OPTIONS.map((value) => ({
    value,
    label: t(`settings:blocks.terminal.cwdBehavior.${value}`, { defaultValue: value }),
  })), [t])

  return (
    <SettingsSection
      title={<><Icon name="terminal-window" className="text-accent" size={18} /> {t('settings:blocks.terminal.title', { defaultValue: 'Terminal' })}</>}
      description={t('settings:blocks.terminal.description', {
        defaultValue: 'Choose how terminals look and where they start.',
      })}
    >
      <div className="contents" data-ui="settings-terminal-preferences">
        <FieldRow
          htmlFor="settings-terminal-font-size"
          label={t('settings:blocks.terminal.fontSizeLabel', { defaultValue: 'Font size' })}
          description={t('settings:blocks.terminal.fontSizeDescription', { defaultValue: 'Text size in new and open terminals.' })}
        >
          <NumberField
            id="settings-terminal-font-size"
            value={settings.fontSize}
            unit="px"
            onCommit={(value) => onChange({ fontSize: value })}
          />
        </FieldRow>
        <FieldRow
          htmlFor="settings-terminal-font-family"
          label={t('settings:blocks.terminal.fontFamilyLabel', { defaultValue: 'Font family' })}
          description={t('settings:blocks.terminal.fontFamilyDescription', { defaultValue: 'Font used in the terminal.' })}
        >
          <LabeledSelect
            id="settings-terminal-font-family"
            value={settings.fontFamily}
            options={fontFamilyOptions}
            onChange={(value) => onChange({ fontFamily: value })}
          />
        </FieldRow>
        <FieldRow
          htmlFor="settings-terminal-default-shell"
          label={t('settings:blocks.terminal.defaultShellLabel', { defaultValue: 'Default shell' })}
          description={t('settings:blocks.terminal.defaultShellDescription', { defaultValue: 'Default shell used when a new terminal does not explicitly request one.' })}
        >
          <LabeledSelect
            id="settings-terminal-default-shell"
            value={settings.defaultShell}
            options={shellOptions}
            onChange={(value) => onChange({ defaultShell: value })}
          />
        </FieldRow>
        <FieldRow
          htmlFor="settings-terminal-cwd-behavior"
          label={t('settings:blocks.terminal.defaultCwdBehaviorLabel', { defaultValue: 'Starting folder' })}
          description={t('settings:blocks.terminal.defaultCwdBehaviorDescription', { defaultValue: 'Where a new terminal starts when no folder is specified.' })}
        >
          <LabeledSelect
            id="settings-terminal-cwd-behavior"
            value={settings.defaultCwdBehavior}
            options={cwdBehaviorOptions}
            onChange={(value) => onChange({ defaultCwdBehavior: value })}
          />
        </FieldRow>
        <PermissionRow
          label={t('settings:blocks.terminal.copyOnSelectionLabel', { defaultValue: 'Copy on selection' })}
          description={t('settings:blocks.terminal.copyOnSelectionDescription', { defaultValue: 'Copy terminal selections to the clipboard immediately after selecting text.' })}
          enabled={settings.copyOnSelection === true}
          onToggle={() => onChange({ copyOnSelection: !settings.copyOnSelection })}
        />

        <FieldRow
          htmlFor="settings-terminal-scrollback"
          label={t('settings:blocks.terminal.scrollbackLabel', { defaultValue: 'Saved output lines' })}
          description={t('settings:blocks.terminal.scrollbackDescription', { defaultValue: 'Number of output lines kept for scrolling back.' })}
        >
            <NumberField
              id="settings-terminal-scrollback"
              value={settings.scrollback}
              unit={t('settings:blocks.terminal.scrollbackHint', { defaultValue: 'lines' })}
              onCommit={(value) => onChange({ scrollback: value })}
            />
        </FieldRow>
        <FieldRow
          htmlFor="settings-terminal-paste-threshold"
          label={t('settings:blocks.terminal.pasteConfirmationLabel', { defaultValue: 'Large paste confirmation' })}
          description={`${t('settings:blocks.terminal.pasteConfirmationDescription', { defaultValue: 'Confirm multi-line pastes once they reach this many lines.' })} ${t('settings:blocks.terminal.zeroTurnsOff', { defaultValue: '0 turns it off.' })}`}
        >
            <NumberField
              id="settings-terminal-paste-threshold"
              value={settings.pasteConfirmationLineThreshold}
              unit={t('settings:blocks.terminal.scrollbackHint', { defaultValue: 'lines' })}
              onCommit={(value) => onChange({ pasteConfirmationLineThreshold: value })}
            />
        </FieldRow>
      </div>
    </SettingsSection>
  )
}
