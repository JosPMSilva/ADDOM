import React from 'react'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import { useRendererFormattingLocale } from '../../i18n/use-formatting-locale.mjs'
import useAppStore from '../../store/useAppStore.js'
import useAutomationsStore from '../../store/useAutomationsStore.js'
import { runTime } from './automation-text.mjs'
import Icon from '../ui/Icon.jsx'
import useToday from './use-today.js'

/** Under the message an automation sent: a clock and the time. Its name shows on hover, and it opens the automation. */
export default function AutomationStartLine({ automation }) {
  const { t } = useRendererTranslation(['core'])
  const locale = useRendererFormattingLocale()
  const exists = useAutomationsStore((state) => Boolean(state.automations?.some((entry) => entry.id === automation.id)))
  useToday()
  const due = runTime(automation.dueAt, locale)
  const started = runTime(automation.startedAt, locale)
  const text = due === started ? t('core:automations.startLine.onTime', { name: automation.name, started })
    : t('core:automations.startLine.late', { name: automation.name, due, started })
  const open = () => {
    useAutomationsStore.getState().select(automation.id)
    useAppStore.getState().setActivePanel('automations')
  }
  const mark = <><Icon name="clock" size={12} className="shrink-0" aria-hidden="true" />{started}</>
  const layout = 'inline-flex items-center gap-1 rounded-sm'
  return (
    <p className="mt-1 text-right text-[12px] text-text-secondary" data-ui="automation-start-line">
      {exists
        ? <button type="button" onClick={open} title={text} aria-label={text} className={`${layout} outline-none hover:text-text-primary focus-visible:ring-1 focus-visible:ring-accent/60`}>{mark}</button>
        : <span title={text} className={layout}>{mark}<span className="sr-only">{text}</span></span>}
    </p>
  )
}
