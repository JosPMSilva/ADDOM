const availability = new Map()
export function recordLocalProviderAvailability(providerId, available) {
  availability.set(providerId, available === true)
}
export function getLocalProviderAvailability(providerId) {
  return availability.get(providerId)
}
