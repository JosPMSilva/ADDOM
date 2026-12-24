import React from 'react'
import Icon from '../ui/Icon.jsx'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import { composerChipLineCount, composerChipTitle } from './composer-chips.mjs'

/**
 * Pasted text and code from the app (an editor selection, a quote, terminal output) as chips
 * above the input. A chip opens its content to read or edit; its x removes it.
 */
export default function ComposerBlockChips({ blocks = [], disabled = false, onOpen, onRemove }) {
  const { t } = useRendererTranslation(['core'])
  if (!Array.isArray(blocks) || blocks.length === 0) return null
  return (
    <ul className="flex flex-wrap gap-1.5 pb-1.5 pt-1" data-ui="chat-composer-chips" aria-label={t('core:chat.composer.chips.listLabel', { defaultValue: 'Added to your message' })}>
      {blocks.map((block) => {
        const title = composerChipTitle(block)
        const lines = composerChipLineCount(block)
        const meta = t('core:chat.composer.chips.lines', { count: lines, defaultValue: '{count, plural, one {# line} other {# lines}}' })
        const icon = block.label ? 'file-code' : block.type === 'code' ? 'code' : 'clipboard-text'
        return (
          <li
            key={block.id}
            className="group flex h-7 max-w-[18rem] items-center rounded-md border border-surface-border bg-surface-panel text-text-primary transition-colors hover:border-border-hover"
            data-ui="chat-composer-chip"
            data-chip-type={block.type}
          >
            <button
              type="button"
              disabled={disabled}
              onClick={() => onOpen?.(block.id)}
              className="flex h-full min-w-0 flex-1 items-center gap-1.5 rounded-l-md pl-2 pr-1 text-xs outline-none focus-visible:ring-1 focus-visible:ring-accent disabled:opacity-50"
              title={t('core:chat.composer.chips.open', { name: title, defaultValue: 'Open {{name}}' })}
            >
              <Icon name={icon} size={13} className="shrink-0 text-text-tertiary" aria-hidden="true" />
              <span className={`min-w-0 truncate ${block.type === 'code' && !block.label ? 'font-mono' : ''}`}>{title}</span>
              <span className="shrink-0 text-text-tertiary">{meta}</span>
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={() => onRemove?.(block.id)}
              className="mr-0.5 flex size-6 shrink-0 items-center justify-center rounded text-text-tertiary outline-none hover:bg-surface-border/60 hover:text-text-primary focus-visible:ring-1 focus-visible:ring-accent disabled:opacity-50"
              aria-label={t('core:chat.composer.chips.remove', { name: title, defaultValue: 'Remove {{name}}' })}
              title={t('core:chat.composer.chips.remove', { name: title, defaultValue: 'Remove {{name}}' })}
            >
              <Icon name="x" size={11} />
            </button>
          </li>
        )
      })}
    </ul>
  )
}
