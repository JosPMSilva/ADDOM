import React from 'react'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import { useRendererFormattingLocale } from '../../i18n/use-formatting-locale.mjs'
import useAppStore, { requestAppAlert } from '../../store/useAppStore.js'
import useSettingsStore from '../../store/useSettingsStore.js'
import useWorkspaceStore from '../../store/useWorkspaceStore.js'
import ActionButton from '../ui/ActionButton.jsx'
import Icon from '../ui/Icon.jsx'
import { ROW_ASIDE, ROW_BUTTON, ROW_ITEM, ROW_MAIN, ROWS } from './automation-rows.mjs'
import { scheduleText } from './automation-text.mjs'

const IDEAS = [
  { id: 'tests', icon: 'test-tube', tone: 'bg-success/10 text-success', schedule: { kind: 'days', days: [1, 2, 3, 4, 5], time: '09:00' } },
  { id: 'dependencies', icon: 'package', tone: 'bg-amber-500/10 text-amber-700 dark:text-amber-400', schedule: { kind: 'days', days: [1], time: '09:00' } },
  { id: 'review', icon: 'git-branch', tone: 'bg-violet-500/10 text-violet-600 dark:text-violet-400', schedule: { kind: 'days', days: [1, 2, 3, 4, 5], time: '17:00' } },
  { id: 'notes', icon: 'file-text', tone: 'bg-sky-500/10 text-sky-700 dark:text-sky-400', schedule: { kind: 'days', days: [5], time: '16:00' } },
]

/** Each one opens the form, filled in. */
export default function AutomationTemplates({ onNew }) {
  const { t } = useRendererTranslation(['core'])
  const locale = useRendererFormattingLocale()
  return (
    <section data-ui="automations-templates">
      <h1 className="font-display text-[22px] leading-8 font-semibold tracking-tight">{t('core:automations.templates')}</h1>
      <ul className={`mt-4 ${ROWS}`}>
        {IDEAS.map(({ id, icon, tone, schedule }) => {
          const name = t(`core:automations.ideas.${id}.name`)
          return (
            <li key={id} className={ROW_ITEM}>
              <button type="button" data-ui="automation-idea" className={ROW_BUTTON} onClick={() => onNew({ name, prompt: t(`core:automations.ideas.${id}.prompt`), schedule })}>
                <span className={`flex size-9 shrink-0 items-center justify-center rounded-[10px] ${tone}`}><Icon name={icon} size={18} /></span>
                <span className={ROW_MAIN}>
                  <span className="block text-[15px] font-medium">{name}</span>
                  <span className="mt-0.5 block text-[13px] text-pretty text-text-secondary">{t(`core:automations.ideas.${id}.note`)}</span>
                </span>
                <span className={`${ROW_ASIDE} @max-[32rem]/automations:pl-13`}>{scheduleText({ schedule }, t, locale)}</span>
              </button>
            </li>
          )
        })}
      </ul>
      <div className="mt-6 flex justify-end">
        <OwnIdea onNew={onNew} t={t} />
      </div>
    </section>
  )
}

/** A chat where the agent sets it up, or the empty form when no project is open or agents may not set any. */
function OwnIdea({ onNew, t }) {
  const projectId = useWorkspaceStore((state) => state.activeProjectId)
  const enabled = useSettingsStore((state) => state.coreSettings?.agentSettings?.setAutomations !== false)
  const [busy, setBusy] = React.useState(false)
  const startChat = async () => {
    setBusy(true)
    const thread = await useWorkspaceStore.getState().createThread()
    setBusy(false)
    if (!thread) return requestAppAlert({ title: t('core:automations.error.action_failed'), message: useWorkspaceStore.getState().error })
    const app = useAppStore.getState()
    if (app.activeThreadId !== thread.id || app.activePanel !== 'automations') return
    app.setActivePanel('chat')
    app.queueChatDraftInjection({ text: t('core:automations.empty.draft'), threadId: thread.id, mode: 'once', source: 'automations' })
  }
  const chat = Boolean(projectId) && enabled
  return (
    <ActionButton variant="primary" size="md" data-ui={chat ? 'automation-chat' : 'automation-new'} disabled={busy} onClick={chat ? startChat : () => onNew()}>
      <Icon name={chat ? 'chat-circle' : 'plus'} size={16} />
      <span className="[text-box:trim-both_cap_alphabetic]">{t(chat ? 'core:automations.empty.action' : 'core:automations.newTitle')}</span>
    </ActionButton>
  )
}
