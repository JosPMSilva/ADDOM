// Open or closed state of timeline disclosures for this app session. Rows
// unmount when they scroll out of the virtualized window; without this they
// come back closed and their height no longer matches the one laid out.
const DISCLOSURE_MEMORY_LIMIT = 500
const disclosureMemory = new Map()

export function rememberedDisclosure(key) {
  return key ? disclosureMemory.get(key) : undefined
}

export function rememberDisclosure(key, open) {
  if (!key) return
  disclosureMemory.delete(key)
  disclosureMemory.set(key, Boolean(open))
  if (disclosureMemory.size > DISCLOSURE_MEMORY_LIMIT) {
    disclosureMemory.delete(disclosureMemory.keys().next().value)
  }
}
