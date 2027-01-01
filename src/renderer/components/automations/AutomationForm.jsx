import React from 'react'
import { buildProviderModelSelectionList } from '../../../common/api-clients/model-catalog-visibility.mjs'
import { providerIsSelectable, providerIsUsable, sortProvidersByAvailability } from '../../../common/api-clients/provider-readiness.mjs'
import { MIN_INTERVAL_MINUTES, localDateKey } from '../../../common/automations/automation-schedule.mjs'
import { MAX_AUTOMATION_NAME, STOP_AFTER_MINUTES } from '../../../common/automations/automation-record.mjs'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import { useRendererFormattingLocale } from '../../i18n/use-formatting-locale.mjs'
import useChatStore from '../../store/useChatStore.js'
import useSettingsStore from '../../store/useSettingsStore.js'
import useVaultStore from '../../store/useVaultStore.js'
import { requestAppConfirm } from '../../store/useAppStore.js'
import { formatEffortLabel } from '../chat/chat-composer-control-rail-labels.mjs'
import { DIALOG_Z_ELEVATED } from '../dialog-layering.mjs'
import { roleEffortOptions } from '../settings/role-effort-options.mjs'
import ActionButton from '../ui/ActionButton.jsx'
import DialogShell from '../ui/DialogShell.jsx'
import Icon from '../ui/Icon.jsx'
import { useDialogEscapeDismiss } from '../use-dialog-escape-dismiss.mjs'
import { useDialogFocusTrap } from '../use-dialog-focus-trap.mjs'
import { dayName, minutesText, nextRunText, previewNextRun, runsPerDayText } from './automation-text.mjs'
import { useScheduleTime } from './use-today.js'

const DAYS = [1, 2, 3, 4, 5, 6, 7]
const WEEKDAYS = [1, 2, 3, 4, 5]
const REPEATS = ['daily', 'weekdays', 'custom', 'interval', 'once']
const FIELD = 'rounded-lg border border-transparent bg-text-primary/5 text-sm text-text-primary outline-none transition-colors placeholder:text-text-tertiary hover:border-border-hover focus:border-accent/60 focus:ring-1 focus:ring-accent/20 aria-[invalid=true]:border-danger-border'
const INPUT = `${FIELD} h-8 px-2`
const SELECT = 'settings-select max-w-full! h-8! bg-text-primary/5! hover:bg-text-primary/10!'
// Which error belongs to which value; every other value is part of the schedule.
const FIELD_OF = { name: 'name', prompt: 'prompt', projectId: 'project', providerId: 'model', model: 'model', effort: 'effort', permissionMode: 'mode', stopAfterMinutes: 'stopAfterMinutes' }
// A missing model can also mean the provider in Advanced needs to change.
const ADVANCED = ['endsOn', 'effort', 'stopAfterMinutes']
const UNITS = { minutes: 1, hours: 60, days: 24 * 60 }
const MODES = [['ask', 'ask'], ['autonomy', 'autonomy'], ['full_access', 'fullAccess']]

const repeatOf = (schedule) => (schedule.kind !== 'days' ? schedule.kind : schedule.days.length === 7 ? 'daily' : schedule.days.join() === WEEKDAYS.join() ? 'weekdays' : 'custom')

/** What the form starts from: the automation being edited, or the chat's current choices. */
function initialForm(values) {
  const schedule = values.schedule || { kind: 'days', days: DAYS, time: '09:00' }
  const chat = useChatStore.getState()
  const minutes = schedule.everyMinutes || 60
  const unit = ['days', 'hours', 'minutes'].find((entry) => minutes % UNITS[entry] === 0)
  return {
    name: values.name || '', prompt: values.prompt || '', projectId: values.projectId || '',
    providerId: values.providerId || chat.selectedProvider || '', model: values.model || (values.providerId ? '' : chat.selectedModel || ''), effort: values.effort || '',
    permissionMode: values.permissionMode || 'ask', stopAfterMinutes: values.stopAfterMinutes || STOP_AFTER_MINUTES[0], endsOn: values.endsOn || '',
    repeat: repeatOf(schedule), date: schedule.date || localDateKey(Date.now() + 24 * 60 * 60 * 1000), time: schedule.time || '09:00', days: repeatOf(schedule) === 'custom' ? schedule.days : WEEKDAYS,
    every: String(minutes / UNITS[unit]), unit,
  }
}

function toValue(form, saved) {
  const everyMinutes = form.every.trim() === '' ? NaN : Number(form.every) * UNITS[form.unit]
  // The same interval keeps counting from where it did; a new one counts from now.
  const from = saved?.kind === 'interval' && saved.everyMinutes === everyMinutes ? saved.from : undefined
  const schedule = form.repeat === 'interval' ? { kind: 'interval', everyMinutes, from }
    : form.repeat === 'once' ? { kind: 'once', date: form.date, time: form.time }
      : { kind: 'days', days: form.repeat === 'daily' ? DAYS : form.repeat === 'weekdays' ? WEEKDAYS : form.days, time: form.time }
  const { name, prompt, projectId, providerId, model, effort, permissionMode, stopAfterMinutes, endsOn } = form
  return { name, prompt, projectId, providerId, model, effort, permissionMode, stopAfterMinutes, endsOn: form.repeat === 'once' ? '' : endsOn, schedule }
}

/** A setting on one line: its name at the left, its control at the right. */
function Row({ id, label, error, children, below = null }) {
  return (
    <div className="py-1.5">
      <div className="flex min-h-8 flex-wrap items-center justify-between gap-2">
        <label htmlFor={id} className="text-sm text-text-secondary">{label}</label>
        <div className="ml-auto flex min-w-0 max-w-full flex-wrap items-center justify-end gap-1.5">{children}</div>
      </div>
      {below}
      {error ? <p id={`${id}-error`} role="alert" className="pb-1 text-right text-[12px] text-danger-soft">{error}</p> : null}
    </div>
  )
}

/** `editing`: { id, values }, or with `proposalId` what an agent proposed, which saving also allows. */
export default function AutomationForm({ editing, projects, onClose, onSaved }) {
  const { t } = useRendererTranslation(['core', 'settings'])
  const locale = useRendererFormattingLocale()
  const dialogRef = React.useRef(null)
  const [form, setForm] = React.useState(() => initialForm(editing.values))
  const [errors, setErrors] = React.useState([])
  const [busy, setBusy] = React.useState(false)
  // Open when something in there was set, so nobody saves a setting they did not see.
  const [advanced, setAdvanced] = React.useState(() => Boolean(form.effort || form.endsOn) || form.stopAfterMinutes !== STOP_AFTER_MINUTES[0])
  useDialogFocusTrap(true, dialogRef)
  // Escape and Cancel ask before anything entered here is lost.
  const [opened] = React.useState(form)
  const asking = React.useRef(false)
  const dismiss = async () => {
    if (asking.current) return
    if (Object.keys(form).every((key) => String(form[key]) === String(opened[key]))) return onClose()
    asking.current = true
    const confirmed = await requestAppConfirm({
      title: t('core:sourceControl.discard.title'), message: t('core:automations.form.discardMessage'),
      confirmLabel: t('core:editor.git.widget.discard'), cancelLabel: t('core:automations.form.keepEditing'), tone: 'danger',
    })
    asking.current = false
    if (confirmed) onClose()
  }
  useDialogEscapeDismiss(true, dialogRef, dismiss)

  const allProviders = useVaultStore((state) => state.providers)
  const modelCatalogVisibility = useSettingsStore((state) => state.modelCatalogVisibility)
  const providers = sortProvidersByAvailability((allProviders || []).filter((provider) => providerIsSelectable(provider) || provider.id === form.providerId))
  const provider = providers.find((entry) => entry.id === form.providerId) || null
  const models = buildProviderModelSelectionList({ providerId: provider?.id, models: provider?.models ?? [], modelCatalogVisibility, selectedModel: form.model, toolsOnly: true })
  const efforts = roleEffortOptions(provider, form.model)

  // Changing a field takes its own error away; the others stay until they are changed too.
  const put = (patch) => {
    const changed = new Set(Object.keys(patch).map((key) => FIELD_OF[key] || 'schedule'))
    setForm((current) => ({ ...current, ...patch }))
    setErrors((current) => current.filter(({ field }) => !changed.has(field === 'endsOn' ? 'schedule' : field)))
  }
  const error = (field) => { const found = errors.find((entry) => entry.field === field); return found ? t(`core:automations.error.${found.code}`) : '' }
  const invalid = (field, id) => (error(field) ? { 'aria-invalid': true, 'aria-describedby': `${id}-error` } : {})
  const runsADay = runsPerDayText({ kind: form.repeat, everyMinutes: Number(form.every) * UNITS[form.unit] }, t, locale)

  const now = useScheduleTime()
  const value = toValue(form, editing.values.schedule)
  const next = previewNextRun({ ...value, status: editing.values.status }, now)

  const save = async () => {
    setBusy(true)
    const result = await (editing.proposalId ? window.addom.automations.editProposal(editing.proposalId, value) : window.addom.automations.save({ id: editing.id, value })).catch(() => null)
    setBusy(false)
    if (result?.automation || result?.ok) return onSaved(result.automation)
    const found = result?.errors || [{ field: '', code: 'save_failed' }]
    setErrors(found)
    if (found.some(({ field }) => ADVANCED.includes(field))) setAdvanced(true)
  }

  const footer = (
    <div className="flex flex-wrap items-center justify-end gap-2">
      {next && !error('') ? (
        <span aria-live="polite" className="mr-auto flex items-center gap-2 text-[13px] text-text-secondary">
          <Icon name="clock" size={15} />{nextRunText(next, t, locale)}
        </span>
      ) : null}
      {error('') ? <p role="alert" className="mr-auto text-[12px] text-danger-soft">{error('')}</p> : null}
      <div className="flex items-center gap-2">
        <ActionButton variant="ghost" size="md" onClick={() => void dismiss()}>
          <span className="[text-box:trim-both_cap_alphabetic]">{t('core:common.cancel')}</span>
        </ActionButton>
        <ActionButton variant="primary" size="md" disabled={busy} type="submit" form="automation-form">
          <span className="[text-box:trim-both_cap_alphabetic]">{t(editing.proposalId ? 'core:automations.form.allow' : editing.id ? 'core:automations.actions.save' : 'core:automations.form.create')}</span>
        </ActionButton>
      </div>
    </div>
  )

  return (
    <div className={`fixed inset-0 ${DIALOG_Z_ELEVATED} flex items-center justify-center bg-overlay-scrim px-4 py-6`} data-ui="automation-form">
      <div ref={dialogRef} tabIndex={-1} className="flex max-h-full w-full max-w-[41rem] outline-none">
        {/* The gutter keeps the fields in line with the footer, with or without a scrollbar. */}
        <DialogShell aria-label={t(editing.id ? 'core:automations.editTitle' : 'core:automations.newTitle')} footer={footer} className="flex max-h-full flex-col [&>div]:border-0 [&>div]:px-6 [&>div:first-child]:min-h-0 [&>div:first-child]:overflow-y-auto [&>div:first-child]:pt-5 [&>div:first-child]:pr-3.5 [&>div:first-child]:[scrollbar-gutter:stable] [&>div:last-child]:pb-5">
          <form id="automation-form" className="flex flex-col gap-3" noValidate onSubmit={(event) => { event.preventDefault(); void save() }}>
            <input id="automation-name" type="text" maxLength={MAX_AUTOMATION_NAME} value={form.name} onChange={(event) => put({ name: event.target.value })} aria-label={t('core:automations.form.name')} placeholder={t('core:automations.form.name')}
              className="-mx-2 block w-[calc(100%+1rem)] truncate rounded-lg bg-transparent px-2 font-display text-xl leading-8 font-semibold tracking-tight text-text-primary outline-none transition-colors placeholder:text-text-tertiary hover:bg-text-primary/5" />
            <div>
              <div data-field-box className={`relative rounded-xl border bg-text-primary/5 transition-colors ${error('prompt') ? 'border-danger-border' : 'border-transparent'}`}>
                {/* Grows with the text, then scrolls. */}
                <textarea id="automation-prompt" autoFocus value={form.prompt} onChange={(event) => put({ prompt: event.target.value })} aria-label={t('core:automations.form.prompt')} placeholder={t('core:automations.form.promptPlaceholder')}
                  className="block max-h-[min(15rem,35vh)] min-h-16 w-full resize-none bg-transparent px-3.5 pt-3 pb-1 text-sm leading-5 text-text-primary outline-none [field-sizing:content] placeholder:text-text-tertiary" {...invalid('prompt', 'automation-prompt')} />
                <span data-field-ring aria-hidden="true" className="pointer-events-none absolute -inset-px rounded-xl" />
                <div className="flex flex-wrap items-center gap-1 px-1.5 pb-1.5">
                  <select id="automation-provider" aria-label={t('core:uiLabels.provider')} value={form.providerId} onChange={(event) => put({ providerId: event.target.value, model: '', effort: '' })} className="settings-select max-w-full!">
                    {provider ? null : <option value={form.providerId}>{form.providerId || t('core:uiLabels.provider')}</option>}
                    {providers.map((entry) => <option key={entry.id} value={entry.id} disabled={!providerIsUsable(entry)}>{entry.name}</option>)}
                  </select>
                  <select id="automation-model" aria-label={t('core:uiLabels.model')} value={form.model} onChange={(event) => put({ model: event.target.value, effort: '' })} className="settings-select max-w-full!" {...invalid('model', 'automation-model')}>
                    {models.some((entry) => entry.id === form.model) ? null : <option value={form.model}>{form.model || t('core:uiLabels.model')}</option>}
                    {models.map((entry) => <option key={entry.id} value={entry.id}>{entry.label || entry.id}</option>)}
                  </select>
                  <select id="automation-permissions" aria-label={t('core:automations.detail.permissions')} title={t(`core:automations.form.modeNote.${form.permissionMode}`)} value={form.permissionMode} onChange={(event) => put({ permissionMode: event.target.value })} className="settings-select ml-auto max-w-full!">
                    {MODES.map(([mode, key]) => <option key={mode} value={mode}>{t(`settings:blocks.executionMode.mode.${key}`)}</option>)}
                  </select>
                </div>
              </div>
              {error('prompt') ? <p id="automation-prompt-error" role="alert" className="mt-1.5 text-[12px] text-danger-soft">{error('prompt')}</p> : null}
              {error('model') ? <p id="automation-model-error" role="alert" className="mt-1.5 text-[12px] text-danger-soft">{error('model')}</p> : null}
              {form.permissionMode === 'full_access' ? <p className="mt-1.5 text-[12px] text-warning-soft">{t('core:automations.form.modeNote.full_access')}</p> : null}
            </div>

            <div className="space-y-1">
              <Row id="automation-repeat" label={t('core:automations.form.repeat')} below={(
                <>
                  {form.repeat === 'custom' ? (
                    <div role="group" aria-label={t('core:automations.form.custom')} className="flex flex-wrap justify-end gap-1 py-1.5">
                      {DAYS.map((day) => {
                        const on = form.days.includes(day)
                        return (
                          <button key={day} type="button" aria-pressed={on} aria-label={dayName(day, locale, 'long')} onClick={() => put({ days: on ? form.days.filter((entry) => entry !== day) : [...form.days, day].sort() })}
                            className={`h-7 min-w-10 rounded-md px-2 text-[12.5px] outline-none transition-colors focus-visible:ring-1 focus-visible:ring-accent/60 ${on ? 'bg-text-primary/12 font-medium text-text-primary' : 'text-text-secondary hover:bg-text-primary/6 hover:text-text-primary'}`}>
                            <span className="block [text-box:trim-both_cap_alphabetic]">{dayName(day, locale)}</span>
                          </button>
                        )
                      })}
                    </div>
                  ) : null}
                  {error('schedule') ? <p id="automation-schedule-error" role="alert" className="pb-1 text-right text-[12px] text-danger-soft">{error('schedule')}</p>
                    : runsADay ? <p className="pb-1 text-right text-[12px] text-text-tertiary">{runsADay}</p> : null}
                </>
              )}>
                <select id="automation-repeat" value={form.repeat} onChange={(event) => put({ repeat: event.target.value })} className={SELECT}>
                  {REPEATS.map((repeat) => <option key={repeat} value={repeat}>{t(`core:automations.form.${repeat}`)}</option>)}
                </select>
                {form.repeat === 'once' ? <input id="automation-date" type="date" aria-label={t('core:automations.form.date')} value={form.date} min={localDateKey(Date.now())} onChange={(event) => put({ date: event.target.value })} className={`${INPUT} w-36`} {...invalid('schedule', 'automation-schedule')} /> : null}
                {form.repeat === 'interval' ? (
                  <>
                    <input id="automation-every" type="number" aria-label={t('core:automations.form.every')} min={form.unit === 'minutes' ? MIN_INTERVAL_MINUTES : 1} step={1} value={form.every} onChange={(event) => put({ every: event.target.value })} className={`${INPUT} w-16`} {...invalid('schedule', 'automation-schedule')} />
                    <select aria-label={t('core:automations.form.unit')} value={form.unit} onChange={(event) => put({ unit: event.target.value })} className={SELECT}>
                      <option value="minutes">{t('core:automations.form.minutes')}</option>
                      <option value="hours">{t('core:automations.form.hours')}</option>
                      <option value="days">{t('core:automations.form.days')}</option>
                    </select>
                  </>
                ) : <input id="automation-time" type="time" aria-label={t('core:automations.form.time')} value={form.time} onChange={(event) => put({ time: event.target.value })} className={`${INPUT} w-28`} {...invalid('schedule', 'automation-schedule')} />}
              </Row>
              <Row id="automation-project" label={t('core:automations.detail.project')} error={error('project')}>
                <select id="automation-project" value={form.projectId} onChange={(event) => put({ projectId: event.target.value })} className={SELECT} {...invalid('project', 'automation-project')}>
                  {projects.some((project) => project.id === form.projectId) ? null : <option value="">{t('core:automations.error.project_missing')}</option>}
                  {projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
                </select>
              </Row>
            </div>

            <button type="button" aria-expanded={advanced} onClick={() => setAdvanced(!advanced)} data-ui="automation-advanced" className="flex min-h-7 items-center gap-1.5 self-stretch rounded-md text-left text-[13px] text-text-secondary outline-none transition-colors hover:text-text-primary focus-visible:ring-1 focus-visible:ring-accent/60">
              {t('core:automations.form.advanced')}<Icon name={advanced ? 'caret-down' : 'caret-right'} size={12} className="shrink-0" aria-hidden="true" />
            </button>
            {advanced ? (
              <div className="space-y-1">
                {efforts.length > 0 || form.effort ? (
                  <Row id="automation-effort" label={t('core:automations.form.effort')}>
                    <select id="automation-effort" value={form.effort} onChange={(event) => put({ effort: event.target.value })} className={SELECT}>
                      <option value="">{t('core:automations.form.defaultEffort')}</option>
                      {[...new Set([...efforts, form.effort].filter(Boolean))].map((level) => <option key={level} value={level}>{formatEffortLabel(level, t)}</option>)}
                    </select>
                  </Row>
                ) : null}
                <Row id="automation-stop" label={t('core:automations.detail.stopsAfter')}>
                  <select id="automation-stop" value={form.stopAfterMinutes} onChange={(event) => put({ stopAfterMinutes: Number(event.target.value) })} className={SELECT}>
                    {STOP_AFTER_MINUTES.map((minutes) => <option key={minutes} value={minutes}>{minutesText(minutes, locale)}</option>)}
                  </select>
                </Row>
                {form.repeat === 'once' ? null : (
                  <Row id="automation-ends" label={t('core:automations.form.ends')} error={error('endsOn')}>
                    <input id="automation-ends" type="date" value={form.endsOn} min={localDateKey(Date.now())} onChange={(event) => put({ endsOn: event.target.value })} className={`${INPUT} w-36`} {...invalid('endsOn', 'automation-ends')} />
                  </Row>
                )}
              </div>
            ) : null}
          </form>
        </DialogShell>
      </div>
    </div>
  )
}
