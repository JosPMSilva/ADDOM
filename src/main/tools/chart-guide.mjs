// How to write an addom-chart block. Models load it on demand, so it costs nothing on turns without a chart.
export const CHART_GUIDE = `# Charts (addom-chart)

Write a fenced block with the language addom-chart holding only JSON. ADDOM draws it in your reply.

- Do not create or edit files to show a chart unless the user asks for that.
- Never draw text bars.
- Never invent data: if the data is missing, ask for it.
- Use simulated data only when asked, and say so in the note of every chart.
- A note must not add calculations or figures that are not in the data.

## Types
- line, bar, stacked-bar: {"type","title","subtitle","x":[labels],"series":[{"name","values":[numbers]}]}. Each values list matches x; numbers stay within ±1e15. Put the unit in subtitle. line allows null gaps; stacked-bar values are not negative; bar may set "orientation":"horizontal".
- scatter: {"type","title","xLabel","yLabel","points":[{"label","x","y","size"?,"group"?}]}. Put units in xLabel and yLabel. format applies to y only; x and size show as plain numbers. Use at most 3 distinct group values, or omit group; give every point a group or none.
- segmented, for shares of one total, instead of a pie or donut: {"type","title","parts":[{"label","value"}]}, 2 to 6 parts.
- stats, for headline figures: {"type","items":[{"label","value","change"?}]}, 1 to 6 items. Write value and change as display text with their units, such as "$1.2M" and "+8%".

Optional: subtitle, note, highlight, format (number, compact, percent, currency, currency-compact). Currency formats need "currency":"USD". Percent values are written as shown: 12 means 12%.

## Example
\`\`\`addom-chart
{"type":"bar","title":"Sales by region","subtitle":"Units","x":["North","South"],"series":[{"name":"Sales","values":[12,9]}]}
\`\`\``

export function chartGuide() {
  return { guide: CHART_GUIDE }
}
