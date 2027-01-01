import { normalizeAutomationInput } from '../../common/automations/automation-record.mjs'
import { editAutomationProposal } from '../automations/automation-tool.mjs'
import * as store from '../automations/automation-store.mjs'
import { handleVersioned } from '../ipc/ipc-versioning.mjs'
import { listProjects } from '../workspace/workspace-store.mjs'

/** The Automations page. Everything it saves is checked here, not in the window. */
export function registerAutomationHandlers({ ipcMain, runner, onChange }) {
  const id = (payload) => String(payload?.id ?? '').trim()
  const handle = (channel, run) => handleVersioned(ipcMain, `automations:${channel}`, async (_event, payload = {}) => run(payload))
  const changed = (result) => { onChange(); return result }

  handle('list', () => ({ automations: store.listAutomationsWithLastRun() }))
  handle('runs', (payload) => ({ runs: store.listRuns(id(payload), { before: Number(payload?.before) || 0 }) }))
  handle('save', (payload) => {
    const { value, errors } = normalizeAutomationInput(payload?.value)
    if (errors) return { errors }
    if (!listProjects().some((project) => project.id === value.projectId)) return { errors: [{ field: 'project', code: 'project_missing' }] }
    const automation = id(payload) ? store.updateAutomation(id(payload), value) : store.createAutomation(value)
    if (!automation) return { errors: [{ field: '', code: 'automation_missing' }] }
    return changed({ automation })
  })
  handle('edit-proposal', (payload) => editAutomationProposal(payload?.id, payload?.value))
  handle('pause', (payload) => changed({ automation: store.pauseAutomation(id(payload)) }))
  handle('resume', (payload) => changed({ automation: store.resumeAutomation(id(payload)) }))
  handle('run-now', (payload) => ({ run: runner.runNow(id(payload)) }))
  handle('stop', async (payload) => { await runner.stop(id(payload)); return { ok: true } })
  handle('delete', async (payload) => {
    await runner.stop(id(payload))
    return changed({ ok: store.deleteAutomation(id(payload)) })
  })
  handle('opened', (payload) => {
    const ok = store.markRunsOpened({ threadId: String(payload?.threadId ?? ''), runId: String(payload?.runId ?? ''), automationId: String(payload?.automationId ?? '') })
    if (ok) onChange()
    return { ok }
  })
}
