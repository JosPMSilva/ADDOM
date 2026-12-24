import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'

/** Above a revised plan: how much the last revision changed, and whether the text it removed shows. */
export default function PlanRevisionNote({ places = [], showRemoved = true, onShowRemovedChange }) {
  const { t } = useRendererTranslation(['core'])
  const changed = places.filter((place) => place.end >= place.start).length
  const removed = places.length - changed
  if (places.length === 0) return null
  return (
    <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-text-secondary" data-ui="managed-plan-revision-note">
      <p>
        {[
          changed ? t('core:companionDock.document.revisionChanged', { count: changed }) : '',
          removed ? t('core:companionDock.document.revisionRemoved', { count: removed }) : '',
        ].filter(Boolean).join(' ')}
      </p>
      {places.some((place) => place.before) ? (
        <button
          type="button"
          onClick={() => onShowRemovedChange?.(!showRemoved)}
          data-ui="managed-plan-show-removed"
          className="-mx-1.5 rounded px-1.5 py-0.5 text-text-tertiary outline-none hover:bg-surface-panel hover:text-text-primary focus-visible:ring-1 focus-visible:ring-accent"
        >
          {showRemoved
            ? t('core:companionDock.document.hideRemovedText', { defaultValue: 'Hide removed text' })
            : t('core:companionDock.document.showRemovedText', { defaultValue: 'Show removed text' })}
        </button>
      ) : null}
    </div>
  )
}
