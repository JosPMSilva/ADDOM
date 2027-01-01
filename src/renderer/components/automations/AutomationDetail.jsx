import React from 'react'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import { useRendererFormattingLocale } from '../../i18n/use-formatting-locale.mjs'
import useAutomationsStore from '../../store/useAutomationsStore.js'
import useVaultStore from '../../store/useVaultStore.js'
import useAppStore, { requestAppAlert, requestAppConfirm } from '../../store/useAppStore.js'
import ActionButton from '../ui/ActionButton.jsx'
import Icon from '../ui/Icon.jsx'
import IconButton from '../ui/IconButton.jsx'
import PointerMenu from '../ui/PointerMenu.jsx'
import AutomationRuns from './AutomationRuns.jsx'
import { automationState, modelName, nextRunText, permissionsText, scheduleText } from './automation-text.mjs'

export default function AutomationDetail({ automation, projectName, onBack }) {
  const { t } = useRendererTranslation(['core', 'settings'])
  const locale = useRendererFormattingLocale()
  const edit = useAutomationsStore((state) => state.edit)
  const providers = useVaultStore((state) => state.providers)
  const [busy, setBusy] = React.useState(false)
  const [menu, setMenu] = React.useState(null)
  const menuButton = React.useRef(null)
  const api = window.addom.automations
  const { openRun } = automation
  // The row that was pressed is gone, so the focus moves to the page it opened.
  const heading = React.useRef(null)
  React.useEffect(() => { heading.current?.focus({ preventScroll: true }) }, [])
  const paused = automation.status === 'paused'

  // Says so when something could not be done. The buttons rest for a moment afterwards, because Run now and Stop
  // take each other's place and a double click must not do both.
  const act = async (work) => {
    setBusy(true)
    try { await work() } catch (error) {
      void requestAppAlert({ title: t('core:automations.error.action_failed'), message: String(error?.message || '') })
    }
    setTimeout(() => setBusy(false), 400)
  }

  // A run that never had a chat is read here; the others once their chat was opened.
  const unread = automation.attention && !automation.attention.threadId ? automation.attention.id : ''
  React.useEffect(() => { if (unread) api.opened({ runId: unread }).catch(() => {}) }, [api, unread])

  const remove = async () => {
    const confirmed = await requestAppConfirm({
      title: t('core:automations.deleteConfirm.title', { name: automation.name }),
      message: t(openRun ? 'core:automations.deleteConfirm.messageRunning' : 'core:automations.deleteConfirm.message'),
      confirmLabel: t('core:automations.actions.delete'), cancelLabel: t('core:common.cancel'), tone: 'danger',
    })
    if (confirmed) await act(() => api.delete(automation.id))
  }

  // A run in progress has its own row, so this line stays on when the next one is.
  const timing = automation.status === 'active' ? nextRunText(automation.nextRunAt, t, locale)
    : automationState({ ...automation, attention: null, openRun: null }, t, locale).text
  const closeMenu = React.useCallback((refocus) => { setMenu(null); if (refocus) menuButton.current?.focus() }, [])
  const toggleMenu = () => {
    const { right, bottom } = menuButton.current.getBoundingClientRect()
    setMenu((open) => (open ? null : { point: { x: right, y: bottom + 4 }, trigger: menuButton.current, alignEnd: true }))
  }
  const choose = (id) => {
    closeMenu(true)
    if (id === 'delete') void remove()
    else void act(() => api[id](automation.id))
  }

  return (
    <article className="relative flex min-w-0 flex-col" data-ui="automation-detail">
      <header className="flex flex-wrap items-center justify-between gap-3">
        {/* In the space beside the menu, so the name keeps its place; before the name in a narrow window. */}
        <IconButton size="md" label={t('core:sourceControl.detail.back')} onClick={onBack} data-ui="automation-back" className="@max-[45rem]/automations:-ml-2 @max-[45rem]/automations:-mr-1 @min-[45rem]/automations:absolute @min-[45rem]/automations:top-0 @min-[45rem]/automations:-left-10">
          <Icon name="arrow-left" size={16} />
        </IconButton>
        <h1 ref={heading} tabIndex={-1} className="min-w-0 flex-[1_1_16rem] font-display text-[22px] leading-8 font-semibold tracking-tight outline-none wrap-anywhere">{automation.name}</h1>
        <div className="flex items-center gap-2">
          <IconButton ref={menuButton} size="md" label={t('core:automations.actions.more')} aria-haspopup="menu" aria-expanded={Boolean(menu)} onClick={toggleMenu} data-ui="automation-more"><Icon name="dots-three" size={17} /></IconButton>
          <ActionButton variant="quiet" size="md" data-ui="automation-edit" onClick={() => edit({ id: automation.id, values: automation })}>
            <Icon name="pencil-simple" size={15} />
            <span className="[text-box:trim-both_cap_alphabetic]">{t('core:automations.actions.edit')}</span>
          </ActionButton>
          <ActionButton variant={paused ? 'quiet' : 'primary'} size="md" aria-disabled={busy} onClick={() => { if (!busy) void act(() => (openRun ? api.stop(automation.id) : api.runNow(automation.id))) }}>
            <Icon name={openRun ? 'stop' : 'play'} size={15} />
            <span className="[text-box:trim-both_cap_alphabetic]">{t(openRun ? 'core:automations.actions.stop' : 'core:automations.actions.runNow')}</span>
          </ActionButton>
          {paused ? (
            <ActionButton variant="primary" size="md" data-ui="automation-resume" aria-disabled={busy} onClick={() => { if (!busy) { menuButton.current?.focus(); void act(() => api.resume(automation.id)) } }}>
              <Icon name="clock" size={15} />
              <span className="[text-box:trim-both_cap_alphabetic]">{t('core:automations.actions.resume')}</span>
            </ActionButton>
          ) : null}
        </div>
      </header>
      <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-[13px] text-text-secondary">
        {projectName ? <span className="flex min-w-0 items-center gap-1.5 wrap-anywhere"><Icon name="folder" size={15} />{projectName}</span> : null}
        <span className="flex items-center gap-1.5"><Icon name="clock" size={15} />{scheduleText(automation, t, locale)}</span>
        <span className="wrap-anywhere">{modelName(automation, providers)} · {permissionsText(automation.permissionMode, t)}</span>
        {automation.setBy === 'agent' ? (
          <span className="flex items-center gap-1.5"><Icon name="robot" size={15} />
            {automation.setByProjectId
              ? <button type="button" data-ui="automation-set-by" title={t('core:automations.actions.openChat')} onClick={() => useAppStore.getState().requestOpenThread({ projectId: automation.setByProjectId, threadId: automation.setByThreadId })} className="rounded-sm underline decoration-text-primary/30 underline-offset-4 outline-none hover:text-text-primary focus-visible:ring-2 focus-visible:ring-accent/60">{t('core:automations.detail.setByAgent')}</button>
              : t('core:automations.detail.setByAgent')}
          </span>
        ) : null}
      </div>
      <PointerMenu menu={menu} label={t('core:automations.actions.more')} dataUi="automation-menu" onClose={closeMenu} onSelect={choose} items={[
        ...(automation.status === 'active' ? [{ id: 'pause', icon: 'pause', label: t('core:automations.actions.pause') }] : []),
        { id: 'delete', icon: 'trash', danger: true, label: t('core:automations.actions.delete') },
      ]} />

      {automation.prompt.trim() !== automation.name ? <Instructions text={automation.prompt} t={t} /> : null}
      <AutomationRuns automation={automation} timing={`${timing}${automation.status === 'ended' && !openRun ? ` · ${t('core:automations.state.endedHint')}` : ''}`} t={t} locale={locale} />
    </article>
  )
}

/** The instructions, two lines of them until the user asks for the rest. */
function Instructions({ text, t }) {
  const ref = React.useRef(null)
  const [open, setOpen] = React.useState(false)
  const [longer, setLonger] = React.useState(false)
  React.useLayoutEffect(() => {
    const node = ref.current
    const measure = () => { if (!open) setLonger(node.scrollHeight > node.clientHeight + 1) }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    return () => observer.disconnect()
  }, [text, open])
  return (
    <div className="mt-5 text-sm">
      <p ref={ref} data-text-selection-surface="automation" className={`leading-6 whitespace-pre-wrap wrap-anywhere ${open ? '' : 'line-clamp-2'}`}>{text}</p>
      {longer ? (
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="mt-1 rounded text-[13px] text-text-secondary outline-none hover:text-text-primary focus-visible:ring-2 focus-visible:ring-accent/60">
          {t(open ? 'core:chat.userMessage.showLess' : 'core:backgroundJobs.showAll')}
        </button>
      ) : null}
    </div>
  )
}
