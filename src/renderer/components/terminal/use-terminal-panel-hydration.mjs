import React from 'react'
import { useShallow } from 'zustand/react/shallow'
import useTerminalStore from '../../store/useTerminalStore.js'

const asTrimmedString = (value) => String(value ?? '').trim()

/**
 * Loads the project's shells into the terminal store while the workspace is open, whether or
 * not the side panel shows a terminal: it is what offers the running shells again after a reload.
 * The runtime probe, which spawns a shell, runs only once a shell is running or Terminal shows.
 */
export default function useTerminalPanelHydration({ projectFolder = '', permissionMode = '', terminalShown = false } = {}) {
  const { runtimeStatus, hydratedProjectFolder, hydratedPermissionMode, primedForReconcile, hydratePanel, ensureRuntimeProbed } = useTerminalStore(useShallow((state) => ({
    runtimeStatus: asTrimmedString(state.runtimeHealth?.status).toLowerCase(),
    hydratedProjectFolder: state.hydratedProjectFolder,
    hydratedPermissionMode: state.hydratedPermissionMode,
    primedForReconcile: state.primedForReconcile === true,
    hydratePanel: state.hydratePanel,
    ensureRuntimeProbed: state.ensureRuntimeProbed,
  })))
  React.useEffect(() => {
    if (terminalShown && runtimeStatus === 'deferred') void ensureRuntimeProbed()
  }, [ensureRuntimeProbed, runtimeStatus, terminalShown])
  React.useEffect(() => {
    if (!projectFolder) return
    const needsHydration = (
      runtimeStatus === 'idle'
      || primedForReconcile
      || asTrimmedString(hydratedProjectFolder) !== asTrimmedString(projectFolder)
      || asTrimmedString(hydratedPermissionMode) !== asTrimmedString(permissionMode)
    )
    if (!needsHydration) return
    void hydratePanel({ projectFolder, permissionMode })
  }, [hydratePanel, hydratedPermissionMode, hydratedProjectFolder, permissionMode, primedForReconcile, projectFolder, runtimeStatus])
}
