import { useCallback } from 'react'
import useAppStore from '../../store/useAppStore.js'
import { CHANGES_SCOPE_TURN } from './chat-companion-state.mjs'

/** Opens the thread's Changes panel on one turn. Stable per turn, so memoized rows keep their props. */
export function useShowTurnChanges(turnId = '') {
  const openChatCompanionChanges = useAppStore((s) => s.openChatCompanionChanges)
  return useCallback(
    () => openChatCompanionChanges?.({ turnId, scope: CHANGES_SCOPE_TURN }),
    [openChatCompanionChanges, turnId],
  )
}
