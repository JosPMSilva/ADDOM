import React from 'react'

const NONE = Object.freeze([])

/** The project's skills for the "/" menu, read again each time a message asks for them. */
export function useComposerSkills({ wanted = false, projectFolder = '' } = {}) {
  const [found, setFound] = React.useState({ projectFolder: '', skills: NONE })
  React.useEffect(() => {
    if (!wanted) return undefined
    let live = true
    Promise.resolve(window.addom?.skills?.invocable?.(projectFolder)).then((result) => {
      if (live && Array.isArray(result?.skills)) setFound({ projectFolder, skills: result.skills })
    }).catch(() => {})
    return () => { live = false }
  }, [wanted, projectFolder])
  return found.projectFolder === projectFolder ? found.skills : NONE
}
