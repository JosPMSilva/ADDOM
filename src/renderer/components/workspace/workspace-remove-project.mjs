import { requestAppAlert, requestAppConfirm } from '../../store/useAppStore.js'
import useAutomationsStore from '../../store/useAutomationsStore.js'
import { prepareWorkspaceDisposalIntent } from './workspace-disposal-intent.mjs'
import { backgroundJobsDialogDetails } from './background-job-lines.mjs'

/** Asks before removing a project from ADDOM, stopping its active work if the user agrees. */
export async function confirmAndRemoveProject({ projectId, projects, removeProjectById, t }) {
  const project = projects.find((row) => row.id === projectId)
  if (!project) return false
  const intent = await prepareWorkspaceDisposalIntent({
    workspaceApi: window.addom.workspace,
    action: 'remove-project',
    scope: 'project',
    projectId,
  })
  const activeMessage = intent.requiresStop
    ? `\n\n${t('core:workspaceDisposal.activeMessage', { defaultValue: intent.message })}`
    : ''
  const duplicateName = projects.some((row) => row.id !== project.id && row.name === project.name)
  const pathMessage = duplicateName
    ? `\n\n${t('core:projectEntry.removeProjectDialog.path', {
      defaultValue: 'Folder: {{path}}',
      path: project.path,
    })}`
    : ''
  const automationsMessage = useAutomationsStore.getState().automations?.some((automation) => automation.projectId === projectId)
    ? `\n\n${t('core:automations.projectRemoval')}` : ''
  const confirmed = await requestAppConfirm({
    title: t('core:projectEntry.removeProjectDialog.title', { defaultValue: 'Remove from ADDOM?' }),
    message: t('core:projectEntry.removeProjectDialog.message', {
      defaultValue: '"{{name}}" and all of its ADDOM history, Memory, Artifacts, and recovery data will be removed. Project files are unchanged.',
      name: project.name,
    }) + automationsMessage + pathMessage + activeMessage,
    ...backgroundJobsDialogDetails(intent.backgroundJobs, t),
    confirmLabel: intent.requiresStop
      ? t('core:workspaceDisposal.stopAndRemove', { defaultValue: intent.confirmLabel })
      : t('core:projectEntry.removeProjectDialog.confirm', { defaultValue: 'Remove from ADDOM' }),
    cancelLabel: t('core:projectEntry.removeProjectDialog.cancel', { defaultValue: 'Cancel' }),
    tone: 'danger',
  })
  if (!confirmed) return false
  const result = await removeProjectById(projectId, { stopActive: intent.stopActive })
  if (!result?.ok) {
    await requestAppAlert({
      title: t('core:projectEntry.removeProjectDialog.failureTitle', {
        defaultValue: 'Could not remove from ADDOM',
      }),
      message: result?.retryable
        ? t('core:projectEntry.removeProjectDialog.failureMessage', {
          defaultValue: 'Nothing was removed from ADDOM. Try again.',
        })
        : String(result?.error || 'The project could not be removed.'),
      ...backgroundJobsDialogDetails(result.backgroundJobs, t, false),
    })
    return false
  }
  return true
}
