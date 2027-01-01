import React from 'react'
import { createPortal } from 'react-dom'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import { useRendererFormattingLocale } from '../../i18n/use-formatting-locale.mjs'
import useVaultStore from '../../store/useVaultStore.js'
import useWorkspaceStore from '../../store/useWorkspaceStore.js'
import ActionButton from '../ui/ActionButton.jsx'
import AutomationForm from './AutomationForm.jsx'
import { minutesText, modelText, permissionsText, runsPerDayText, scheduleText } from './automation-text.mjs'

const projectName = (project) => project?.name || String(project?.path || '').split(/[\\/]/).filter(Boolean).pop() || ''
const DEFAULT_STOP_MINUTES = 30
const stopHere = (event) => event.stopPropagation()

/** The prompt on one line; a longer one opens to all of it, so the user can read exactly what they allow. */
function PromptText({ children }) {
  const { t } = useRendererTranslation(['core'])
  const ref = React.useRef(null)
  const [open, setOpen] = React.useState(false)
  const [longer, setLonger] = React.useState(false)
  React.useLayoutEffect(() => {
    const node = ref.current
    const measure = () => { if (!open) setLonger(node.scrollWidth > node.clientWidth) }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    return () => observer.disconnect()
  }, [children, open])
  return (
    <div className="flex items-start gap-3">
      <div ref={ref} role="group" aria-label={t('core:automations.card.prompt')} tabIndex={open ? 0 : undefined} data-text-selection-surface="automation"
        className={`min-w-0 text-text-primary ${open ? 'max-h-60 flex-1 overflow-y-auto whitespace-pre-wrap break-words' : 'truncate'}`}>{children}</div>
      {longer ? <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="ml-auto shrink-0 text-text-secondary hover:text-text-primary">{t(open ? 'core:chat.userMessage.showLess' : 'core:backgroundJobs.showAll')}</button> : null}
    </div>
  )
}

/** What the agent wants to set or change, on its approval card: when, what, and with which access. A change shows only what changes. */
export function AutomationProposalSummary({ policy }) {
  const { t } = useRendererTranslation(['core', 'settings'])
  const locale = useRendererFormattingLocale()
  const providers = useVaultStore((state) => state.providers)
  const { from, to } = policy.proposal
  const shown = to || from
  const when = (value) => scheduleText(value, t, locale)
  const stops = (value) => minutesText(value.stopAfterMinutes, locale)
  const runs = runsPerDayText(shown.schedule, t, locale)
  const startsAgain = policy.proposal.startsAgain ? t('core:automations.card.startsAgain') : ''

  if (policy.action === 'change') {
    const changes = [
      ['name', t('core:automations.form.name'), (value) => value.name],
      ['prompt', t('core:automations.card.prompt'), (value) => value.prompt],
      ['when', t('core:automations.form.when'), when],
      ['model', t('core:automations.detail.model'), (value) => modelText(value, providers, t)],
      ['permissions', t('core:automations.detail.permissions'), (value) => permissionsText(value.permissionMode, t)],
      ['stops', t('core:automations.detail.stopsAfter'), stops],
    ].filter(([, , read]) => read(from) !== read(to))
    return (
      <div data-ui="automation-proposal" className="text-[12px] leading-[18px]">
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
          {changes.map(([id, label, read]) => (
            <React.Fragment key={id}>
              <dt className="text-text-secondary">{label}</dt>
              <dd className="min-w-0 break-words text-text-primary">
                {id === 'prompt'
                  ? <PromptText>{to.prompt}</PromptText>
                  : <><del className="text-text-tertiary">{read(from)}</del>{' '}<ins className="no-underline">{read(to)}</ins>{id === 'when' && runs ? <span className="text-text-secondary"> · {runs}</span> : null}</>}
              </dd>
            </React.Fragment>
          ))}
        </dl>
        {startsAgain ? <p className="mt-1 text-text-secondary">{startsAgain}</p> : null}
      </div>
    )
  }

  // Deleting or pausing needs no word on how it would have run; starting it now does not depend on its times.
  const access = policy.action !== 'delete' && policy.action !== 'pause'
  return (
    <div data-ui="automation-proposal" className="space-y-0.5 text-[12px] leading-[18px] text-text-secondary">
      <p>
        {policy.action === 'run_now' ? null : <span className="text-text-primary">{when(shown)}</span>}
        {access ? (
          <>
            {policy.action === 'run_now' ? '' : ' · '}{modelText(shown, providers, t)}{' · '}
            <span className={shown.permissionMode === 'full_access' ? 'text-warning-soft' : undefined}>{permissionsText(shown.permissionMode, t)}</span>
            {shown.stopAfterMinutes === DEFAULT_STOP_MINUTES ? '' : ` · ${t('core:automations.detail.stopsAfter')} ${stops(shown)}`}
            {runs && policy.action !== 'run_now' ? ` · ${runs}` : ''}
          </>
        ) : null}
      </p>
      <PromptText>{shown.prompt}</PromptText>
      {policy.action === 'delete' ? <p>{t('core:automations.deleteConfirm.message')}</p> : null}
    </div>
  )
}

/** "Edit first": the form, filled in with the proposal. Saving it answers the card. */
export function AutomationEditFirst({ policy, disabled, onAllow }) {
  const { t } = useRendererTranslation(['core'])
  const [open, setOpen] = React.useState(false)
  const projects = useWorkspaceStore((state) => state.projects)
  const { id, automationId, to } = policy.proposal
  if (!to) return null
  return (
    <>
      <ActionButton variant="ghost" size="xs" className="border-transparent leading-none" disabled={disabled} onClick={() => setOpen(true)} data-ui="automation-edit-first">{t('core:automations.card.editFirst')}</ActionButton>
      {open ? createPortal(
        // Without this, a picture pasted or dropped here would land in the chat's message box.
        <div className="contents" onPaste={stopHere} onDragEnter={stopHere} onDragOver={stopHere} onDrop={stopHere}><AutomationForm
          editing={{ id: automationId, proposalId: id, values: to }} projects={projects.map((project) => ({ id: project.id, name: projectName(project) }))}
          onClose={() => setOpen(false)} onSaved={() => { setOpen(false); onAllow() }}
        /></div>, document.body,
      ) : null}
    </>
  )
}
