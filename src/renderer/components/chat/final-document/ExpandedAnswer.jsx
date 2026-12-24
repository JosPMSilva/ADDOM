import React from 'react'
import { useTranslation } from 'react-i18next'
import Icon from '../../ui/Icon.jsx'
import { useDialogFocusTrap } from '../../use-dialog-focus-trap.mjs'

// The native top layer escapes the timeline's clipping and makes the rest of the window inert.
export default function ExpandedAnswer({ title, onClose, children }) {
  const { t } = useTranslation('core')
  const dialog = React.useRef(null)
  const backdropPointerDownRef = React.useRef(false)
  const titleId = React.useId()
  useDialogFocusTrap(true, dialog)
  React.useLayoutEffect(() => {
    const node = dialog.current
    node.showModal()
    return () => node.close()
  }, [])

  return (
    <dialog
      ref={dialog}
      className="answer-expanded"
      aria-labelledby={titleId}
      onCancel={event => { event.preventDefault(); onClose() }}
      onMouseDown={event => { backdropPointerDownRef.current = event.target === event.currentTarget }}
      onClick={event => {
        const startedOnBackdrop = backdropPointerDownRef.current
        backdropPointerDownRef.current = false
        if (startedOnBackdrop && event.target === event.currentTarget) onClose()
      }}
    >
      <div className="flex items-center justify-between px-4 py-2">
        <h2 id={titleId} className="text-sm font-medium">{title}</h2>
        <button type="button" className="answer-action" aria-label={t('answerContent.close')} onClick={onClose}>
          <Icon name="x" size={16} />
        </button>
      </div>
      <div className="max-h-[78vh] overflow-auto overscroll-contain px-4 pb-4" tabIndex={0}>
        {children}
      </div>
    </dialog>
  )
}
