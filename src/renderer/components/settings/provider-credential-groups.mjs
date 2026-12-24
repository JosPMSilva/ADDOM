// The Providers page lists sign-in accounts, API keys and local apps as three groups.
export const PROVIDER_CREDENTIAL_GROUPS = Object.freeze(['accounts', 'keys', 'local'])

export function providerCredentialGroup(provider = {}) {
  if (provider?.noKeyRequired) return 'local'
  if (String(provider?.id || '').trim().toLowerCase() === 'openai') return 'accounts'
  return 'keys'
}

// Groups with rows, in page order. With no providers at all, the keys group stays to say so.
export function providerCredentialGroupsPresent(providers = []) {
  const rows = Array.isArray(providers) ? providers : []
  const present = new Set(rows.map((provider) => providerCredentialGroup(provider)))
  if (rows.length === 0) present.add('keys')
  return PROVIDER_CREDENTIAL_GROUPS.filter((group) => present.has(group))
}
