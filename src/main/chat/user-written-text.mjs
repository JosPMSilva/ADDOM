import { EDITOR_CONTEXT_MARK, userWordsOf } from '../../common/chat/message-notes.mjs'

// ADDOM sends its own notices and the editor's surrounding code under the user's role too.
const isWrittenByUser = (row) => row?.role === 'user' && !row.addomContext && !row.addomHistory?.kind
  && !(typeof row.content === 'string' && row.content.startsWith(EDITOR_CONTEXT_MARK))

function messageText(content) {
  if (typeof content === 'string') return userWordsOf(content)
  return Array.isArray(content) ? content.map((part) => (part?.type === 'text' ? userWordsOf(part.text || '') : '')).join('\n') : ''
}

/** Everything the user wrote in this history, with the turn's own message; what they quoted is not theirs. */
export function userWrittenText(messages = [], userMessage = '') {
  const written = (Array.isArray(messages) ? messages : []).filter(isWrittenByUser).map((row) => messageText(row.content))
  return [...written, messageText(userMessage)].join('\n')
}
