import { create } from 'zustand'

// Which file a model is writing at this moment, by chat turn or by agent. Live only: the main process
// clears an entry when the request ends.
const scopeKey = ({ turnId = '', runId = '', nodeId = '' } = {}) => (nodeId ? `agent:${runId}:${nodeId}` : `turn:${turnId}`)

const useFileWriteStore = create((set) => ({
  byScope: {},
  setFileWrite: (payload = {}) => set((state) => {
    const key = scopeKey(payload)
    if (payload.file) return { byScope: { ...state.byScope, [key]: payload.file } }
    if (!state.byScope[key]) return state
    const byScope = { ...state.byScope }
    delete byScope[key]
    return { byScope }
  }),
}))

export const selectFileWrite = (state, scope) => state.byScope[scopeKey(scope)] || null

export default useFileWriteStore
