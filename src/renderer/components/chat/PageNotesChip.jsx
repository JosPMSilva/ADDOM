import React from 'react'
import Icon from '../ui/Icon.jsx'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import ChipPopover from './ChipPopover.jsx'

function NoteNumber({ value }) {
  return <span className="flex size-4 shrink-0 items-center justify-center rounded-full bg-text-primary/10 text-[10px] font-semibold tabular-nums text-text-primary">{value}</span>
}

/**
 * All notes of one message as a single chip; pressing it lists them. In the message box
 * (`onOpen`, `onRemove`, `onOutline`) a note can be opened, removed and found on the page;
 * in the chat the list is only read.
 */
export default function PageNotesChip({ notes = [], disabled = false, onOpen, onRemove, onOutline }) {
  const { t } = useRendererTranslation(['core'])
  const stopOutline = React.useCallback(() => onOutline?.(''), [onOutline])
  if (!notes.length) return null
  const label = t('core:browserPreview.annotate.waiting', { count: notes.length, defaultValue: '{count, plural, one {# note} other {# notes}}' })
  return (
    <ChipPopover
      label={label}
      disabled={disabled}
      dataUi="page-notes"
      onClose={stopOutline}
      chip={<><Icon name="annotate" size={13} className="shrink-0 text-text-tertiary" aria-hidden="true" />{label}</>}
    >
      {(close) => (
        <ol>
          {notes.map((note, index) => {
            if (!onOpen) {
              return (
                <li key={index} className="flex items-start gap-2 px-2 py-1.5 text-xs">
                  <NoteNumber value={index + 1} />
                  <div className="min-w-0">
                    <p className="select-text whitespace-pre-wrap break-words text-text-primary">{note.text}</p>
                    <p className="truncate text-[11px] text-text-tertiary" title={note.address}>{note.elementName}</p>
                  </div>
                </li>
              )
            }
            const remove = t('core:chat.composer.chips.remove', { name: note.text, defaultValue: 'Remove {{name}}' })
            return (
              <li
                key={note.id}
                className="flex h-8 items-center rounded-md hover:bg-surface-panel-alt"
                onMouseEnter={() => { if (note.ref) onOutline?.(note.ref) }}
                onMouseLeave={stopOutline}
              >
                <button
                  type="button"
                  onClick={() => { close(); onOpen(note.id) }}
                  className="flex h-full min-w-0 flex-1 items-center gap-2 rounded-md pl-2 pr-3 text-left text-xs outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-accent"
                >
                  <NoteNumber value={index + 1} />
                  <span className="min-w-0 truncate text-text-primary">{note.text}</span>
                  <span className="max-w-[45%] shrink-0 truncate text-[11px] text-text-tertiary">{note.elementName}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onRemove(note.id)}
                  className="mr-1 flex size-6 shrink-0 items-center justify-center rounded text-text-tertiary outline-none hover:bg-surface-border/60 hover:text-text-primary focus-visible:ring-1 focus-visible:ring-accent"
                  aria-label={remove}
                  title={remove}
                >
                  <Icon name="x" size={11} />
                </button>
              </li>
            )
          })}
        </ol>
      )}
    </ChipPopover>
  )
}
