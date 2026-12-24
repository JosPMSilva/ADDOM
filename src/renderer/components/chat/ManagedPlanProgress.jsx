import React, { useState } from 'react'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import Icon from '../ui/Icon.jsx'
import { planFoldFor, planFoldIsCurrent, togglePlanFold } from './managed-plan-fold.mjs'

export default function ManagedPlanProgress({ documentState, planKey = '' }) {
  const { t } = useRendererTranslation(['core'])
  const [storedFold, setFold] = useState(() => planFoldFor(planKey))
  const fold = planFoldIsCurrent(storedFold, planKey)
  const expanded = fold.expanded
  if (documentState?.lifecycle !== 'approved') return null
  const tasks = Array.isArray(documentState.tasks) ? documentState.tasks : []
  const completed = tasks.filter((task) => task.status === 'completed').length
  const running = tasks.find((task) => task.status === 'in_progress')
  const stepsId = `managed-plan-steps-${String(planKey).replace(/[^A-Za-z0-9_-]/g, '_')}`
  const toggle = () => setFold(togglePlanFold(fold, planKey))
  const summary = tasks.length
    ? t('core:planProgress.steps', { defaultValue: '{{completed}} of {{total}} steps completed', completed, total: tasks.length })
    : t('core:planProgress.unrecorded', { defaultValue: 'Approved for implementation. Step progress has not been recorded.' })
  return <section data-ui="managed-plan-progress" className="mx-3 mt-2 mb-1 shrink-0 rounded-xl bg-surface-panel-alt py-1.5 pl-1.5 pr-1 text-xs text-text-secondary" aria-label={t('core:planProgress.title', { defaultValue: 'Implementation progress' })}>
    {tasks.length ? <button
      type="button"
      data-ui="managed-plan-steps-toggle"
      onClick={toggle}
      aria-expanded={expanded}
      aria-controls={expanded ? stepsId : undefined}
      className="flex w-full min-w-0 items-center gap-1.5 rounded-md px-1.5 py-0.5 text-left outline-none hover:text-text-primary focus-visible:ring-1 focus-visible:ring-accent/60"
    >
      <Icon name="caret-down" size={10} className={expanded ? 'shrink-0' : 'shrink-0 -rotate-90'} />
      <span role="status" className="shrink-0">{summary}</span>
      {!expanded && running ? <span data-ui="managed-plan-running-step" className="min-w-0 truncate text-text-tertiary" title={running.content}>· {running.content}</span> : null}
    </button> : <p role="status" className="px-1.5 pr-2">{summary}</p>}
    {tasks.length > 0 && expanded ? <ul id={stepsId} data-ui="managed-plan-steps" className="mt-1 max-h-40 space-y-1 overflow-auto pl-1.5 pr-2">{tasks.map((task, index) => <li key={task.id || index} className="flex gap-2">
      <span role="checkbox" aria-checked={task.status === 'completed'} aria-readonly="true" aria-label={task.content}>{task.status === 'completed' ? '✓' : '○'}</span>
      <span>{task.content}{task.status === 'in_progress' ? ` — ${t('core:planProgress.running', { defaultValue: 'In progress' })}` : ''}</span>
    </li>)}</ul> : null}
  </section>
}
