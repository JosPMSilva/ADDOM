import { useMemo, useState } from 'react'
import rehypePlanRevisionMarks, { planRevisionPlaces } from './plan-revision-marks.mjs'

/** What the last revision changed in the plan on screen, and the Markdown plugin that marks it. */
export default function usePlanRevisionMarks({ previousContent = '', content = '', active = false } = {}) {
  const [showRemoved, setShowRemoved] = useState(true)
  const places = useMemo(() => (active ? planRevisionPlaces(previousContent, content) : []), [active, content, previousContent])
  const rehypePlugins = useMemo(
    () => (places.length > 0 ? [[rehypePlanRevisionMarks, { places, showRemoved }]] : undefined),
    [places, showRemoved],
  )
  return { places, rehypePlugins, showRemoved, setShowRemoved }
}
