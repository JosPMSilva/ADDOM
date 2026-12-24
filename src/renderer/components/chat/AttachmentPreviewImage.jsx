import React, { useState } from 'react'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import Icon from '../ui/Icon.jsx'

export default function AttachmentPreviewImage({ src, alt, className, compact = false, ...props }) {
  const { t } = useRendererTranslation(['core'])
  const [failedSource, setFailedSource] = useState(null)
  if (src && failedSource === src) {
    const message = t('core:attachmentPreviewUnavailable', { defaultValue: 'Preview unavailable.' })
    // A chip's thumbnail has no room for the sentence, so the label carries it.
    if (compact) {
      return (
        <span role="img" aria-label={`${alt || ''}: ${message}`} title={message} data-ui="attachment-preview-unavailable"
          className={`inline-flex items-center justify-center text-text-tertiary ${className || ''}`}>
          <Icon name="file-text" size={13} aria-hidden="true" />
        </span>
      )
    }
    return (
      <span role="img" aria-label={`${alt || ''}: ${message}`} data-ui="attachment-preview-unavailable"
        className={`inline-flex items-center justify-center gap-1 p-2 text-xs text-text-secondary ${className || ''}`}>
        {message}
      </span>
    )
  }
  return <img {...props} src={src} alt={alt} className={className} onError={() => setFailedSource(src)} />
}
