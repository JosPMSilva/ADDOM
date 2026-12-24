import useChatStore from '../../store/useChatStore.js'

// The mode shown in the composer: the open thread's own, or on the home screen the one its new task will take.
export function useChatModeSelection({ disabled = false, home = false } = {}) {
  const mode = useChatStore((s) => (home ? s.homeChatMode : s.chatMode))
  const setMode = useChatStore((s) => (home ? s.setHomeChatMode : s.setChatMode))
  return { mode, changeMode: (next) => { if (!disabled) setMode(next) } }
}
