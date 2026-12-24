import useAppStore from '../store/useAppStore.js'
import useWorkspaceStore from '../store/useWorkspaceStore.js'
import { resolveApprovalThreadTarget } from './approval-attention-model.mjs'

/** Opens an approval's thread, switching to its project first when that project is not open. */
export function openApprovalThread(approval) {
  const target = resolveApprovalThreadTarget(approval)
  if (!target) return
  if (target.projectId) {
    useAppStore.getState().requestOpenThread(target)
    return
  }
  void Promise.resolve(useWorkspaceStore.getState().openThreadInChat(target.threadId)).catch(() => {})
}
