import { useEffect, useState } from 'react'

/**
 * Whether the shown file is no longer what its history last recorded: a command, another editor or
 * Git changed it. Checked when the file or its history changes, on file events and when the window
 * comes back to the front.
 */
export function useChangedOnDisk({ projectFolder, filePath, latestRevisionId }) {
  const [changed, setChanged] = useState(false)
  useEffect(() => {
    setChanged(false)
    if (!projectFolder || !filePath || !latestRevisionId) return undefined
    let current = 0
    const check = async () => {
      const request = ++current
      const value = await window.addom.artifacts.changedOnDisk(projectFolder, filePath).catch(() => false)
      if (request === current) setChanged(value === true)
    }
    void check()
    const off = window.addom.file?.onTreeChanged?.((event) => {
      const path = String(event?.filePath || '').replace(/\\/g, '/')
      if (!path || path === filePath.replace(/\\/g, '/')) void check()
    })
    window.addEventListener('focus', check)
    return () => {
      current = -1
      off?.()
      window.removeEventListener('focus', check)
    }
  }, [filePath, latestRevisionId, projectFolder])
  return changed
}
