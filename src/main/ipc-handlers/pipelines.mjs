// The saved workflows, for the composer's "/pipeline " menu. Runs go through a chat turn
// (src/main/chat/required-command.mjs).
import electron from 'electron'
import { handleVersioned } from '../ipc/ipc-versioning.mjs'
import { enabledCustomPipelines, listPipelines } from '../moa/pipeline-definitions.mjs'
import { getSettings } from '../settings.mjs'

const { ipcMain } = electron

export function registerPipelineHandlers(ipcMainImpl = ipcMain) {
  handleVersioned(ipcMainImpl, 'pipeline:list', async () => {
    const pipelines = listPipelines({ customPipelines: enabledCustomPipelines(getSettings()) })
    return { ok: true, pipelines, count: pipelines.length }
  })
}
