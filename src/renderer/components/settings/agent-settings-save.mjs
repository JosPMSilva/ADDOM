// Agent settings saves apply at once and may overlap. Only the latest request
// reports its state or rolls back, so an older failure never undoes a newer choice.
export function createLatestAgentSettingsSave() {
  let latest = 0
  return async function save({ next, previous, apply, write, onState }) {
    latest += 1
    const request = latest
    apply(next)
    onState('saving')
    try {
      await write(next)
      if (request === latest) onState('saved')
      return true
    } catch {
      if (request === latest) {
        apply(previous)
        onState('error')
      }
      return false
    }
  }
}
