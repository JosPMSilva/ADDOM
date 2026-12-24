// Error copy for the document view: document read errors, and plan actions that failed in the main process.

export function documentErrorCopy(t, error = '') {
  const key = String(error || '').trim()
  if (key === 'document_not_found') {
    return t('core:companionDock.document.missing', {
      defaultValue: 'This document no longer exists.',
    })
  }
  if (key === 'document_too_large') {
    return t('core:companionDock.document.tooLarge', {
      defaultValue: 'This document is too large to preview.',
    })
  }
  return t('core:companionDock.document.unavailable', {
    defaultValue: 'This document could not be loaded.',
  })
}

// Electron wraps an error thrown by an invoke handler as "Error invoking remote method '<channel>': <Name>: <message>".
// The channel and the error class are plumbing; the view shows the handler's own message.
const IPC_WRAPPER = /^Error invoking remote method '[^']*': (?:[A-Za-z]*Error: )?/

export function planActionErrorText(error, fallback = '') {
  const message = String(error?.message || '').replace(IPC_WRAPPER, '').trim()
  return message || String(fallback || '')
}
