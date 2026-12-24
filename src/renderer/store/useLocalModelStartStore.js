import { create } from 'zustand'

// What each thread's local model is doing before its first output: 'loading', 'reading' or ''.
const useLocalModelStartStore = create((set) => ({
  phases: {},
  setPhase: (threadId, phase) => set((state) => ({ phases: { ...state.phases, [threadId]: phase || '' } })),
}))

export default useLocalModelStartStore
