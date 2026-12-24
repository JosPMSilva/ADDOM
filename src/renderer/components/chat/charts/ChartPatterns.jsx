import React from 'react'
import { PLAIN_FILLS, chartPatternStyle } from './chart-pattern-style.mjs'

// Forced colours leave one ink for every series, so filled marks and their legend keys share a texture
// per series there. The first two are plain fills; the rest are the tiles below. Eight covers the series cap.
const TILE_SIZE = 6
const TILE_PATHS = [
  'M0 6L6 0M-1 1L1 -1M5 7L7 5',
  'M0 0L6 6M5 -1L7 1M-1 5L1 7',
  'M0 3H6',
  'M3 0V6',
  'M0 3H6M3 0V6',
  'M3 3h0',
]

export function ChartPatternDefs({ patternId }) {
  return (
    <defs>
      {TILE_PATHS.map((d, tile) => {
        const index = tile + PLAIN_FILLS.length
        return (
          <pattern key={index} id={`${patternId}-${index}`} className="chart-pattern" width={TILE_SIZE} height={TILE_SIZE} patternUnits="userSpaceOnUse">
            <rect width={TILE_SIZE} height={TILE_SIZE} fill="Canvas" />
            <path d={d} fill="none" stroke="CanvasText" strokeWidth={d.endsWith('h0') ? 2.6 : 1.3} strokeLinecap={d.endsWith('h0') ? 'round' : 'butt'} />
          </pattern>
        )
      })}
    </defs>
  )
}

export function ChartSwatch({ color, patternId, index }) {
  return (
    <svg aria-hidden="true" className="chart-swatch">
      <rect width="100%" height="100%" fill={color} className="chart-mark" style={chartPatternStyle(patternId, index)} />
    </svg>
  )
}
