import {
  collectExpandedDeferredPaths,
  findTreeNode,
  isDeferredTreeNode,
  patchTreeNode,
} from '../components/editor/deferred-tree-nodes.mjs'

/**
 * Expand/collapse actions for the editor file tree, including one-level loading of folders
 * the main process leaves collapsed (dependency or build output, or past the listing budget).
 */
export function createEditorDeferredTreeActions({ set, get }) {
  const currentProject = () => String(get().treeProjectFolder || '').trim()

  return {
    toggleDir: (dirPath) => {
      set((state) => {
        const next = new Set(state.expandedDirs)
        if (next.has(dirPath)) next.delete(dirPath)
        else next.add(dirPath)
        return { expandedDirs: next }
      })
      if (get().expandedDirs.has(dirPath)) void get().loadDeferredDir(dirPath)
    },

    expandDir: (dirPath) => {
      set((state) => {
        const next = new Set(state.expandedDirs)
        next.add(dirPath)
        return { expandedDirs: next }
      })
      void get().loadDeferredDir(dirPath)
    },

    loadDeferredDir: async (dirPath) => {
      const project = currentProject()
      const node = findTreeNode(get().tree, dirPath)
      if (!project || !isDeferredTreeNode(node) || node.loading) return
      const listDirectory = globalThis.window?.addom?.file?.listDirectory
      if (typeof listDirectory !== 'function') return
      set((state) => ({ tree: patchTreeNode(state.tree, dirPath, { loading: true, loadError: '' }) }))
      try {
        const children = await listDirectory(project, dirPath)
        if (currentProject() !== project) return
        set((state) => ({
          tree: patchTreeNode(state.tree, dirPath, {
            children: Array.isArray(children) ? children : [],
            deferred: false,
            loading: false,
          }),
        }))
      } catch (error) {
        if (currentProject() !== project) return
        set((state) => ({
          tree: patchTreeNode(state.tree, dirPath, {
            loading: false,
            loadError: String(error?.message || error || 'Failed to load folder.'),
          }),
        }))
      }
    },

    /**
     * Reloads expanded folders that came back collapsed after a full tree refresh. Loading a
     * parent can reveal expanded children that are themselves collapsed, so it rescans after
     * each round; each folder is attempted once so failures cannot loop.
     */
    restoreExpandedDeferredDirs: async () => {
      const project = currentProject()
      const attempted = new Set()
      while (currentProject() === project) {
        const pending = collectExpandedDeferredPaths(get().tree, get().expandedDirs)
          .filter((dirPath) => !attempted.has(dirPath))
        if (pending.length === 0) return
        for (const dirPath of pending) {
          attempted.add(dirPath)
          await get().loadDeferredDir(dirPath)
        }
      }
    },
  }
}
