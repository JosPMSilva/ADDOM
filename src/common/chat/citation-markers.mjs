// A model that searched the web can leave its own source references in the text: "cite" and result ids
// between private-use characters. They name nothing the reader can open, so only the display drops them;
// the stored text stays as the model wrote it.
const MARKER_RE = /[ \t]*\uE200[^\uE200\uE201\n]*(?:\uE201|$)/g

export function stripCitationMarkers(text = '') {
  const value = String(text ?? '')
  return value.includes('\uE200') ? value.replace(MARKER_RE, '') : value
}
