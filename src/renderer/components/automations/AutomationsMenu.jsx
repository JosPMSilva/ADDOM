import React from 'react'
import { DAILY_LIMIT_HOURS, normalizeAutomationDailyLimit } from '../../../common/automations/automation-record.mjs'
import { formatNumber } from '../../i18n/formatters.mjs'
import { useRendererFormattingLocale } from '../../i18n/use-formatting-locale.mjs'
import { requestAppAlert } from '../../store/useAppStore.js'
import useSettingsStore from '../../store/useSettingsStore.js'

const ITEM = 'flex min-w-0 items-center gap-2 rounded-lg px-3 py-1.5 text-left outline-none transition-colors hover:text-text-primary focus-visible:ring-2 focus-visible:ring-accent/60'

/** The page's two views and the setting they share: beside the content, or above it in a narrow window. */
export default function AutomationsMenu({ view, wantsAttention, onView, t }) {
  const item = (id, label, dot) => (
    <button type="button" data-ui={`automations-view-${id}`} aria-current={view === id ? 'page' : undefined} onClick={() => onView(id)}
      className={`${ITEM} text-[15px] ${view === id ? 'bg-text-primary/8 font-medium text-text-primary' : 'text-text-secondary hover:bg-text-primary/5'}`}>
      <span className="min-w-0 wrap-anywhere">{label}</span>
      {dot ? <><span className="ml-auto size-1.5 shrink-0 rounded-full bg-text-primary" /><span className="sr-only">, {t('core:automations.wantsAttention')}</span></> : null}
    </button>
  )
  return (
    <nav aria-label={t('core:automations.title')} data-ui="automations-menu" className="flex items-center gap-0.5 @max-[45rem]/automations:-mx-3 @min-[45rem]/automations:flex-col @min-[45rem]/automations:items-stretch">
      {item('scheduled', t('core:automations.scheduled'), wantsAttention)}
      {item('templates', t('core:automations.templates'))}
      <Settings t={t} />
    </nav>
  )
}

function Settings({ t }) {
  const id = React.useId()
  const locale = useRendererFormattingLocale()
  const dailyLimit = useSettingsStore((state) => normalizeAutomationDailyLimit(state.coreSettings?.automationDailyLimitHours))
  const changeLimit = (event) => {
    window.addom.settings.set({ automationDailyLimitHours: Number(event.target.value) }).catch(() => {
      void requestAppAlert({ title: t('core:automations.error.action_failed'), message: t('core:automations.error.save_failed') })
    })
  }
  return (
    <>
      <button type="button" title={t('core:automations.dailyLimit')} data-ui="automation-settings" popoverTarget={id}
        className={`${ITEM} text-[13px] text-text-secondary hover:bg-text-primary/5 @max-[45rem]/automations:ml-auto @min-[45rem]/automations:mt-5`}>
        {t('core:uiLabels.settings')}
      </button>
      <div id={id} popover="auto" className="fixed inset-auto m-0 mt-1 w-max max-w-[90vw] rounded-xl border border-border-strong bg-surface-panel py-2 pr-2 pl-4 text-[13px] text-text-primary shadow-xl [position-area:block-end_span-inline-end] [position-try-fallbacks:flip-inline]">
        <label className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 font-medium">
          {t('core:automations.dailyLimit')}
          <select value={dailyLimit} onChange={changeLimit} className="settings-select">
            {DAILY_LIMIT_HOURS.map((hours) => <option key={hours} value={hours}>{formatNumber(hours, { locale, style: 'unit', unit: 'hour', unitDisplay: 'long' })}</option>)}
          </select>
        </label>
      </div>
    </>
  )
}
