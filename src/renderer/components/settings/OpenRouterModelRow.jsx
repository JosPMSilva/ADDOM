import React from 'react'
import { useSettingsTranslator } from './settings-panel-ui-utils.mjs'
import SettingsSwitch from './SettingsSwitch.jsx'

function OpenRouterModelRow({ model, namespace, onToggleVisibility }) {
  const t = useSettingsTranslator(['settings'])
  const effectiveVisible = model.visibilityBaseVisible

  return (
    <div className="flex min-h-[48px] items-center gap-3 border-b border-divider py-2 last:border-b-0">
      <span className="min-w-0 flex-1">
        <span className="block truncate text-xs font-medium text-text-primary">{model.label || model.id}</span>
        <span className="mt-0.5 block truncate font-mono text-[10px] text-text-muted">{model.id}</span>
      </span>
      <SettingsSwitch
        checked={effectiveVisible}
        label={t('settings:blocks.openRouterCatalogVisibility.modelRow.visibilityAriaLabel', {
          defaultValue: '{{label}} visibility',
          label: model.label || model.id,
        })}
        onChange={(next) => onToggleVisibility(model.id, namespace, next)}
      />
    </div>
  )
}

const MemoOpenRouterModelRow = React.memo(OpenRouterModelRow)
MemoOpenRouterModelRow.displayName = 'MemoOpenRouterModelRow'

export { OpenRouterModelRow }
export default MemoOpenRouterModelRow
