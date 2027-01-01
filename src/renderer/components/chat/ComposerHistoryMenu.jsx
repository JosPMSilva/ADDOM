import React from 'react'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import Icon from '../ui/Icon.jsx'
import { formatMessageTime } from './chat-message-actions.mjs'
import {
  COMPOSER_MENU_LABEL,
  COMPOSER_MENU_LIST,
  COMPOSER_MENU_META,
  COMPOSER_MENU_PANEL,
  COMPOSER_MENU_ROW,
  COMPOSER_MENU_WRAPPER,
  composerMenuOptionClass,
} from './composer-menu-styles.mjs'
import { isComposingKey } from './composing-key.mjs'
import { promptPreview, searchPrompts } from './prompt-history.mjs'
import { useComposerMenuPlacement } from './use-composer-menu-placement.mjs'

const LIST_ID = 'chat-composer-history-list'

function HistoryPanel({ menu }) {
  const { t, locale } = useRendererTranslation(['core'])
  const [query, setQuery] = React.useState('')
  const [index, setIndex] = React.useState(0)
  const placement = useComposerMenuPlacement(true)
  const matches = React.useMemo(() => searchPrompts(menu.prompts, query), [menu.prompts, query])
  const activeIndex = Math.min(index, Math.max(0, matches.length - 1))

  React.useEffect(() => {
    document.getElementById(`${LIST_ID}-${activeIndex}`)?.scrollIntoView?.({ block: 'nearest' })
  }, [activeIndex, matches])

  const handleKeyDown = (event) => {
    if (isComposingKey(event)) return
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      setIndex(Math.max(0, Math.min(matches.length - 1, activeIndex + (event.key === 'ArrowDown' ? 1 : -1))))
    } else if (event.key === 'Enter') {
      event.preventDefault()
      if (matches[activeIndex]) menu.pick(matches[activeIndex])
    } else if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      menu.close()
    }
  }

  return (
    <div ref={placement.ref} className={COMPOSER_MENU_WRAPPER} style={placement.style} data-ui="composer-history-menu">
      <div className={COMPOSER_MENU_PANEL}>
        <div data-file-filter className="m-0.5 mb-1 flex h-7 items-center gap-2 rounded-md bg-surface-panel-alt px-1.5">
          <Icon name="magnifying-glass" size={13} className="shrink-0 text-text-muted" />
          <input
            autoFocus
            type="text"
            role="combobox"
            value={query}
            onChange={(event) => { setQuery(event.target.value); setIndex(0) }}
            onKeyDown={handleKeyDown}
            onBlur={menu.dismiss}
            placeholder={t('core:composerHistory.search')}
            aria-label={t('core:composerHistory.search')}
            aria-autocomplete="list"
            aria-expanded="true"
            aria-controls={LIST_ID}
            aria-activedescendant={matches.length ? `${LIST_ID}-${activeIndex}` : undefined}
            className="h-full min-w-0 flex-1 bg-transparent text-[13px] text-text-primary outline-none placeholder:text-text-tertiary"
          />
        </div>
        <div id={LIST_ID} role="listbox" aria-label={t('core:composerHistory.title')} className={COMPOSER_MENU_LIST}>
          {matches.map((prompt, itemIndex) => (
            <button
              key={prompt.id}
              id={`${LIST_ID}-${itemIndex}`}
              type="button"
              role="option"
              tabIndex={-1}
              aria-selected={itemIndex === activeIndex}
              onMouseDown={(event) => event.preventDefault()}
              // Only a moving mouse picks a row; one resting where the menu opens does not.
              onMouseMove={() => { if (itemIndex !== activeIndex) setIndex(itemIndex) }}
              onClick={() => menu.pick(prompt)}
              className={composerMenuOptionClass(itemIndex === activeIndex, { hover: false })}
            >
              <span className={COMPOSER_MENU_ROW}>
                <span className={COMPOSER_MENU_LABEL}>{promptPreview(prompt)}</span>
                {prompt.createdAt ? <span className={COMPOSER_MENU_META}>{formatMessageTime(prompt.createdAt, { locale })}</span> : null}
              </span>
            </button>
          ))}
        </div>
        {!matches.length ? (
          <p role="status" className="px-2 pb-1.5 pt-0.5 text-xs text-text-muted">
            {menu.prompts.length ? t('core:composerHistory.noMatches') : t('core:composerHistory.empty')}
          </p>
        ) : null}
      </div>
    </div>
  )
}

/** Search over the user's earlier messages in this chat, above the message box. */
export default function ComposerHistoryMenu({ menu = null }) {
  return menu?.prompts ? <HistoryPanel menu={menu} /> : null
}
