import { useCallback, useEffect, useRef, useState } from 'react'

export function useEditorUnsavedDecision(projectFolder) {
  const [fileLabel, setFileLabel] = useState(null)
  const resolver = useRef(null)
  const settle = useCallback((choice) => {
    const resolve = resolver.current
    resolver.current = null
    setFileLabel(null)
    resolve?.(choice)
  }, [])
  useEffect(() => {
    settle('cancel')
  }, [projectFolder, settle])
  useEffect(
    () => () => {
      resolver.current?.('cancel')
    },
    [],
  )
  const choose = useCallback((label) => {
    // Keep one decision visible; rapid repeated close actions must not replace its resolver.
    if (resolver.current) return Promise.resolve('cancel')
    setFileLabel(label)
    return new Promise((resolve) => {
      resolver.current = resolve
    })
  }, [])
  return { fileLabel, choose, settle }
}
