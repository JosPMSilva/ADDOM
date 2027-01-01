// The same limits the question request keeps through the turn, so nothing the
// model wrote is cut on its way to the user. The tool asks for 2000 characters;
// models cannot count exactly, so a near miss must not cost a failed call.
const MAX_QUESTION_LENGTH = 4_000
const MAX_OPTION_COUNT = 4
const MAX_OPTION_LABEL_LENGTH = 240
const MAX_OPTION_DESCRIPTION_LENGTH = 500
const MAX_HEADER_LENGTH = 40

function boundedText(value, maxLength, field) {
  const text = String(value || '').trim()
  if (text.length > maxLength) {
    throw new Error(`${field} is ${text.length} characters; the limit is ${maxLength}. Nothing was shown to the user. Shorten it, or put the detail in your message and ask one short question.`)
  }
  return text
}

function normalizeOptions(options = []) {
  const source = (Array.isArray(options) ? options : [])
    .map((option) => (option && typeof option === 'object' ? option : {}))
    .filter((option) => String(option.label || '').trim())
  if (source.length > MAX_OPTION_COUNT) {
    throw new Error(`options has ${source.length} choices; the limit is ${MAX_OPTION_COUNT}. Nothing was shown to the user. Keep the choices that matter; the user can always type another answer.`)
  }
  return source.map((option, index) => ({
    label: boundedText(option.label, MAX_OPTION_LABEL_LENGTH, `options[${index}].label`),
    description: boundedText(option.description, MAX_OPTION_DESCRIPTION_LENGTH, `options[${index}].description`),
    recommended: option.recommended === true,
  }))
}

export async function questionUser(_projectRoot, toolInput = {}) {
  const question = boundedText(toolInput?.question, MAX_QUESTION_LENGTH, 'question')
  if (!question) {
    throw new Error('question is required.')
  }

  // The header is a short label; the question carries the content.
  const header = String(toolInput?.header || '').trim().slice(0, MAX_HEADER_LENGTH)
  const options = normalizeOptions(toolInput?.options)

  return {
    status: 'awaiting_user_response',
    question,
    header,
    options,
    guidance: 'Ask the user this question and wait for their next response before continuing implementation.',
  }
}
