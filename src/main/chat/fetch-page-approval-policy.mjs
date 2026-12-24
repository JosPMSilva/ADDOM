import net from 'node:net'
import { classifyIpAccess, isLocalHostname } from '../utils/ssrf-guard.mjs'

// fetch_page only reaches public sites, so a localhost or private-address literal is refused
// before the user is asked to approve a fetch that would fail anyway. Names that resolve to a
// private address are still refused by the fetch itself (no DNS lookup before approval).
export function buildFetchPagePolicy(toolInput = {}) {
  let url
  try {
    url = new URL(String(toolInput?.url || '').trim())
  } catch {
    return { type: 'fetch_page_policy_v1', policyDecision: 'deny', denyReason: 'invalid_url',
      hints: ['fetch_page requires a valid absolute http/https URL. Correct the URL before retrying.'] }
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    const hint = url.protocol === 'addom:' && url.hostname.toLowerCase() === 'capabilities'
      ? 'Use read_file with path addom://capabilities/index.md for ADDOM capability documentation.'
      : 'Use the appropriate file or application tool for this resource.'
    return { type: 'fetch_page_policy_v1', policyDecision: 'deny', denyReason: 'unsupported_url_scheme',
      hints: [`fetch_page supports only http/https URLs. ${hint}`] }
  }
  const host = url.hostname.replace(/^\[(.*)\]$/, '$1')
  const isLocal = isLocalHostname(host) || (net.isIP(host) > 0 && classifyIpAccess(host).class !== 'public')
  if (!isLocal) return null
  return {
    type: 'fetch_page_policy_v1',
    policyDecision: 'deny',
    denyReason: 'private_network_target',
    targetHost: url.host,
    hints: [
      `fetch_page only reaches public websites; ${url.host} is a local or private address. To call a local server, use run_command (for example curl.exe) or browser_action.`,
    ],
  }
}
