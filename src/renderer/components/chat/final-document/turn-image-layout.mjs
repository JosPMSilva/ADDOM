/** Most images side by side: two or three share one row, four make two rows of two. */
export function turnImageGridColumns(count = 0) {
  if (count === 4) return 2
  return Math.min(Math.max(count, 1), 5)
}

/**
 * The shape (width / height) a tile takes for an image: its own, between 1:2 and 3:1, so a
 * full-page capture never makes a strip and a panorama never a sliver. Square until it loads.
 */
export function turnTileAspect(aspect = 0) {
  return Number.isFinite(aspect) && aspect > 0 ? Math.min(Math.max(aspect, 0.5), 3) : 1
}

/**
 * Rows of the grid: each tile's width follows its shape, so a row shares one height. The images
 * split evenly over the fewest rows that keep every tile at least MIN_TILE_HEIGHT_REM tall in an
 * answer widthRem wide (unknown width: the count alone decides).
 */
export function turnImageRows(images = [], aspects = {}, widthRem = 0) {
  const tiles = images.map((artifact) => ({ artifact, aspect: turnTileAspect(aspects[artifact.attachmentId]) }))
  const split = (columns) => {
    const size = Math.ceil(tiles.length / Math.ceil(tiles.length / columns))
    const rows = []
    for (let start = 0; start < tiles.length; start += size) {
      const row = tiles.slice(start, start + size)
      rows.push({ tiles: row, ratio: row.reduce((sum, tile) => sum + tile.aspect, 0) })
    }
    return rows
  }
  let columns = turnImageGridColumns(tiles.length)
  let rows = split(columns)
  const fits = (row) => (widthRem - (row.tiles.length - 1) * TILE_GAP_REM) / row.ratio >= MIN_TILE_HEIGHT_REM
  while (widthRem > 0 && columns > 1 && !rows.every(fits)) rows = split(--columns)
  return rows
}

// A tile is never shorter than this on a narrow answer: a row gives up a column first.
const TILE_GAP_REM = 0.5

const MIN_TILE_HEIGHT_REM = 6
