import React from 'react'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import {
  COMPOSER_MENU_GROUP_LABEL,
  COMPOSER_MENU_LABEL,
  COMPOSER_MENU_LIST,
  COMPOSER_MENU_META,
  COMPOSER_MENU_PANEL,
  COMPOSER_MENU_ROW,
  COMPOSER_MENU_WRAPPER,
  composerMenuOptionClass,
} from './composer-menu-styles.mjs'
import { useComposerMenuPlacement } from './use-composer-menu-placement.mjs'

function SlashCommandMenu({
  open = false,
  items = [],
  selectedIndex = 0,
  listId = 'chat-composer-slash-menu-listbox',
  onSelect = () => {},
  onHighlight = () => {},
}) {
  const listRef = React.useRef(null)
  const visible = open && Array.isArray(items) && items.length > 0
  const placement = useComposerMenuPlacement(visible)
  const { t } = useRendererTranslation()

  React.useEffect(() => {
    if (!open) return
    const listNode = listRef.current
    if (!listNode) return
    const optionNode = listNode.querySelector(`[data-slash-item-index="${selectedIndex}"]`)
    if (optionNode && typeof optionNode.scrollIntoView === 'function') {
      optionNode.scrollIntoView({ block: 'nearest' })
    }
  }, [open, selectedIndex, items])

  if (!visible) return null

  return (
    <div
      ref={placement.ref}
      className={COMPOSER_MENU_WRAPPER}
      style={placement.style}
      data-ui="chat-composer-slash-menu"
    >
      <div className={COMPOSER_MENU_PANEL}>
        <div
          id={listId}
          ref={listRef}
          role="listbox"
          aria-label={t('core:slashCommands.menu')}
          data-ui="chat-composer-slash-menu-list"
          className={COMPOSER_MENU_LIST}
        >
          <div className="flex flex-col gap-0.5">
            {items.map((item, index) => {
              const selected = index === selectedIndex
              const optionId = `${listId}-option-${item.id}`
              const detailId = `${optionId}-details`
              const detailText = item.workflowId || item.skill
                ? item.description
                : [t(`core:slashCommands.descriptions.${item.id}`, { defaultValue: item.description }), item.example].filter(Boolean).join(' ')
              // A workflow row names its command id and size where a command says what it does.
              const meta = item.workflowId
                ? `${item.workflowId} · ${t('core:slashCommands.pipelineSteps', { total: item.stepCount })}`
                : item.skill ? item.description : t(`core:slashCommands.descriptions.${item.id}`, { defaultValue: item.description })
              return (
                <React.Fragment key={item.id}>
                {item.skill && !items[index - 1]?.skill ? (
                  <p role="presentation" className={COMPOSER_MENU_GROUP_LABEL}>{t('core:slashCommands.skills')}</p>
                ) : null}
                <button
                  id={optionId}
                  type="button"
                  role="option"
                  // Focus stays in the composer, which points at the active option; options are
                  // not Tab stops (APG Combobox: popup descendants leave the page Tab sequence).
                  tabIndex={-1}
                  aria-selected={selected}
                  aria-describedby={detailText ? detailId : undefined}
                  title={detailText || item.label}
                  data-slash-item-index={index}
                  data-ui="chat-composer-slash-menu-item"
                  // Only a moving mouse picks a row; one resting where the menu opens does not.
                  onMouseMove={() => { if (!selected) onHighlight(index) }}
                  onMouseDown={(event) => {
                    event.preventDefault()
                  }}
                  onClick={() => onSelect(item)}
                  className={composerMenuOptionClass(selected, { hover: false })}
                >
                  <div className={COMPOSER_MENU_ROW}>
                    <span className={item.workflowId ? COMPOSER_MENU_LABEL : `${item.skill ? 'w-52' : 'w-28'} shrink-0 truncate text-xs font-medium`}>{item.label}</span>
                    <span className={item.workflowId ? COMPOSER_MENU_META : 'min-w-0 flex-1 truncate text-[11px] text-text-tertiary'}>{meta}</span>
                  </div>
                  {detailText ? (
                    <span id={detailId} className="sr-only">{detailText}</span>
                  ) : null}
                </button>
                </React.Fragment>
              )
            })}
          </div>
        </div>
      </div>
    </div>
  )
}

const MemoSlashCommandMenu = React.memo(SlashCommandMenu)
MemoSlashCommandMenu.displayName = 'MemoSlashCommandMenu'

export { SlashCommandMenu, MemoSlashCommandMenu }
export default MemoSlashCommandMenu
