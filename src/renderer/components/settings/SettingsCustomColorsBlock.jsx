import React from 'react'
import { useSettingsTranslator } from './settings-panel-ui-utils.mjs'
import { formatNumber } from '../../i18n/formatters.mjs'
import SettingsSection from './SettingsSection.jsx'
import Icon from '../ui/Icon.jsx'
import FieldRow from '../ui/FieldRow.jsx'
import useSettingsStore from '../../store/useSettingsStore.js'
import { normalizeAppearanceSettings } from '../../../common/ui/appearance-settings.mjs'
import { backgroundToneSettingsKey, resolveActiveBackgroundToneId } from '../../../common/ui/background-tone-settings.mjs'
import { contrastRatio } from '../../../common/ui/color-math.mjs'
import {
  POLARITY_KEYS,
  REGION_SURFACE_KEYS,
  THEME_OVERRIDE_KEYS,
  findUnreadableText,
  keepSurfacePolarity,
  resolveRegionSurface,
  selectToneOverrides,
  weakestTextContrastWithRegions,
  withToneOverrides,
} from '../../../common/ui/theme-overrides.mjs'
import { resolveAppThemePalette } from '../../../common/ui/theme-resolver.mjs'
import { clearThemePreview, previewThemeSettings } from '../../theme/appearance-runtime.mjs'
import { SETTINGS_BUTTON } from './settings-controls.mjs'
import { TONE_LABEL_DEFAULTS } from './background-tone-labels.mjs'

const KEY_LABELS = Object.freeze({
  surface: 'Background',
  surfacePanel: 'Panels',
  surfaceBorder: 'Borders',
  surfaceTopBar: 'Top bar',
  surfaceHeader: 'Headers',
  surfaceSidebar: 'Project list',
  surfaceSidePanel: 'Side panel',
  textPrimary: 'Primary text',
  textSecondary: 'Secondary text',
  textMuted: 'Muted text',
  accent: 'Accent',
  success: 'Success',
  warning: 'Warning',
  danger: 'Danger',
})

// What each color is checked against, so custom colors show their legibility.
// Text, accent and status colors are measured on the weakest surface they sit on (page, editor,
// panels and any region with its own color); background rows show primary text on them.
const CONTRAST_PAIRS = Object.freeze({
  surface: ['textPrimary', 'self-as-background'],
  surfacePanel: ['textPrimary', 'self-as-background'],
  surfaceTopBar: ['textPrimary', 'self-as-background'],
  surfaceHeader: ['textPrimary', 'self-as-background'],
  surfaceSidebar: ['textPrimary', 'self-as-background'],
  surfaceSidePanel: ['textPrimary', 'self-as-background'],
  textPrimary: ['text-surfaces'],
  textSecondary: ['text-surfaces'],
  textMuted: ['text-surfaces'],
  accent: ['text-surfaces'],
  success: ['text-surfaces'],
  warning: ['text-surfaces'],
  danger: ['text-surfaces'],
})

// An unset region shows the Background it currently takes.
const valueOf = (colors, key) => (REGION_SURFACE_KEYS.includes(key) ? resolveRegionSurface(colors, key) : colors[key])

const COMMIT_DELAY_MS = 450
const HEX_PATTERN = /^#?[0-9a-f]{6}$/i

function ContrastBadge({ ratio, t }) {
  const passes = ratio >= 4.5
  const value = formatNumber(ratio, { minimumFractionDigits: 1, maximumFractionDigits: 1 })
  return (
    <span
      className={[
        'shrink-0 whitespace-nowrap rounded-full border px-1.5 py-px text-[10px] font-medium tabular-nums',
        passes ? 'border-success-border text-success' : 'border-warning-border text-warning',
      ].join(' ')}
      title={t('settings:blocks.customColors.contrastHint', { defaultValue: 'Contrast ratio; 4.5:1 or more meets WCAG AA for text.' })}
    >
      {passes
        ? t('settings:blocks.customColors.contrastPass', { defaultValue: 'Readable {{ratio}}:1', ratio: value })
        : t('settings:blocks.customColors.contrastLow', { defaultValue: 'Low {{ratio}}:1', ratio: value })}
    </span>
  )
}

function normalizeTypedHex(text) {
  const trimmed = String(text || '').trim()
  return HEX_PATTERN.test(trimmed) ? `#${trimmed.replace(/^#/, '').toLowerCase()}` : null
}

// The hex field saves on Enter, on leaving the field, or when Settings closes
// (see onTyped); Escape cancels the edit and restores the saved color.
function ColorRow({ colorKey, value, overridden, ratio, label, note, onDraft, onTyped, onReset, t }) {
  const [hexDraft, setHexDraft] = React.useState(value)
  const cancelledRef = React.useRef(false)
  React.useEffect(() => { setHexDraft(value) }, [value])
  const commitHex = () => {
    onTyped(colorKey, null)
    if (cancelledRef.current) {
      cancelledRef.current = false
      return
    }
    const next = normalizeTypedHex(hexDraft)
    if (!next) {
      setHexDraft(value)
      return
    }
    if (next !== value) onDraft(colorKey, next, { immediate: true })
  }
  return (
    <div className="py-1.5" data-ui="custom-color-row" data-color-key={colorKey}>
      <div className="flex items-center gap-2">
        <input
          type="color"
          value={value}
          aria-label={label}
          onChange={(event) => onDraft(colorKey, event.target.value)}
          className="h-6 w-6 shrink-0 cursor-pointer rounded-md border border-surface-border bg-transparent p-0"
        />
        <span className="min-w-0 flex-1 truncate text-[13px] text-text-primary">{label}</span>
        {/* Theme colors always pass; the ratio shows once a color is changed, or when it is low.
            It sits before the hex field, so every field stays at the row's right edge. */}
        {ratio != null && (overridden || ratio < 4.5) ? <ContrastBadge ratio={ratio} t={t} /> : null}
        <input
          type="text"
          value={hexDraft}
          spellCheck={false}
          aria-label={`${label} hex`}
          onChange={(event) => {
            setHexDraft(event.target.value)
            const typed = normalizeTypedHex(event.target.value)
            onTyped(colorKey, typed && typed !== value ? typed : null)
          }}
          onBlur={commitHex}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              commitHex()
            } else if (event.key === 'Escape') {
              event.preventDefault()
              event.stopPropagation()
              cancelledRef.current = true
              onTyped(colorKey, null)
              setHexDraft(value)
              event.currentTarget.blur()
            }
          }}
          className="h-7 w-[5.5rem] shrink-0 rounded-md border border-surface-border bg-surface px-2 font-mono text-[12px] text-text-primary outline-none focus:border-accent"
        />
        {/* The reset slot keeps its width, so the hex fields line up. */}
        <span className="flex w-6 shrink-0 justify-center">
          {overridden ? (
            <button
              type="button"
              onClick={() => onReset(colorKey)}
              aria-label={t('settings:blocks.customColors.resetColor', { defaultValue: 'Reset' })}
              title={t('settings:blocks.customColors.resetColor', { defaultValue: 'Reset' })}
              className="flex h-6 w-6 items-center justify-center rounded-md text-text-muted hover:bg-surface-panel hover:text-text-primary"
            >
              <Icon name="arrow-counter-clockwise" size={13} />
            </button>
          ) : null}
        </span>
      </div>
      {note ? <p className="pl-8 pt-0.5 text-[12px] text-text-muted" data-ui="custom-color-note">{note}</p> : null}
    </div>
  )
}

function ThemeFileRow({ t }) {
  const [busy, setBusy] = React.useState(false)
  const [message, setMessage] = React.useState(null)
  const run = async (action) => {
    const api = window?.addom?.settings
    if (busy || !api) return
    setBusy(true)
    setMessage(null)
    try {
      const result = action === 'export'
        ? await api.exportTheme('', { title: t('settings:blocks.customColors.exportDialogTitle', { defaultValue: 'Export ADDOM theme' }) })
        : await api.importTheme({ title: t('settings:blocks.customColors.importDialogTitle', { defaultValue: 'Import ADDOM theme' }) })
      if (result?.cancelled) return
      if (!result?.ok) {
        setMessage({ tone: 'danger', text: t(`settings:blocks.customColors.errors.${result?.error || 'failed'}`, {
          defaultValue: 'That file could not be used as a theme.',
        }) })
        return
      }
      if (action === 'import' && result.settings) useSettingsStore.getState().cacheCoreSettings(result.settings)
      setMessage({ tone: 'success', text: action === 'export'
        ? t('settings:blocks.customColors.exported', { defaultValue: 'Saved to {{path}}', path: result.filePath })
        : t('settings:blocks.customColors.imported', { defaultValue: 'Applied {{name}}', name: result.name || 'theme' }) })
    } catch {
      setMessage({ tone: 'danger', text: t('settings:blocks.customColors.errors.failed', { defaultValue: 'That file could not be used as a theme.' }) })
    } finally {
      setBusy(false)
    }
  }
  return (
    <FieldRow
      label={t('settings:blocks.customColors.themeFile', { defaultValue: 'Theme file' })}
      description={t('settings:blocks.customColors.themeFileDescription', {
        defaultValue: 'Save your tones, accent, contrast, code colors, and custom colors to share or restore later. Light/dark mode is not included.',
      })}
    >
      <div className="flex flex-col items-end gap-1.5" data-ui="theme-file">
        <div className="flex gap-2">
          <button type="button" disabled={busy} onClick={() => void run('import')} className={SETTINGS_BUTTON}>
            {t('settings:blocks.customColors.import', { defaultValue: 'Import theme…' })}
          </button>
          <button type="button" disabled={busy} onClick={() => void run('export')} className={SETTINGS_BUTTON}>
            {t('settings:blocks.customColors.export', { defaultValue: 'Export theme…' })}
          </button>
        </div>
        {message ? (
          <p role="status" className={`max-w-xs break-all text-right text-[12px] ${message.tone === 'danger' ? 'text-danger-soft' : 'text-text-secondary'}`}>
            {message.text}
          </p>
        ) : null}
      </div>
    </FieldRow>
  )
}

export default function SettingsCustomColorsBlock({
  appearanceSettings = null,
  backgroundToneSettings = null,
  resolvedAppearance = 'dark',
  onAppearancePatch = () => {},
}) {
  const t = useSettingsTranslator(['settings'])
  const mode = resolvedAppearance === 'light' ? 'light' : 'dark'
  // Custom colors belong to one tone of one mode; the editor works on the active one.
  const tone = resolveActiveBackgroundToneId(backgroundToneSettings || undefined, mode)
  const normalized = React.useMemo(() => normalizeAppearanceSettings(appearanceSettings), [appearanceSettings])
  const [draft, setDraft] = React.useState(() => selectToneOverrides(normalized.overrides, mode, tone))
  React.useEffect(() => { setDraft(selectToneOverrides(normalized.overrides, mode, tone)) }, [mode, tone, normalized.overrides])
  // Every tone's saved overrides, updated as soon as a save is sent, so a save
  // for one tone never brings back an older value of another.
  const latestRef = React.useRef(normalized.overrides)
  React.useEffect(() => { latestRef.current = normalized.overrides }, [normalized.overrides])
  const timerRef = React.useRef(null)
  // The edit waiting for the save delay, with the mode and tone it belongs to;
  // flushed instead of dropped when either changes or Settings closes.
  const pendingRef = React.useRef(null)
  // Valid hex values typed but not yet confirmed, saved on the same occasions.
  const typedRef = React.useRef({ mode, tone, values: {} })
  const trackTyped = React.useCallback((colorKey, hex) => {
    const same = typedRef.current.mode === mode && typedRef.current.tone === tone
    const values = { ...(same ? typedRef.current.values : {}) }
    if (hex) values[colorKey] = hex
    else delete values[colorKey]
    typedRef.current = { mode, tone, values }
  }, [mode, tone])

  const resolveFor = React.useCallback((targetMode, targetTone, toneOverrides) => resolveAppThemePalette({
    appearance: targetMode,
    backgroundTone: { ...(backgroundToneSettings || {}), [backgroundToneSettingsKey(targetMode)]: targetTone },
    appearanceSettings: { ...normalized, overrides: withToneOverrides(latestRef.current, targetMode, targetTone, toneOverrides) },
  }).colors, [backgroundToneSettings, normalized])
  const baseColors = React.useMemo(() => resolveFor(mode, tone, {}), [mode, tone, resolveFor])
  const colors = React.useMemo(() => resolveFor(mode, tone, draft), [draft, mode, tone, resolveFor])
  const unreadable = React.useMemo(() => findUnreadableText(colors), [colors])

  const cancelPending = React.useCallback(() => {
    if (timerRef.current) window.clearTimeout(timerRef.current)
    timerRef.current = null
    pendingRef.current = null
  }, [])
  // A set that leaves primary or secondary text under 3:1 is neither shown on
  // the app nor saved, so Settings always stays readable.
  const commit = React.useCallback((toneOverrides, targetMode = mode, targetTone = tone) => {
    if (pendingRef.current?.mode === targetMode && pendingRef.current?.tone === targetTone) cancelPending()
    clearThemePreview()
    if (findUnreadableText(resolveFor(targetMode, targetTone, toneOverrides)).length > 0) return
    latestRef.current = withToneOverrides(latestRef.current, targetMode, targetTone, toneOverrides)
    onAppearancePatch({ overrides: latestRef.current })
  }, [cancelPending, mode, onAppearancePatch, resolveFor, tone])

  // Custom colors preview at once and save after a short pause.
  const updateDraft = React.useCallback((colorKey, color, { immediate = false } = {}) => {
    const next = { ...draft, [colorKey]: color }
    setDraft(next)
    cancelPending()
    if (findUnreadableText(resolveFor(mode, tone, next)).length > 0) {
      clearThemePreview()
      return
    }
    previewThemeSettings({ appearance: { overrides: withToneOverrides(latestRef.current, mode, tone, next) } })
    if (immediate) {
      commit(next)
      return
    }
    pendingRef.current = { mode, tone, overrides: next }
    timerRef.current = window.setTimeout(() => commit(next, mode, tone), COMMIT_DELAY_MS)
  }, [cancelPending, commit, draft, mode, resolveFor, tone])
  const resetKey = React.useCallback((colorKey) => {
    const rest = { ...draft }
    delete rest[colorKey]
    setDraft(rest)
    commit(rest)
  }, [commit, draft])
  const undo = React.useCallback(() => {
    cancelPending()
    clearThemePreview()
    setDraft(selectToneOverrides(latestRef.current, mode, tone))
  }, [cancelPending, mode, tone])

  // Switching mode (by hand, by the system or by the schedule), switching tone,
  // or closing Settings saves what is still pending for the tone being left: a
  // picked color inside the save delay and any valid hex typed but not yet confirmed.
  const flushRef = React.useRef(null)
  flushRef.current = () => {
    const pending = pendingRef.current
    const typed = typedRef.current
    if (timerRef.current) window.clearTimeout(timerRef.current)
    timerRef.current = null
    pendingRef.current = null
    typedRef.current = { mode, tone, values: {} }
    // Runs after the mode or tone has changed, so each value is saved for the
    // tone it was picked or typed in, never for the current one.
    const typedValues = Object.keys(typed.values).length > 0 ? typed.values : null
    const sameSlot = pending && pending.mode === typed.mode && pending.tone === typed.tone
    if (pending && (!typedValues || !sameSlot)) commit(pending.overrides, pending.mode, pending.tone)
    if (typedValues) {
      const base = sameSlot ? pending.overrides : selectToneOverrides(latestRef.current, typed.mode, typed.tone)
      commit({ ...base, ...typedValues }, typed.mode, typed.tone)
    }
    if (!pending && !typedValues) clearThemePreview()
  }
  React.useEffect(() => () => flushRef.current?.(), [mode, tone])

  const ratioFor = (key) => {
    const pair = CONTRAST_PAIRS[key]
    if (!pair) return null
    if (pair[0] === 'text-surfaces') return weakestTextContrastWithRegions(colors[key], colors)
    return pair[1] === 'self-as-background'
      ? contrastRatio(colors[pair[0]], valueOf(colors, key))
      : contrastRatio(colors[key], colors[pair[0]])
  }
  // Backgrounds stay on their mode's side; say so when a pick was moved.
  const noteFor = (key) => {
    if (!POLARITY_KEYS.includes(key) || !draft[key] || keepSurfacePolarity(draft[key], mode) === draft[key]) return null
    return mode === 'light'
      ? t('settings:blocks.customColors.adjustedLight', { defaultValue: 'Lightened to {{color}} so text stays readable in the light theme.', color: colors[key] })
      : t('settings:blocks.customColors.adjustedDark', { defaultValue: 'Darkened to {{color}} so text stays readable in the dark theme.', color: colors[key] })
  }
  const customCount = Object.keys(draft).length
  const [editing, setEditing] = React.useState(false)
  const listOpen = editing || unreadable.length > 0
  const changedFromSaved = JSON.stringify(draft) !== JSON.stringify(selectToneOverrides(latestRef.current, mode, tone))
  const toneName = t(`settings:blocks.backgroundTone.tones.${tone}`, { defaultValue: TONE_LABEL_DEFAULTS[tone] || tone })

  return (
    <SettingsSection
      title={(
        <>
          <Icon name="eyedropper" className="text-accent" size={18} />
          {' '}
          {t('settings:sections.general.customColors.title', { defaultValue: 'Custom colors' })}
        </>
      )}
      description={t('settings:blocks.customColors.description', {
        defaultValue: 'Fine-tune individual colors. Custom colors win over tone, accent, and contrast, so check the contrast badges.',
      })}
    >
      <FieldRow
        label={t('settings:blocks.customColors.toneColors', { defaultValue: '{{tone}} colors', tone: toneName })}
        description={t('settings:blocks.customColors.toneHint', {
          defaultValue: 'Each tone keeps its own custom colors. Pick another tone to edit its set.',
        })}
        status={customCount > 0
          ? t('settings:blocks.customColors.customized', {
              defaultValue: '{count, plural, one {# color customized} other {# colors customized}}',
              count: customCount,
            })
          : null}
      >
        <button
          type="button"
          aria-expanded={listOpen}
          onClick={() => setEditing((open) => !open)}
          className={SETTINGS_BUTTON}
          data-ui="custom-colors-toggle"
        >
          {listOpen
            ? t('settings:blocks.customColors.done', { defaultValue: 'Done' })
            : t('settings:blocks.customColors.edit', { defaultValue: 'Edit colors' })}
        </button>
      </FieldRow>
      {listOpen ? (
        <div className="flex flex-col pb-3" data-ui="custom-colors">
          {unreadable.length > 0 ? (
            <div
              role="alert"
              data-ui="custom-colors-unreadable"
              className="mb-2 flex flex-wrap items-center gap-2 rounded-md border border-warning-border bg-warning-bg px-2.5 py-1.5 text-[12px] text-warning-soft"
            >
              <span className="min-w-0 flex-1">
                {t('settings:blocks.customColors.unreadable', {
                  defaultValue: 'These colors would make text hard to read (under 3:1), so they are not applied or saved.',
                })}
              </span>
              {changedFromSaved ? (
                <button type="button" onClick={undo} className="rounded border border-warning-border px-2 py-0.5 font-medium hover:bg-surface-panel">
                  {t('settings:blocks.customColors.undo', { defaultValue: 'Undo' })}
                </button>
              ) : null}
            </div>
          ) : null}
          <div className="grid grid-cols-1 gap-x-8 md:grid-cols-2">
          {THEME_OVERRIDE_KEYS.map((key) => (
            <ColorRow
              key={key}
              colorKey={key}
              value={valueOf(colors, key) || valueOf(baseColors, key)}
              overridden={Object.prototype.hasOwnProperty.call(draft, key)}
              ratio={ratioFor(key)}
              label={t(`settings:blocks.customColors.keys.${key}`, { defaultValue: KEY_LABELS[key] })}
              note={noteFor(key)}
              onDraft={updateDraft}
              onTyped={trackTyped}
              onReset={resetKey}
              t={t}
            />
          ))}
          </div>
          {customCount > 0 ? (
            <button
              type="button"
              onClick={() => { cancelPending(); setDraft({}); commit({}) }}
              className={`${SETTINGS_BUTTON} mt-2 self-start`}
            >
              {t('settings:blocks.customColors.resetAll', { defaultValue: 'Reset all custom colors' })}
            </button>
          ) : null}
        </div>
      ) : null}
      <ThemeFileRow t={t} />
    </SettingsSection>
  )
}
