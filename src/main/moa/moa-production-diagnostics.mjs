function isPlainObject(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function hasCustomPipelinesOverlay(overlay = {}) {
  return isPlainObject(overlay) && Object.prototype.hasOwnProperty.call(overlay, 'customPipelinesEnabled')
}

export function resolveMoaAdvancedOverlayState(overlay = {}) {
  const source = isPlainObject(overlay) ? overlay : {}
  return {
    customPipelinesEnabled: hasCustomPipelinesOverlay(source) && source.customPipelinesEnabled === true,
  }
}
