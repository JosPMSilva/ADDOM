// One reply far taller than the viewport, close enough to the end to mount with the latest turn.
const TALL_REPLY = Array.from({ length: 160 }, (_, line) => `Section ${line + 1} of a long reply.`).join('\n\n')

export function compactedThreadEvents() {
  const events = []
  for (let index = 0; index < 41; index += 1) {
    const turnId = `compacted-turn-${index}`
    const failed = index === 38
    const user = index === 40 ? 'Vanish probe 7, say hi.' : failed ? 'say hi again' : `Scenario ${index}, say hi.`
    const rows = [
      ['turn_started', '', {}], ['user_message', user, {}],
      ['context_compacted', '', { summarizedSteps: 8, estimatedBeforeTokens: 6000, estimatedAfterTokens: 1500, status: 'applied' }],
      [failed ? 'chat_error' : 'assistant_message', failed ? 'Cannot connect to API' : index === 40 ? 'MOCKREPLY latest turn' : index === 36 ? TALL_REPLY : `Reply ${index}`, {}],
      [failed ? 'turn_failed' : 'turn_completed', '', { status: failed ? 'failed' : 'completed' }],
    ]
    for (const [kind, content, meta] of rows) {
      const eventId = events.length + 1
      events.push({ eventId, turnId, kind, content, meta: { turnId, ...meta }, createdAt: 1000 + eventId })
    }
  }
  return events
}
