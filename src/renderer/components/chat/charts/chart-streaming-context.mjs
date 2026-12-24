import React from 'react'

// True only around the part of an answer that is still arriving. Saved answers and Markdown previews
// have no provider, so their chart text is final.
export const ChartStreamingContext = React.createContext(false)
