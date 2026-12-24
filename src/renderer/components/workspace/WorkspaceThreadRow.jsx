import React, { useRef } from 'react'
import { getWorkspaceThreadDisplayTitle } from './workspace-thread-display-title.mjs'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import Icon from '../ui/Icon.jsx'

function activityLabelFor(activity, t) {
  if (activity === 'active') {
    return t('core:threadDrawer.activity.sessionActive', { defaultValue: 'Session active' })
  }
  if (activity === 'needs_approval') {
    return t('core:threadDrawer.activity.needsApproval', { defaultValue: 'Needs approval' })
  }
  if (activity === 'needs_input') {
    return t('core:threadDrawer.activity.needsInput', { defaultValue: 'Needs input' })
  }
  if (activity === 'blocked') {
    return t('core:threadDrawer.activity.sessionBlocked', { defaultValue: 'Session blocked' })
  }
  if (activity === 'failed') {
    return t('core:threadDrawer.activity.sessionFailed', { defaultValue: 'Failed' })
  }
  if (activity === 'completed') {
    return t('core:threadDrawer.activity.sessionCompleted', { defaultValue: 'Completed' })
  }
  return ''
}

export default function WorkspaceThreadRow({
  active = false,
  activity = 'idle',
  excerpt,
  menuId,
  menuOpen = false,
  onMenuOpen,
  onOpen,
  thread,
  titleNumber,
}) {
  const { t } = useRendererTranslation(['core'])
  const name = getWorkspaceThreadDisplayTitle(thread, t)
  const title = titleNumber ? `${name} #${titleNumber}` : name
  const activityLabel = activityLabelFor(activity, t)
  const menuButtonRef = useRef(null)

  return (
    <div
      className={[
        'group/thread -mr-1.5 flex min-h-7 min-w-0 items-center rounded-md transition-colors',
        active ? 'bg-surface-selected text-text-primary' : 'text-text-secondary hover:bg-surface-border/35 hover:text-text-primary',
      ].join(' ')}
      data-ui="project-entry-thread-row"
      data-active={active ? 'true' : 'false'}
      onContextMenu={(event) => {
        event.preventDefault()
        if (!menuOpen) onMenuOpen?.(menuButtonRef.current)
      }}
    >
      <button
        type="button"
        aria-current={active ? 'page' : undefined}
        onClick={onOpen}
        className="flex min-w-0 flex-1 items-center gap-2 rounded-md py-1 pl-2 pr-1 text-left text-[11px] outline-none"
        title={title}
        data-tooltip-slow=""
      >
        <span className={['min-w-0 flex-1 truncate [unicode-bidi:isolate]', active ? 'font-medium' : 'font-normal'].join(' ')} data-ui="project-entry-thread-title">
          {name}
          {excerpt && (
            <span className="block truncate text-[10px] font-normal text-text-muted" data-ui="project-entry-thread-excerpt">
              {excerpt.before}
              <mark className="bg-transparent font-medium text-text-primary">{excerpt.match}</mark>
              {excerpt.after}
            </span>
          )}
        </span>
        {titleNumber && <span className="shrink-0 text-[10px] tabular-nums text-text-tertiary">#{titleNumber}</span>}
        {activity === 'active' && (
          <span aria-hidden="true" className={`flex h-5 w-6 shrink-0 items-center justify-center ${menuOpen ? 'hidden' : 'group-hover/thread:hidden'}`} title={activityLabel}>
            <span className="size-1.5 rounded-full bg-accent" />
          </span>
        )}
        {activityLabel && (
          <span
            className={activity === 'completed' || activity === 'active' ? 'sr-only' : 'max-w-[45%] shrink-0 truncate text-[10px] font-medium text-warning-soft'}
            data-activity={activity}
          >
            {activityLabel}
          </span>
        )}
      </button>
      <button
        ref={menuButtonRef}
        type="button"
        aria-controls={menuId}
        aria-expanded={menuOpen}
        aria-haspopup="menu"
        aria-label={`${t('core:threadDrawer.actionsTitle', { defaultValue: 'Thread actions' })}: ${title}`}
        onClick={(event) => onMenuOpen?.(event.currentTarget)}
        className={[
          'mr-1 flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-text-muted outline-none transition hover:bg-surface-border/45 hover:text-text-primary focus-visible:opacity-100 focus-visible:text-text-primary',
          // Hidden, it takes no width so the title keeps the room; it stays focusable.
          menuOpen ? 'opacity-100 text-text-primary' : 'opacity-0 group-hover/thread:opacity-100 md:mr-0 md:w-0 md:overflow-hidden md:group-hover/thread:mr-1 md:group-hover/thread:w-6 md:focus-visible:mr-1 md:focus-visible:w-6',
        ].join(' ')}
        title={`${t('core:threadDrawer.actionsTitle', { defaultValue: 'Thread actions' })}: ${title}`}
      >
        <Icon name="dots-three" className="text-[13px]" />
      </button>
    </div>
  )
}
