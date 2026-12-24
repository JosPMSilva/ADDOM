import React from 'react'
import { fileTypeIconBody } from './file-type-icons.mjs'
import { folderIconBody } from './folder-icons.mjs'
import '../../styles/file-type-icons.css'

const ICON_STYLE = Object.freeze({ display: 'inline-block', flexShrink: 0, verticalAlign: '-0.125em' })

export default function FileTypeIcon({ fileName, size = 14 }) {
  return (
    <svg
      viewBox="0 0 16 16"
      width={size}
      height={size}
      style={ICON_STYLE}
      aria-hidden="true"
      data-testid="file-type-icon"
      dangerouslySetInnerHTML={{ __html: fileTypeIconBody(fileName) }}
    />
  )
}

// Dependency and build folders dim with their row.
const DIMMED_ICON_STYLE = Object.freeze({ ...ICON_STYLE, opacity: 0.6 })

export function FolderTypeIcon({ folderName, open = false, dimmed = false, size = 14 }) {
  return (
    <svg
      viewBox="0 0 16 16"
      width={size}
      height={size}
      style={dimmed ? DIMMED_ICON_STYLE : ICON_STYLE}
      aria-hidden="true"
      data-testid="folder-type-icon"
      dangerouslySetInnerHTML={{ __html: folderIconBody(folderName, open) }}
    />
  )
}
