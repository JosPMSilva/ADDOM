export function isOpenAIPlanLoginPending(login = null) {
  return String(login?.phase || '') === 'waiting_for_callback'
}
