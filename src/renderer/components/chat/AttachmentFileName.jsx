import React from 'react'
import { splitFileNameForTruncation } from './message-bubble-render-utils.mjs'

// A long name loses its middle, so the end that tells versions and file types apart stays readable.
export default function AttachmentFileName({ name = '', className = '' }) {
  const { head, tail } = splitFileNameForTruncation(name)
  return (
    <span className={`flex min-w-0 ${className}`} data-ui="attachment-file-name">
      {head ? <span className="min-w-0 overflow-hidden text-ellipsis whitespace-pre">{head}</span> : null}
      <span className={head ? 'shrink-0 whitespace-pre' : 'min-w-0 overflow-hidden text-ellipsis whitespace-pre'}>{tail}</span>
    </span>
  )
}
