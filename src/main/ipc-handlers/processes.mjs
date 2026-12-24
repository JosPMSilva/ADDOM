import path from 'node:path'
import { ipcMain } from 'electron'
import {
  listBackgroundCommands,
  stopBackgroundCommand,
  stopAllBackgroundCommands,
} from '../tools/fs-tools.mjs'
import {
  listOpenAIBackgroundJobs,
  stopAllOpenAIBackgroundJobs,
  stopOpenAIBackgroundJob,
} from '../api-clients/openai-background-jobs.mjs'
import { handleVersioned } from '../ipc/ipc-versioning.mjs'
import { forgetFinishedBackgroundJobs, readBackgroundCommandOutput, recoverBackgroundCommands, refreshBackgroundCommands, stopBackgroundCommands } from '../tools/command-tools-background.mjs'
import { readForegroundCommandOutput } from '../tools/foreground-command-registry.mjs'
import { createRecoveredJobInputs } from './recovered-job-inputs.mjs'
import { clearThreadCommands, listPanelCommands, readThreadCommandOutput, readToolCallCommandOutput, readToolCallInput } from '../chat/command-history.mjs'
import { getThreadLocation } from '../workspace/workspace-store.mjs'

const { withRecordedInput } = createRecoveredJobInputs({ readInput: readToolCallInput })

// The quit dialog groups running commands by thread, so each job carries its thread's title and
// its project's folder name; a thread that is gone leaves the title empty.
function withThreadNames(jobs) {
  const titles = new Map()
  const titleOf = (threadId) => {
    if (!titles.has(threadId)) {
      let title = ''
      try { title = threadId ? String(getThreadLocation(threadId)?.title || '') : '' } catch { title = '' }
      titles.set(threadId, title)
    }
    return titles.get(threadId)
  }
  return jobs.map((job) => ({
    ...job,
    threadTitle: titleOf(String(job?.threadId || '')),
    projectName: job?.projectRoot ? path.basename(String(job.projectRoot)) : '',
  }))
}

function threadIdList(value) {
  return (Array.isArray(value) ? value : []).map((id) => String(id ?? '').trim()).filter(Boolean).slice(0, 200)
}

// A command row's output: live while it runs, then from its tool result in the timeline. A
// left-running job row points at the tool result of the command that started it.
function readJobOutput(id) {
  if (id.startsWith('cmdrun-')) return readForegroundCommandOutput(id)
  if (id.startsWith('cmd-')) return readThreadCommandOutput(id)
  const read = readBackgroundCommandOutput(id)
  if (read?.job?.origin !== 'foreground_leftover' || !read.job.toolCallId) return read
  const recorded = readToolCallCommandOutput({ threadId: read.job.threadId, toolCallId: read.job.toolCallId })
  return recorded ? { ...read, ...recorded } : read
}

export function registerProcessHandlers() {
  recoverBackgroundCommands().catch(() => {})
  // includeFinished adds recently ended jobs for the jobs panel; quit checks list running ones only,
  // with statusOnly, since they need no program names or ports.
  handleVersioned(ipcMain, 'processes:list-background', async (_event, { project, includeFinished, statusOnly } = {}) => {
    await refreshBackgroundCommands({ statusOnly: statusOnly === true })
    return {
      jobs: withThreadNames([
        ...listBackgroundCommands({ projectRoot: project || '', includeFinished: includeFinished === true }).map((job) => ({
          ...withRecordedInput(job),
          kind: 'command',
        })),
        ...listOpenAIBackgroundJobs({ projectRoot: project || '' }),
      ].sort((a, b) => (Number(b.startedAt || 0) || 0) - (Number(a.startedAt || 0) || 0))),
      serverTime: Date.now(),
    }
  })

  handleVersioned(ipcMain, 'processes:read-background-output', async (_event, { id } = {}) => (
    readJobOutput(String(id || '').trim())
  ))

  // The Commands panel alone lists foreground commands; quit checks and counts never see them.
  handleVersioned(ipcMain, 'processes:list-commands', async (_event, { threadIds } = {}) => ({
    commands: listPanelCommands(threadIdList(threadIds)),
    serverTime: Date.now(),
  }))

  // Clear finished hides finished command rows and forgets finished jobs; the timeline keeps everything.
  handleVersioned(ipcMain, 'processes:clear-finished', async (_event, { threadIds, all } = {}) => {
    const ids = threadIdList(threadIds)
    clearThreadCommands({ threadIds: ids })
    if (all === true) forgetFinishedBackgroundJobs({ all: true })
    else for (const threadId of ids) forgetFinishedBackgroundJobs({ threadId })
    return { ok: true }
  })

  handleVersioned(ipcMain, 'processes:stop-background', async (_event, { id } = {}) => {
    const normalizedId = String(id || '').trim()
    if (normalizedId.startsWith('oaibg-')) {
      return stopOpenAIBackgroundJob(normalizedId, {
        reason: 'Stopped by the user from the Commands panel.',
      })
    }
    return stopBackgroundCommand(normalizedId, { reason: 'Stopped by the user from the Commands panel.' })
  })

  // Quit's "Stop all" stops exactly the agent commands it listed, together.
  handleVersioned(ipcMain, 'processes:stop-background-commands', async (_event, { ids } = {}) => (
    stopBackgroundCommands(Array.isArray(ids) ? ids.slice(0, 200) : [], { reason: 'Stopped by user before quitting ADDOM.' })
  ))

  handleVersioned(ipcMain, 'processes:stop-all-background', async (_event, { project } = {}) => {
    const commandResult = await stopAllBackgroundCommands({
      projectRoot: project || '',
      reason: 'Stopped by the user from the Commands panel.',
    })
    const openAIResult = await stopAllOpenAIBackgroundJobs({
      projectRoot: project || '',
      reason: 'Stopped by the user from the Commands panel.',
    })
    return {
      requested: Number(commandResult?.requested || 0) + Number(openAIResult?.requested || 0),
      stopped: Number(commandResult?.stopped || 0) + Number(openAIResult?.stopped || 0),
    }
  })
}
