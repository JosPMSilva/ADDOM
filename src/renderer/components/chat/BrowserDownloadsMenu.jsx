import React, { useRef, useState } from 'react'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import Icon from '../ui/Icon.jsx'
import PointerMenu from '../ui/PointerMenu.jsx'
import { shortFileName } from './browser-preview-view-model.mjs'

/** The files saved from this thread's pages, newest first; the button is there only when there are some. */
export default function BrowserDownloadsMenu({ downloads = [], className = '', onAnswer }) {
  const { t } = useRendererTranslation(['core'])
  const [menu, setMenu] = useState(null)
  const buttonRef = useRef(null)
  const closedAtRef = useRef(0)
  const saved = downloads.filter((entry) => entry.state === 'saved').reverse()
  if (!saved.length) return null
  const label = t('core:browserPreview.requests.downloads', { defaultValue: 'Downloads' })
  return (
    <>
      <button ref={buttonRef} type="button" className={className} aria-haspopup="menu" aria-expanded={Boolean(menu)}
        aria-label={label} title={label} data-ui="browser-preview-downloads-button"
        onClick={() => {
          const rect = buttonRef.current?.getBoundingClientRect?.()
          // The menu closes on this button's own press, so a press that just closed it stays closed.
          if (!menu && rect && Date.now() - closedAtRef.current > 250) setMenu({ point: { x: rect.right, y: rect.bottom + 4 }, alignEnd: true })
        }}>
        <Icon name="download-simple" size={15} />
      </button>
      <PointerMenu
        menu={menu}
        items={[
          { kind: 'heading', id: 'heading', label: t('core:browserPreview.requests.showInFolder', { defaultValue: 'Show in folder' }) },
          ...saved.map((entry) => ({ id: String(entry.id), icon: 'file', label: shortFileName(entry.name) })),
        ]}
        footerItems={[{ id: 'clear', icon: 'x', label: t('core:browserPreview.requests.clearList', { defaultValue: 'Clear list' }) }]}
        label={label}
        dataUi="browser-preview-downloads-menu"
        size={{ width: 280, height: 240 }}
        maxHeight={320}
        onClose={(returnFocus) => {
          closedAtRef.current = Date.now()
          setMenu(null)
          if (returnFocus) buttonRef.current?.focus()
        }}
        onSelect={(id) => {
          setMenu(null)
          if (id === 'clear') for (const entry of saved) onAnswer('dismiss', entry.id)
          else onAnswer('show', Number(id))
        }}
      />
    </>
  )
}
