import { ASSISTANT_PHASE_FINAL_ANSWER, normalizeAssistantPhase } from '../../common/chat/assistant-phase.mjs'

/**
 * The answer text of one OpenAI response. A hosted tool such as web search runs inside the
 * response, so its progress messages and its answer can arrive together, each marked with a
 * phase. The answer is the final_answer messages alone; without one, the text stays as it is.
 */
export function createOpenAIFinalAnswerText() {
  const answers = []
  return {
    noteItem(item = null) {
      if (item?.type !== 'message' || normalizeAssistantPhase(item.phase) !== ASSISTANT_PHASE_FINAL_ANSWER) return
      const parts = Array.isArray(item.content) ? item.content : []
      answers.push(parts.filter(part => part?.type === 'output_text').map(part => String(part.text ?? '')).join(''))
    },
    resolve(text = '') {
      return answers.filter(Boolean).join('\n\n') || text
    },
  }
}

export function resolveOpenAIFinalAnswerText(output = [], text = '') {
  const answer = createOpenAIFinalAnswerText()
  for (const item of Array.isArray(output) ? output : []) answer.noteItem(item)
  return answer.resolve(text)
}
