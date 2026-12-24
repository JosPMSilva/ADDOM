// ADDOM does not ship the ELK layout engine (about 1.6 MB). Diagrams use Mermaid's built-in
// layouts; one that asks for ELK fails to draw and shows its source instead.
export default class ElkUnavailable {
  layout() {
    return Promise.reject(new Error('The ELK layout is not available.'))
  }
}
