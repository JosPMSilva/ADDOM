// The first two series keep plain fills in forced colours; the others use the tiles in ChartPatterns.
export const PLAIN_FILLS = ['CanvasText', 'Canvas']

export function chartPatternStyle(patternId, index) {
  const paint = PLAIN_FILLS[index] || `url(#${patternId}-${index})`
  return { '--chart-pattern': paint }
}
