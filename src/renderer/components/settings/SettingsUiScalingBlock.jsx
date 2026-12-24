import React from 'react'
import { useSettingsTranslator } from './settings-panel-ui-utils.mjs'
import SettingsSection from './SettingsSection.jsx'
import SettingsApplicationZoomRow from './SettingsApplicationZoomRow.jsx'
import SettingsScaleSlider from './SettingsScaleSlider.jsx'
import SettingsSwitch from './SettingsSwitch.jsx'
import Icon from '../ui/Icon.jsx'
import FieldRow from '../ui/FieldRow.jsx'
import {
  CHAT_TYPOGRAPHY_SCALE_MAX,
  CHAT_TYPOGRAPHY_SCALE_MIN,
  CHAT_TYPOGRAPHY_SCALE_STEP,
  DEFAULT_CHAT_TYPOGRAPHY_SETTINGS,
  normalizeChatTypographySettings,
} from '../../../common/chat/chat-typography-settings.mjs'
import {
  DEFAULT_UI_SCALING_SETTINGS,
  UI_SCALING_MODE_AUTO,
  UI_SCALING_MODE_MANUAL,
  UI_SCALING_SCALE_MAX,
  UI_SCALING_SCALE_MIN,
  UI_SCALING_SCALE_STEP,
  normalizeUiScalingSettings,
} from '../../../common/ui/ui-scaling-settings.mjs'
import { applyUiScalingSettings } from '../../ui-scaling-runtime.mjs'
import { applyChatTypographySettings } from '../chat/chat-typography-settings.mjs'

export default function SettingsUiScalingBlock({
  uiScale = 1,
  uiScalingSettings = null,
  onUiScalingModeChange = () => {},
  onUiScalingScaleChange = () => {},
  onResetUiScaling = () => {},
  chatTypographySettings = null,
  onChatTypographyScaleChange = () => {},
  onResetChatTypographyScale = () => {},
}) {
  const t = useSettingsTranslator(['settings'])
  const scaling = React.useMemo(() => normalizeUiScalingSettings(uiScalingSettings), [uiScalingSettings])
  const typography = React.useMemo(
    () => normalizeChatTypographySettings(chatTypographySettings),
    [chatTypographySettings],
  )
  const matchDisplay = scaling.mode === UI_SCALING_MODE_AUTO
  const effectivePercent = Math.round(Number(uiScale || 1) * 100)
  const resetTo = t('settings:blocks.uiScaling.resetTo', { defaultValue: 'Reset to {{percent}}%', percent: 100 })
  const densityLabel = t('settings:blocks.uiScaling.density', { defaultValue: 'Interface density' })
  const textLabel = t('settings:blocks.uiScaling.chatTypographyScale', { defaultValue: 'Text size' })
  const matchLabel = t('settings:blocks.uiScaling.matchDisplay', { defaultValue: 'Match my display' })

  return (
    <SettingsSection
      title={<><Icon name="arrows-out-cardinal" className="text-accent" size={18} /> {t('settings:sections.general.uiScaling.title', { defaultValue: 'Size & zoom' })}</>}
      description={t('settings:blocks.uiScaling.description', {
        defaultValue: 'Make everything larger or smaller, choose how compact the layout is, and set the chat text size.',
      })}
    >
      <SettingsApplicationZoomRow />
      <FieldRow
        label={matchLabel}
        description={matchDisplay
          ? t('settings:blocks.uiScaling.matchDisplayOn', {
              defaultValue: 'Adjusts for screen size and system scaling. Now {{percent}}%.',
              percent: effectivePercent,
            })
          : t('settings:blocks.uiScaling.matchDisplayOff', {
              defaultValue: 'Uses the size you choose on every display.',
            })}
      >
        <SettingsSwitch
          checked={matchDisplay}
          label={matchLabel}
          dataUi="settings-ui-match-display"
          onChange={(next) => onUiScalingModeChange(next ? UI_SCALING_MODE_AUTO : UI_SCALING_MODE_MANUAL)}
        />
      </FieldRow>
      <FieldRow
        label={densityLabel}
        htmlFor="ui-density-percent"
        description={t('settings:blocks.uiScaling.densityDescription', {
          defaultValue: 'How much room the sidebar, panels, and chat column take. Lower is more compact.',
        })}
      >
        {/* While matching the display the slider shows the automatic value;
            moving it switches to a fixed density. */}
        <SettingsScaleSlider
          id="ui-density-percent"
          dataUi="settings-ui-density"
          value={matchDisplay ? Number(uiScale || 1) : scaling.scale}
          min={UI_SCALING_SCALE_MIN}
          max={UI_SCALING_SCALE_MAX}
          step={UI_SCALING_SCALE_STEP}
          defaultValue={DEFAULT_UI_SCALING_SETTINGS.scale}
          label={densityLabel}
          resetLabel={t('settings:blocks.uiScaling.reset', { defaultValue: 'Reset' })}
          canReset={!matchDisplay}
          onReset={onResetUiScaling}
          onPreview={(scale) => applyUiScalingSettings({ mode: UI_SCALING_MODE_MANUAL, scale })}
          onCommit={(scale) => onUiScalingScaleChange(scale)}
        />
      </FieldRow>
      <FieldRow
        label={textLabel}
        htmlFor="chat-text-percent"
        description={t('settings:blocks.uiScaling.chatTypographyScaleDescription', {
          defaultValue: 'Size of chat messages and the message box.',
        })}
      >
        <SettingsScaleSlider
          id="chat-text-percent"
          dataUi="settings-chat-text-size"
          value={typography.scale}
          min={CHAT_TYPOGRAPHY_SCALE_MIN}
          max={CHAT_TYPOGRAPHY_SCALE_MAX}
          step={CHAT_TYPOGRAPHY_SCALE_STEP}
          defaultValue={DEFAULT_CHAT_TYPOGRAPHY_SETTINGS.scale}
          label={textLabel}
          resetLabel={resetTo}
          onReset={onResetChatTypographyScale}
          onPreview={(scale) => applyChatTypographySettings({ ...typography, scale })}
          onCommit={(scale) => onChatTypographyScaleChange(scale)}
        />
      </FieldRow>
    </SettingsSection>
  )
}
