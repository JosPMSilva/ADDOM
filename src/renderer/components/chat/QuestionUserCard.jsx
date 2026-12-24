import React from 'react'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import ActionButton from '../ui/ActionButton.jsx'
import PromptSurface from '../ui/PromptSurface.jsx'
import Icon from '../ui/Icon.jsx'
import { shouldSubmitQuestionAnswer } from './question-answer-keys.mjs'

function SendEnterChip() {
  return (
    <span
      data-ui="approval-shortcut-enter"
      aria-hidden="true"
      className="inline-flex h-3.5 min-w-3.5 shrink-0 items-center justify-center rounded-sm bg-surface px-0.5 text-text-tertiary"
    >
      <Icon name="lucide:corner-down-left" size={10} className="block" />
    </span>
  )
}

export default function QuestionUserCard({
  request = null,
  disabled = false,
  onSubmitAnswer = () => {},
}) {
  const { t } = useRendererTranslation(['core'])
  const options = Array.isArray(request?.options) ? request.options : []
  const recommendedOption = options.find((option) => option?.recommended) || null
  const question = String(request?.question || '').trim()
  const header = String(request?.header || '').trim()
  const hasHeader = Boolean(header)
  const showQuestionBody = Boolean(question)
  const requestResetKey = JSON.stringify({
    header,
    question,
    options: options.map((option) => ({
      id: String(option?.id || ''),
      label: String(option?.label || ''),
      description: String(option?.description || ''),
      recommended: option?.recommended === true,
    })),
  })

  const [typedAnswer, setTypedAnswer] = React.useState('')
  const [selectedOptionId, setSelectedOptionId] = React.useState(() => String(recommendedOption?.id || ''))
  const [isSubmitting, setIsSubmitting] = React.useState(false)
  const requestDisabled = disabled || isSubmitting
  const questionBodyRef = React.useRef(null)
  const [questionScrolls, setQuestionScrolls] = React.useState(false)

  // Only a body that really scrolls becomes a keyboard stop.
  React.useEffect(() => {
    const body = questionBodyRef.current
    if (!body) return undefined
    // One pixel of slack: scaled displays round heights, and a body that fits must not become a stop.
    const measure = () => setQuestionScrolls(body.scrollHeight > body.clientHeight + 1)
    measure()
    if (typeof ResizeObserver !== 'function') return undefined
    const observer = new ResizeObserver(measure)
    observer.observe(body)
    return () => observer.disconnect()
  }, [question])

  React.useEffect(() => {
    setTypedAnswer('')
    setSelectedOptionId(String(recommendedOption?.id || ''))
    setIsSubmitting(false)
    // The key holds every option field, so a request rebuilt with the same content keeps what is typed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestResetKey])

  const selectedOption = options.find((option) => String(option?.id || '').trim() === selectedOptionId) || null
  // Typed words are the answer; otherwise the chosen option is.
  const answer = typedAnswer.trim() || String(selectedOption?.label || '').trim()
  const canSubmit = !requestDisabled && answer.length > 0
  const sending = isSubmitting

  const handleOptionSelect = React.useCallback((option) => {
    setSelectedOptionId(String(option?.id || '').trim())
    setTypedAnswer('')
  }, [])

  const handleTypedAnswerChange = React.useCallback((event) => {
    const next = event.target.value
    setTypedAnswer(next)
    if (next.trim()) setSelectedOptionId('')
  }, [])

  const handleSubmit = React.useCallback(async () => {
    if (!answer || requestDisabled || isSubmitting) return
    setIsSubmitting(true)
    try {
      await Promise.resolve(onSubmitAnswer(answer, {
        selectedOptionId,
        question,
        header,
      }))
    } finally {
      setIsSubmitting(false)
    }
  }, [answer, header, isSubmitting, onSubmitAnswer, question, requestDisabled, selectedOptionId])

  const handleTextareaKeyDown = React.useCallback((event) => {
    if (!shouldSubmitQuestionAnswer(event)) return
    event.preventDefault()
    handleSubmit()
  }, [handleSubmit])

  const sendButton = (
    // The same quiet fill as an approval's Allow, so the card's one action does not shout.
    <ActionButton
      variant="quiet"
      size="xs"
      disabled={!canSubmit}
      onClick={handleSubmit}
      className="shrink-0 gap-1.5 leading-none"
      title={t('core:chat.questionUser.sendAnswerTitle', { defaultValue: 'Send answer (Enter)' })}
      data-ui="chat-question-user-submit"
    >
      <span className="leading-none">
        {sending
          ? t('core:chat.questionUser.sending', { defaultValue: 'Sending...' })
          : t('core:chat.questionUser.sendAnswer', { defaultValue: 'Send' })}
      </span>
      {sending ? null : <SendEnterChip />}
    </ActionButton>
  )

  return (
    <PromptSurface
      tone="warning"
      className="mb-2 space-y-1.5"
      data-ui="chat-question-user-card"
    >
      {hasHeader ? (
        <h2 className="text-xs font-medium leading-tight text-text-primary">
          {header}
        </h2>
      ) : null}

      {showQuestionBody ? (
        // A long question scrolls here, so the choices and Send stay in view.
        <div
          ref={questionBodyRef}
          {...(questionScrolls ? {
            role: 'group',
            tabIndex: 0,
            'aria-label': t('core:chat.questionUser.questionBody', { defaultValue: 'Question' }),
          } : {})}
          className={[
            'max-h-36 overflow-y-auto whitespace-pre-wrap break-words rounded-sm pr-4 outline-offset-4 text-xs font-normal leading-[1.125rem]',
            hasHeader ? 'text-text-secondary' : 'text-text-primary',
          ].join(' ')}
          data-ui="chat-question-user-body"
        >
          {question}
        </div>
      ) : null}

      {options.length > 0 && (
          // Pulled out by the rows' own padding, so each number lines up with the question's edge.
          <div className="-mx-2 grid min-w-0 gap-0.5 pt-2">
            {options.map((option, optionIndex) => {
              const optionId = String(option?.id || '').trim()
              const selected = Boolean(optionId && optionId === selectedOptionId)
              return (
                <button
                  key={optionId || option?.label}
                  type="button"
                  disabled={requestDisabled}
                  onClick={() => handleOptionSelect(option)}
                  aria-pressed={selected}
                  className={[
                    'group rounded-md border-0 px-2 py-1 text-left transition-colors',
                    selected
                      ? 'bg-surface-panel text-text-primary'
                      : 'bg-transparent text-text-secondary hover:bg-surface-panel hover:text-text-primary',
                    requestDisabled ? 'cursor-not-allowed opacity-60' : '',
                  ].join(' ')}
                  data-ui="chat-question-user-option"
                >
                  <div className="flex items-start gap-2">
                    {/* A number, so an option can be named when answering or talking about it. */}
                    <span
                      className={[
                        'w-2.5 shrink-0 text-xs tabular-nums transition-colors',
                        selected ? 'font-medium text-accent-soft' : 'text-text-tertiary group-hover:text-text-secondary',
                      ].join(' ')}
                      data-ui="chat-question-user-option-number"
                    >
                      {optionIndex + 1}
                    </span>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-baseline gap-2">
                        <span className="text-xs font-normal text-text-primary">{option.label}</span>
                        {option.recommended && (
                          <span className="text-[11px] text-text-tertiary">
                            {t('core:chat.questionUser.recommended', { defaultValue: 'Recommended' })}
                          </span>
                        )}
                      </div>
                      {option.description && (
                        <p className="mt-0.5 text-[11px] leading-4 text-text-secondary">{option.description}</p>
                      )}
                    </div>
                  </div>
                </button>
              )
            })}
          </div>
      )}

      {/* Any question can be answered in the user's own words. Send sits beside the box, which grows with the text. */}
      <div className="flex items-end gap-1.5">
        <label className="sr-only" htmlFor="chat-question-user-answer">
          {t('core:chat.questionUser.yourAnswer', { defaultValue: 'Your answer' })}
        </label>
        <textarea
          id="chat-question-user-answer"
          value={typedAnswer}
          onChange={handleTypedAnswerChange}
          onKeyDown={handleTextareaKeyDown}
          disabled={requestDisabled}
          rows={1}
          placeholder={t('core:chat.questionUser.answerPlaceholder', { defaultValue: 'Type your answer…' })}
          className="max-h-32 min-h-6 min-w-0 flex-1 resize-none rounded border-0 bg-surface px-2 py-0.5 text-[11px] leading-5 field-sizing-content text-text-primary outline-none transition-colors placeholder:text-text-muted disabled:cursor-not-allowed disabled:opacity-60"
          data-ui="chat-question-user-answer"
        />
        {sendButton}
      </div>
    </PromptSurface>
  )
}
