import { create } from 'zustand'

const api = () => window?.addom?.automations

/** The automations and their newest runs, kept current by the main process. */
const useAutomationsStore = create((set, get) => ({
  automations: null,
  failed: false,
  // The view of the page; empty shows the scheduled ones, or the templates while there are none.
  view: '',
  selectedId: '',
  // The older runs of the selected one: null while closed, or { scrollTop }, so they are as they were after a visit to a run's chat.
  olderRuns: null,
  // The form: null, or { id, values }. `id` is empty for a new one.
  editing: null,

  load: async () => {
    const result = await api()?.list().catch(() => null)
    if (result) set({ automations: result.automations, failed: false })
    else if (!get().automations) set({ failed: true })
  },
  // Loads once and follows changes for as long as the window lives.
  start: () => {
    if (get().automations || !api()) return () => {}
    void get().load()
    return api().onChanged(() => { void get().load() })
  },
  show: (view) => set({ view, selectedId: '', olderRuns: null }),
  select: (id) => set({ view: 'scheduled', selectedId: id, olderRuns: null }),
  setOlderRuns: (olderRuns) => set({ olderRuns }),
  edit: (editing) => set({ editing }),
}))

export const selectAutomationsWantAttention = (state) => Boolean(state.automations?.some((automation) => automation.attention))

/** The chats of the newest runs, named after their automation: they may not be in any loaded chat list. */
export const automationRunThreads = (automations) => (automations || []).filter((automation) => (automation.openRun || automation.lastRun)?.threadId)
  .map((automation) => ({ id: (automation.openRun || automation.lastRun).threadId, turnId: (automation.openRun || automation.lastRun).turnId, title: automation.name, projectId: automation.projectId }))

export default useAutomationsStore
