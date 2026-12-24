import React from 'react'
import Icon from '../ui/Icon.jsx'
import PointerMenu from '../ui/PointerMenu.jsx'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import { usePanelLauncher } from './use-panel-launcher.mjs'
import { useShallow } from 'zustand/react/shallow'
import useAppStore from '../../store/useAppStore.js'

// Mounted only while the "+" menu is open so closed area headers do not subscribe to every
// launcher store or fire thread reads on every switch.
function PanelAddMenu({ menu, label, onClose, onBeforeOpen }) {
  const { items: allItems, open } = usePanelLauncher()
  // What is already a tab is not offered again; the tab row already shows it.
  const openKeys = useAppStore(useShallow((s) => s.chatCompanionViews.map((view) => view.key)))
  const items = allItems.filter((item) => !item.viewKey || !openKeys.includes(item.viewKey))
  if (items.length === 0) return null
  return (
    <PointerMenu
      menu={menu}
      items={items.map(({ id, icon, label: itemLabel, detail, preview, disabled }) => ({ id, icon, label: itemLabel, detail: detail || preview?.text || '', disabled }))}
      label={label}
      dataUi="panel-add-menu"
      size={{ width: 260, height: 40 + items.length * 32 }}
      onClose={onClose}
      onSelect={(id) => {
        onClose(false)
        onBeforeOpen?.()
        open(id)
      }}
    />
  )
}

/**
 * The "+" after an area's tabs: a menu of what the panel can open, each with its state. A pick
 * opens in this area (the area's view takes focus first), or brings an open tab to the front.
 */
export default function PanelAddButton({ className = '', onBeforeOpen }) {
  const { t } = useRendererTranslation(['core'])
  const [menu, setMenu] = React.useState(null)
  const label = t('core:panelLauncher.add', { defaultValue: 'Open in panel' })
  const toggle = (event) => {
    if (menu) { setMenu(null); return }
    const trigger = event.currentTarget
    const rect = trigger.getBoundingClientRect()
    setMenu({ point: { x: rect.left, y: rect.bottom + 4 }, anchor: trigger, trigger })
  }
  const close = (restoreFocus) => {
    const anchor = menu?.anchor
    setMenu(null)
    if (restoreFocus) anchor?.focus?.()
  }
  return (
    <>
      <button
        type="button"
        data-ui="panel-add"
        aria-label={label}
        title={menu ? undefined : label}
        aria-haspopup="menu"
        aria-expanded={Boolean(menu)}
        onClick={toggle}
        className={className}
      >
        <Icon name="plus" size={14} />
      </button>
      {menu ? <PanelAddMenu menu={menu} label={label} onClose={close} onBeforeOpen={onBeforeOpen} /> : null}
    </>
  )
}
