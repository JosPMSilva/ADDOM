import React from 'react'
import { DIALOG_Z_CONFIRM } from '../dialog-layering.mjs'
import { useDialogEscapeDismiss } from '../use-dialog-escape-dismiss.mjs'
import { useDialogFocusTrap } from '../use-dialog-focus-trap.mjs'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'

function dialogId(value = '') {
  return String(value || 'current')
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '-') || 'current'
}

export default function AppDecisionDialog({ dialog, onConfirm, onCancel }) {
  const { t } = useRendererTranslation(['core'])
  const open = Boolean(dialog?.id)
  const dialogRef = React.useRef(null)
  useDialogFocusTrap(open, dialogRef)
  useDialogEscapeDismiss(open, dialogRef, onCancel)

  if (!open) return null

  const id = dialogId(dialog.id)
  const titleId = `app-decision-dialog-title-${id}`
  const descriptionId = `app-decision-dialog-description-${id}`
  const showCancel = dialog.showCancel !== false
  const destructive = dialog.tone === 'danger'
  const choices = Array.isArray(dialog.choices) ? dialog.choices : []
  const safeApart = choices.length >= 3
  const safeChoice = choices[0]
  const actionChoices = safeApart ? choices.slice(1) : choices
  const choiceButton = (choice, pill) => (
    <button key={choice.value} type="button" onClick={() => onConfirm?.(choice.value)}
      autoFocus={pill && choice === safeChoice}
      className={pill
        ? 'whitespace-nowrap rounded-full bg-surface-panel-muted-strong px-3 py-1 text-xs font-medium text-text-primary hover:bg-surface-panel'
        : 'whitespace-nowrap rounded-md px-3 py-1.5 text-[13px] font-medium text-text-primary hover:bg-surface-panel'}>
      {choice.label}
    </button>
  )
  const handleBackdropMouseDown = (event) => {
    if (event.target !== event.currentTarget) return
    onCancel?.()
  }

  return (
    <div
      className={`fixed inset-0 ${DIALOG_Z_CONFIRM} flex items-center justify-center bg-overlay-scrim px-4 backdrop-blur-sm`}
      onMouseDown={handleBackdropMouseDown}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        data-ui="app-decision-dialog"
        className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl bg-surface-raised px-6 py-5 text-text-primary shadow-[0_22px_64px_rgb(var(--theme-shadow-rgb)_/_0.38)] focus:outline-none"
      >
        <h2 id={titleId} className="font-display text-[15px] font-semibold tracking-normal">
          {dialog.title}
        </h2>
        <p id={descriptionId} className="mt-3 whitespace-pre-wrap text-[13px] leading-5 text-text-secondary">
          {dialog.message || t('core:app.confirmDialog.messageFallback', {
            defaultValue: 'Are you sure you want to continue?',
          })}
        </p>
        {dialog.detailSections?.map((section, index) => (
          <div key={index} className="mt-3 text-[13px] text-text-secondary">
            {section.heading
              ? <p className={section.group ? 'mt-1 text-xs font-semibold text-text-primary' : undefined}>{section.heading}</p>
              : null}
            <ul data-ui="app-decision-command-list" className="mt-1 max-h-48 space-y-1 overflow-auto">
              {section.items.map((item, itemIndex) => (
                item?.note
                  ? <li key={itemIndex} className="break-words text-xs italic leading-5 text-text-muted">{item.text}</li>
                  : item?.plain
                  ? (
                    <li key={itemIndex} className="whitespace-pre-wrap break-words text-[13px] leading-5">
                      {item.text}
                      {item.command
                        ? <span className="block font-mono text-xs leading-5 text-text-muted" style={{ fontVariantLigatures: 'none' }}>{item.command}</span>
                        : null}
                    </li>
                  )
                  : <li key={itemIndex} className="whitespace-pre-wrap break-words font-mono text-xs leading-5" style={{ fontVariantLigatures: 'none' }}>{item}</li>
              ))}
            </ul>
          </div>
        ))}
        {/* Three or more answers: the actions are pills on the left and the first answer, the
            safe one, stands apart on the right, focused first, so a slip can't hit it
            for an action. Fewer answers share one row. */}
        <div className={safeApart ? 'mt-5 flex items-end justify-between gap-3' : 'mt-5 flex flex-wrap items-center justify-end gap-2'}>
          {safeApart ? (
            <>
              <div className="flex flex-wrap items-center gap-1.5">{actionChoices.map((choice) => choiceButton(choice, true))}</div>
              {choiceButton(safeChoice, true)}
            </>
          ) : actionChoices.map((choice) => choiceButton(choice, false))}
          {!dialog.choices && showCancel ? (
            <button
              type="button"
              onClick={onCancel}
              className="rounded-md px-3 py-1.5 text-[13px] font-medium text-text-secondary transition-colors hover:bg-surface-panel hover:text-text-primary"
            >
              {dialog.cancelLabel || t('core:app.confirmDialog.cancel', { defaultValue: 'Cancel' })}
            </button>
          ) : null}
          {!dialog.choices && <button
            type="button"
            onClick={() => onConfirm?.()}
            className={[
              'rounded-md bg-surface-panel-muted-strong px-3 py-1.5 text-[13px] font-medium transition-colors hover:bg-surface-panel',
              destructive ? 'text-danger' : 'text-text-primary',
            ].join(' ')}
          >
            {dialog.confirmLabel || t('core:app.confirmDialog.confirm', { defaultValue: 'Confirm' })}
          </button>}
        </div>
      </div>
    </div>
  )
}
