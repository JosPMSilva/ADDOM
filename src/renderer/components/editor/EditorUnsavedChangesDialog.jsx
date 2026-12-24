import React, { useCallback, useRef } from 'react'
import { DIALOG_Z_CONFIRM } from '../dialog-layering.mjs'
import { useDialogFocusTrap } from '../use-dialog-focus-trap.mjs'
import { useDialogEscapeDismiss } from '../use-dialog-escape-dismiss.mjs'
import ActionButton from '../ui/ActionButton.jsx'

export default function EditorUnsavedChangesDialog({ fileLabel, onChoose, t }) {
  const open = fileLabel !== null
  const dialogRef = useRef(null)
  useDialogFocusTrap(open, dialogRef)
  const cancel = useCallback(() => onChoose('cancel'), [onChoose])
  useDialogEscapeDismiss(open, dialogRef, cancel)
  if (!open) return null
  return (
    <div
      className={`fixed inset-0 ${DIALOG_Z_CONFIRM} flex items-center justify-center bg-overlay-scrim p-4`}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) cancel()
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="editor-unsaved-title"
        aria-describedby="editor-unsaved-description"
        tabIndex={-1}
        className="w-full max-w-md rounded-2xl bg-surface-raised p-6 shadow-xl"
      >
        <h2 id="editor-unsaved-title" className="text-[15px] font-semibold">
          {t('editor.panel.closeDirty.title', { defaultValue: 'Unsaved changes' })}
        </h2>
        <p id="editor-unsaved-description" className="mt-3 text-sm text-text-secondary">
          {t('editor.panel.closeDirty.message', {
            defaultValue: 'Save changes to {{fileLabel}} before closing?',
            fileLabel,
          })}
        </p>
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <ActionButton size="md" variant="ghost" onClick={cancel}>
            {t('editor.panel.closeDirty.cancel', { defaultValue: 'Cancel' })}
          </ActionButton>
          <ActionButton size="md" variant="outline" onClick={() => onChoose('discard')}>
            {t('editor.panel.closeDirty.dontSave', { defaultValue: "Don't save" })}
          </ActionButton>
          <ActionButton size="md" variant="primary" onClick={() => onChoose('save')}>
            {t('editor.panel.closeDirty.save', { defaultValue: 'Save' })}
          </ActionButton>
        </div>
      </div>
    </div>
  )
}
