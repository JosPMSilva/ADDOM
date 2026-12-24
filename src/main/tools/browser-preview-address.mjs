import { isIP } from 'node:net'

/** "localhost:5173" and LAN addresses get http, other bare hosts get https. */
export function normalizeBrowserPreviewAddress(value = '') {
  const raw = String(value || '').trim()
  if (!raw || raw.includes('://')) return raw
  const host = raw.split('/')[0].split('?')[0].split('#')[0]
  const hostname = host.startsWith('[') ? host.slice(1, host.indexOf(']')) : host.split(':')[0]
  const local = hostname === 'localhost' || hostname.endsWith('.localhost') || isIP(hostname) !== 0
  return `${local ? 'http' : 'https'}://${raw}`
}
