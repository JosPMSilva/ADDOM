import { createContext } from 'react'

// Supplies dynamic rendering options (artifacts, plan annotations, currentFilePath) to
// module-level FinalAnswer markdown components without changing component identities.
export const FinalAnswerMarkdownOptionsContext = createContext(null)
