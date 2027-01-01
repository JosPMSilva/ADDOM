import React from 'react'

// The text of the part of an answer that is still arriving. Saved answers and Markdown previews
// have no provider, so their charts and mockups are final.
export const ChartStreamingContext = React.createContext('')

// A fence inside a list or a quote is indented or marked on every line, which its own text is not.
const plain = (text) => String(text || '').replace(/^[ \t>]+/gm, '').trimEnd()

/** True while this chart or mockup is the last thing written: its closing fence, or more text, ends it. */
export function useStillWritten(text) {
  const arriving = React.useContext(ChartStreamingContext)
  return React.useMemo(() => Boolean(arriving) && plain(arriving).endsWith(plain(text)), [arriving, text])
}
