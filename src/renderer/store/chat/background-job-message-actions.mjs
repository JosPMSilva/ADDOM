import { buildBackgroundJobMessage } from '../../../common/chat/background-job-message.mjs'

export function createBackgroundJobMessageActions({ set, updateThreadSessionState, appendCappedItem }) {
  return {
    recordBackgroundJobEnd(payload = {}) {
      const message = buildBackgroundJobMessage(payload)
      if (!message || !payload.threadId) return
      // For the model's history only: the result itself is in the Commands panel.
      set(state => updateThreadSessionState(state, payload.threadId, thread => {
        if (thread.messages.some(row => row.id === message.id)) return {}
        return { messages: appendCappedItem(thread.messages, message) }
      }))
    },
  }
}
