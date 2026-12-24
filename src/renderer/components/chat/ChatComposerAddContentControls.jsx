import React from 'react'
import { PlusIcon } from './chat-composer-icons.jsx'

/** The + before the draft: it attaches files. Pasted text and code arrive as chips instead. */
export default function ChatComposerAddContentControls({
  fileInputRef,
  handleAttachInputChange = () => {},
  handleAttachClick = () => {},
  attachDisabled = true,
  attachButtonTitle = '',
  disabled = false,
  t,
}) {
  const label = attachButtonTitle || t('core:chat.controlRail.attach.files', { defaultValue: 'Attach files' })
  return (
    // First in the draft's row; stays enabled during a turn so files and images can join or queue.
    <div className="relative flex items-center">
      <input
        ref={fileInputRef}
        type="file"
        accept="*/*"
        multiple
        className="hidden"
        onChange={handleAttachInputChange}
        tabIndex={-1}
        aria-hidden="true"
      />
      <button
        type="button"
        disabled={disabled || attachDisabled}
        onClick={handleAttachClick}
        className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-text-secondary transition-colors hover:bg-surface-border/30 hover:text-text-primary disabled:cursor-not-allowed disabled:opacity-40"
        title={label}
        aria-label={label}
        data-ui="chat-composer-add-content"
      >
        <PlusIcon />
      </button>
    </div>
  )
}
