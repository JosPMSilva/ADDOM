import React from 'react'
import { useRendererTranslation } from '../i18n/use-renderer-translation.mjs'
import useAutomationsStore, { selectAutomationsWantAttention } from '../store/useAutomationsStore.js'
import useAppStore from '../store/useAppStore.js'
import useWorkspaceStore from '../store/useWorkspaceStore.js'
import AutomationDetail from './automations/AutomationDetail.jsx'
import AutomationForm from './automations/AutomationForm.jsx'
import AutomationList from './automations/AutomationList.jsx'
import AutomationsMenu from './automations/AutomationsMenu.jsx'
import AutomationTemplates from './automations/AutomationTemplates.jsx'
import useToday from './automations/use-today.js'

const projectName = (project) => project?.name || String(project?.path || '').split(/[\\/]/).filter(Boolean).pop() || ''

/** The Automations page: a small menu beside the scheduled ones, the one that was opened, or the templates. */
export default function AutomationsPanel() {
  const { t } = useRendererTranslation(['core'])
  useToday()
  const { automations, failed, view: chosen, selectedId, editing, load, show, select, edit } = useAutomationsStore()
  const wantsAttention = useAutomationsStore(selectAutomationsWantAttention)
  const projects = useWorkspaceStore((state) => state.projects)
  const activeProjectId = useWorkspaceStore((state) => state.activeProjectId)
  const projectNames = React.useMemo(() => new Map(projects.map((project) => [project.id, projectName(project)])), [projects])
  const selected = automations?.find((automation) => automation.id === selectedId) || null

  const view = chosen || (automations?.length ? 'scheduled' : 'templates')
  const onNew = (values = {}) => edit({ id: '', values: { projectId: activeProjectId, ...values } })
  const page = React.useRef(null)
  const [cameFrom, setCameFrom] = React.useState('')
  React.useLayoutEffect(() => { if (page.current) page.current.scrollTop = 0 }, [view, selected?.id])

  return (
    <main ref={page} className="@container/automations h-full overflow-y-auto bg-surface text-text-primary [scrollbar-gutter:stable_both-edges]" data-ui="automations-page">
      {automations ? (
        <div className="mx-auto grid min-h-full max-w-[62rem] grid-cols-[minmax(0,1fr)] grid-rows-[auto_1fr] gap-x-14 gap-y-6 px-6 pt-6 pb-12 @min-[45rem]/automations:grid-cols-[10.5rem_minmax(0,1fr)] @min-[45rem]/automations:grid-rows-[1fr] @min-[45rem]/automations:pt-14">
          <AutomationsMenu view={view} wantsAttention={wantsAttention} onView={(next) => { setCameFrom(''); show(next) }} t={t} />
          {selected ? <AutomationDetail key={selected.id} automation={selected} projectName={projectNames.get(selected.projectId) || ''} onBack={() => { setCameFrom(selected.id); show('scheduled') }} />
            : view === 'templates' ? <AutomationTemplates onNew={onNew} />
              : <AutomationList automations={automations} projectNames={projectNames} focusId={cameFrom} onOpen={select} onNew={onNew} />}
        </div>
      ) : (
        <p className="px-6 pt-16 text-center text-[13px] text-text-secondary">
          {failed
            ? <>{t('core:automations.error.load_failed')} <button type="button" onClick={load} className="rounded-sm text-accent underline-offset-2 outline-none hover:underline focus-visible:ring-1 focus-visible:ring-accent/60">{t('core:automations.actions.tryAgain')}</button></>
            : t('core:automations.loading')}
        </p>
      )}
      {editing ? (
        <AutomationForm
          key={editing.id || 'new'} editing={editing} projects={projects.map((project) => ({ id: project.id, name: projectName(project) }))}
          onClose={() => edit(null)} onSaved={(automation) => { edit(null); select(automation.id); useAppStore.getState().setActivePanel('automations') }}
        />
      ) : null}
    </main>
  )
}
