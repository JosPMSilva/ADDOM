import React from 'react'
import { SettingsSectionHeaderContext } from './settings-section-context.mjs'
import Icon from '../ui/Icon.jsx'
import { useSettingsTranslator } from './settings-panel-ui-utils.mjs'

const NAV_GROUP_ICONS = Object.freeze({
  general: 'sliders-horizontal',
  appearance: 'paint-brush',
  terminal: 'terminal-window',
  browser: 'globe',
  agents: 'tabler:users-group',
  providers: 'lucide:cloud',
  safety: 'shield-check',
  data: 'database',
})

export function SettingsNavTree({
  groups,
  categoriesById,
  activeCategoryId,
  onSelectCategory,
}) {
  const t = useSettingsTranslator(['settings', 'core'])
  return (
    <nav
      aria-label={t('core:settings.navigationTitle', { defaultValue: 'Settings navigation' })}
      className="flex min-w-max gap-1 lg:min-w-0 lg:flex-col lg:gap-0.5"
      data-ui="settings-nav"
    >
      {groups.map((group) => {
        const category = categoriesById[group.categoryIds?.[0]]
        if (!category) return null
        const isActive = activeCategoryId === category.id
        return (
          <button
            key={group.id}
            type="button"
            onClick={() => onSelectCategory(category.id)}
            className={[
              'flex h-8 w-auto shrink-0 items-center gap-2 rounded-md px-2.5 text-left text-[13px] transition-colors lg:w-full lg:gap-2.5',
              isActive
                ? 'bg-surface-selected font-medium text-text-primary'
                : 'text-text-secondary hover:bg-surface-panel/70 hover:text-text-primary',
            ].join(' ')}
            aria-current={isActive ? 'page' : undefined}
            data-ui="settings-nav-item"
          >
            <Icon
              name={NAV_GROUP_ICONS[group.id] || 'gear-six'}
              className={['text-[15px]', isActive ? 'text-text-secondary' : 'text-text-muted'].join(' ')}
            />
            <span className="min-w-0 truncate">{group.label}</span>
          </button>
        )
      })}
    </nav>
  )
}

export function SettingsPreferenceGroup({
  sectionKey,
  title,
  summary,
  renderContent,
  openDetailView = () => {},
  showHeading = true,
  plain = false,
  note = null,
}) {
  return (
    <section
      id={sectionKey}
      className="pb-7 last:pb-0"
      data-ui="settings-preference-group"
    >
      {showHeading ? <div className="mb-2.5 px-1">
        <h4 className="text-[13px] font-semibold text-text-primary">{title}</h4>
        {summary ? <p className="mt-0.5 text-[12px] leading-[1.125rem] text-text-secondary">{summary}</p> : null}
      </div> : null}
      {/* A section with a single action (no rows) sits under its heading instead of in an empty panel. */}
      <div
        className={plain ? 'px-1' : 'overflow-hidden rounded-lg bg-surface-panel/55 px-4'}
        data-ui={plain ? 'settings-preference-plain' : 'settings-preference-surface'}
      >
        {/* Rows draw a hairline above themselves; the first one is tucked under the panel's edge. */}
        <div className={plain ? '' : '-mt-px'}>
          <SettingsSectionHeaderContext.Provider value={false}>
            {typeof renderContent === 'function' ? renderContent({ openDetailView }) : null}
          </SettingsSectionHeaderContext.Provider>
        </div>
      </div>
      {/* A note about the group as a whole sits under its panel, centred on it. */}
      {note ? <div className="mt-2 px-1" data-ui="settings-preference-note">{note}</div> : null}
    </section>
  )
}
