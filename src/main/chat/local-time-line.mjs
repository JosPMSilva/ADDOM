// The user's local date and time, for the model. It is never part of the system prompt: a request
// is read from the prompt cache only up to its first changed token, so the time goes in text that
// is written once, after everything already sent, and is sent again unchanged from then on.

const RESTATE_AFTER_MS = 60 * 60_000

function localParts(at, timeZone) {
  const format = new Intl.DateTimeFormat('en-GB', {
    ...(timeZone ? { timeZone } : {}),
    weekday: 'long', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZoneName: 'longOffset',
  })
  const parts = Object.fromEntries(format.formatToParts(at).map(part => [part.type, part.value]))
  const offset = parts.timeZoneName.replace('GMT', 'UTC')
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    weekday: parts.weekday,
    time: `${parts.hour}:${parts.minute}`,
    zone: `${format.resolvedOptions().timeZone}, ${offset === 'UTC' ? 'UTC+00:00' : offset}`,
  }
}

export function renderLocalTimeLine(at = Date.now(), { timeZone = '' } = {}) {
  const { date, weekday, time, zone } = localParts(at, timeZone)
  return `Local date and time when this was written: ${weekday} ${date} ${time} (${zone}).`
}

// One clock serves one turn. The line stays the same between requests, so it adds no text of its
// own to most of them. It is written again after an hour, on a new local date, and with a new
// checkpoint, whose compaction dropped the earlier line.
export function createTurnClock({ now = Date.now, timeZone = '' } = {}) {
  let writtenAt = null
  let date = ''
  let epoch = ''
  let line = ''
  return (currentEpoch = '') => {
    const at = now()
    const today = localParts(at, timeZone).date
    if (writtenAt === null || at - writtenAt >= RESTATE_AFTER_MS || today !== date || currentEpoch !== epoch) {
      writtenAt = at
      date = today
      epoch = currentEpoch
      line = renderLocalTimeLine(at, { timeZone })
    }
    return line
  }
}
