import { MOCKUP_SCHEME } from '../common/chat/mockup-spec.mjs'

export function registerPrivilegedSchemes({
  protocol,
  rendererAppScheme,
  attachmentPreviewScheme,
} = {}) {
  if (typeof protocol?.registerSchemesAsPrivileged !== 'function') return
  protocol.registerSchemesAsPrivileged([
    {
      scheme: rendererAppScheme,
      privileges: {
        standard: true,
        secure: true,
        supportFetchAPI: true,
        corsEnabled: true,
        stream: true,
      },
    },
    {
      scheme: attachmentPreviewScheme,
      privileges: {
        standard: true,
        secure: true,
        supportFetchAPI: true,
        corsEnabled: true,
        stream: true,
      },
    },
    // Standard, so each mockup's host is a site of its own; no fetch, no CORS.
    { scheme: MOCKUP_SCHEME, privileges: { standard: true, secure: true } },
  ])
}
