function normalizeForComparison(content) {
  return String(content ?? '').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n')
}

/**
 * True when the file on disk no longer matches the revision the caller expects
 * to be there, i.e. it was edited outside the revision store (another editor,
 * a terminal). A missing file is not a change worth protecting.
 */
export function hasUntrackedDiskChange({ diskContent = null, revisionContent = null } = {}) {
  if (diskContent === null || diskContent === undefined) return false
  if (revisionContent === null || revisionContent === undefined) return false
  return normalizeForComparison(diskContent) !== normalizeForComparison(revisionContent)
}
