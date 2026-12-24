export const PERMISSION_MODE_ASK = 'ask'
export const PERMISSION_MODE_AUTONOMY = 'autonomy'
export const PERMISSION_MODE_FULL_ACCESS = 'full_access'
export const DEFAULT_PERMISSION_MODE = PERMISSION_MODE_ASK

export function normalizePermissionMode(value, fallback = DEFAULT_PERMISSION_MODE) {
  const normalizedFallbackInput = String(fallback || '').trim().toLowerCase()
  const normalizedFallback = (
    normalizedFallbackInput === PERMISSION_MODE_AUTONOMY
    || normalizedFallbackInput === PERMISSION_MODE_FULL_ACCESS
  )
    ? normalizedFallbackInput
    : PERMISSION_MODE_ASK
  const normalizedValue = String(value || '').trim().toLowerCase()
  if (normalizedValue === PERMISSION_MODE_FULL_ACCESS) return PERMISSION_MODE_FULL_ACCESS
  if (normalizedValue === PERMISSION_MODE_AUTONOMY) return PERMISSION_MODE_AUTONOMY
  if (normalizedValue === PERMISSION_MODE_ASK) return PERMISSION_MODE_ASK
  return normalizedFallback
}
