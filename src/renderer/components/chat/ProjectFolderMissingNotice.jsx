import React, { useState } from 'react'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import useWorkspaceStore from '../../store/useWorkspaceStore.js'
import { requestAppAlert } from '../../store/useAppStore.js'
import { confirmAndRemoveProject } from '../workspace/workspace-remove-project.mjs'
import Icon from '../ui/Icon.jsx'

const BUTTON = 'h-7 shrink-0 rounded-md px-2.5 text-[12px] outline-none transition-colors focus-visible:ring-1 focus-visible:ring-accent disabled:opacity-50'

/** Stands in for the composer while the active project's folder is gone. The thread stays readable. */
export default function ProjectFolderMissingNotice({ projectId }) {
  const { t } = useRendererTranslation(['core'])
  const projects = useWorkspaceStore((state) => state.projects)
  const locateProjectFolder = useWorkspaceStore((state) => state.locateProjectFolder)
  const removeProjectById = useWorkspaceStore((state) => state.removeProjectById)
  const [busy, setBusy] = useState(false)
  const project = projects.find((row) => row.id === projectId)
  if (!project) return null

  const locate = async () => {
    setBusy(true)
    try {
      const result = await locateProjectFolder(project.id, {
        title: t('core:projectEntry.folderMissing.locateDialogTitle', { defaultValue: 'Locate the project folder' }),
      })
      if (result?.ok || result?.canceled) return
      const messages = {
        folder_in_use: t('core:projectEntry.folderMissing.inUse', { defaultValue: 'That folder is already a project in ADDOM. Choose another.' }),
        active_work: t('core:projectEntry.folderMissing.activeWork', { defaultValue: 'Work is still running in this project. Stop it, then try again.' }),
      }
      await requestAppAlert({
        title: t('core:projectEntry.folderMissing.locateFailed', { defaultValue: 'Could not use that folder' }),
        message: messages[result?.error] || t('core:projectEntry.folderMissing.notFolder', { defaultValue: 'Choose a folder that exists.' }),
      })
    } finally {
      setBusy(false)
    }
  }
  const remove = async () => {
    setBusy(true)
    try {
      await confirmAndRemoveProject({ projectId: project.id, projects, removeProjectById, t })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div
      role="status"
      data-ui="project-folder-missing"
      className="flex flex-wrap items-center gap-3 rounded-2xl border border-surface-border bg-surface-panel-alt px-3 py-2.5"
    >
      <Icon name="folder-dashed" size={18} className="shrink-0 text-warning-soft" aria-hidden="true" />
      <div className="min-w-48 flex-1">
        <p className="text-[13px] font-medium text-text-primary">
          {t('core:projectEntry.folderMissing.title', { defaultValue: "This project's folder is missing" })}
        </p>
        {/* Breaks only after a separator (not at a hyphen in a name); a name wider than the line still wraps. */}
        <p className="font-mono text-[11px] text-text-tertiary [overflow-wrap:anywhere]">
          {String(project.path || '').split(/(?<=[\\/])/).map((part, index) => <React.Fragment key={index}><span className="inline-block max-w-full">{part}</span><wbr /></React.Fragment>)}
        </p>
      </div>
      <button type="button" disabled={busy} onClick={remove} className={`${BUTTON} text-text-secondary hover:bg-surface-panel hover:text-text-primary`}>
        {t('core:projectEntry.folderMissing.remove', { defaultValue: 'Remove project' })}
      </button>
      <button type="button" disabled={busy} onClick={locate} className={`${BUTTON} bg-primary-fill font-medium text-on-primary hover:bg-primary-fill-hover`}>
        {t('core:projectEntry.folderMissing.locate', { defaultValue: 'Locate folder' })}
      </button>
    </div>
  )
}
