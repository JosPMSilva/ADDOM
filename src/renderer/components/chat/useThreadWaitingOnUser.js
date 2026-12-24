import useToolStore from '../../store/useToolStore.js'
import useChatStore from '../../store/useChatStore.js'
import { threadHasFanoutDecision, threadHasPendingApproval } from './turn-waiting-on-user.mjs'

// The thread's turn is held on the user (approval or agent launch), so the
// composer must not say the turn is working.
export default function useThreadWaitingOnUser(threadId = '') {
  const tid = String(threadId || '').trim()
  const approval = useToolStore((state) => Boolean(tid) && threadHasPendingApproval(state.pendingByThreadId, tid))
  const fanout = useChatStore((state) => Boolean(tid) && threadHasFanoutDecision(state, tid))
  return approval || fanout
}
