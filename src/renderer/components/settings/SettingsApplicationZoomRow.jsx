import React from 'react'
import FieldRow from '../ui/FieldRow.jsx'
import useSettingsStore from '../../store/useSettingsStore.js'
import SettingsScaleSlider from './SettingsScaleSlider.jsx'
import { primaryModifierLabel } from '../../utils/primary-shortcut.mjs'
import { useSettingsTranslator } from './settings-panel-ui-utils.mjs'
import {
  DEFAULT_UI_ZOOM_FACTOR,
  normalizeUiZoomFactor,
  UI_ZOOM_MAX,
  UI_ZOOM_MIN,
  UI_ZOOM_STEP,
} from '../../../common/ui/application-zoom.mjs'

// Zoom rescales the whole page, slider included, so it is applied on release
// rather than while dragging.
export default function SettingsApplicationZoomRow() {
  const t = useSettingsTranslator(['settings'])
  const factor = useSettingsStore((state) => normalizeUiZoomFactor(state.coreSettings?.uiZoomFactor))
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState('')
  const label = t('settings:blocks.uiScaling.applicationZoom', { defaultValue: 'Application zoom' })
  const commit = async (value) => {
    const normalized = normalizeUiZoomFactor(value, factor)
    if (normalized === factor || busy) return
    setBusy(true)
    setError('')
    try {
      const settings = await window.addom.settings.set({ uiZoomFactor: normalized })
      useSettingsStore.getState().cacheCoreSettings(settings)
    } catch {
      setError(t('settings:blocks.uiScaling.applicationZoomSaveFailed', { defaultValue: 'Could not save application zoom. Try again.' }))
    } finally {
      setBusy(false)
    }
  }
  return (
    <FieldRow
      label={label}
      htmlFor="application-zoom-percent"
      description={t('settings:blocks.uiScaling.applicationZoomDescription', {
        modifier: primaryModifierLabel(),
        defaultValue: 'Enlarge the entire interface. Use {{modifier}} + plus, minus, or 0 to zoom in, out, or reset.',
      })}
    >
      <SettingsScaleSlider
        id="application-zoom-percent"
        dataUi="settings-application-zoom"
        value={factor}
        min={UI_ZOOM_MIN}
        max={UI_ZOOM_MAX}
        step={UI_ZOOM_STEP}
        defaultValue={DEFAULT_UI_ZOOM_FACTOR}
        label={label}
        disabled={busy}
        resetLabel={t('settings:blocks.uiScaling.resetTo', { defaultValue: 'Reset to {{percent}}%', percent: Math.round(DEFAULT_UI_ZOOM_FACTOR * 100) })}
        onCommit={(value) => void commit(value)}
      />
      {error ? <p role="alert" className="basis-full text-right text-[12px] text-danger-soft">{error}</p> : null}
    </FieldRow>
  )
}
