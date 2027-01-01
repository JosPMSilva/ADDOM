import { useContext } from 'react'
import { LiveTailContext } from './live-tail-context.mjs'

// Stands in for a chart or mockup until the model has written all of it: one live line like the steps
// above, instead of an empty frame.
export default function DrawingLine({ label }) {
  const tail = useContext(LiveTailContext)
  return (
    <div className="flex min-h-7 items-center" data-ui="answer-drawing">
      <span role="status" className="chat-typo-exec-row-label addom-shimmer-text min-w-0 truncate">{label}</span>
      {tail}
    </div>
  )
}
