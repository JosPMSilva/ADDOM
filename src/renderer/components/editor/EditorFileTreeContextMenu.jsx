import React from 'react'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import PointerMenu, { POINTER_MENU_SEPARATOR } from '../ui/PointerMenu.jsx'
import {
  FILE_TREE_MENU_ICONS,
  FILE_TREE_MENU_LABEL_KEYS,
  FILE_TREE_MENU_SEPARATOR,
  buildFileTreeMenuItems,
} from './editor-file-tree-menu.mjs'

// Right-click menu for a file tree row, opened at the pointer (or under the row from the keyboard).
export default function EditorFileTreeContextMenu({ menu = null, onClose, onSelect }) {
  const { t } = useRendererTranslation(['core'])
  if (!menu?.node) return null
  const items = buildFileTreeMenuItems(menu.node).map((action) => (action === FILE_TREE_MENU_SEPARATOR
    ? POINTER_MENU_SEPARATOR
    : { id: action, icon: FILE_TREE_MENU_ICONS[action], label: t(FILE_TREE_MENU_LABEL_KEYS[action]), danger: action === 'delete' }))
  return (
    <PointerMenu
      menu={menu}
      items={items}
      label={t('core:editorBrowser.fileActions')}
      dataUi="editor-file-tree-menu"
      onClose={onClose}
      onSelect={(action) => onSelect?.(action, menu.node)}
    />
  )
}
