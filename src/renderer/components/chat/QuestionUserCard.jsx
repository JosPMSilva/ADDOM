import React from 'react'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import ActionButton from '../ui/ActionButton.jsx'
import Icon from '../ui/Icon.jsx'
import PromptSurface from '../ui/PromptSurface.jsx'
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

  const [writing, setWriting] = React.useState(false)
  const custom = !options.length || writing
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
    setWriting(false)
    setTypedAnswer('')
    setSelectedOptionId(String(recommendedOption?.id || ''))
    setIsSubmitting(false)
    // The key holds every option field, so a request rebuilt with the same content keeps what is typed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestResetKey])

  const selectedOption = options.find((option) => String(option?.id || '').trim() === selectedOptionId) || null
  const answer = custom ? typedAnswer.trim() : String(selectedOption?.label || '').trim()
  const canSubmit = !requestDisabled && answer.length > 0
  const sending = isSubmitting

  const handleOptionSelect = React.useCallback((option) => {
    setSelectedOptionId(String(option?.id || '').trim())
    setWriting(false)
  }, [])

  const handleSubmit = React.useCallback(async () => {
    if (!answer || requestDisabled || isSubmitting) return
    setIsSubmitting(true)
    try {
      await Promise.resolve(onSubmitAnswer(answer, {
        selectedOptionId: custom ? '' : selectedOptionId,
        question,
        header,
      }))
    } finally {
      setIsSubmitting(false)
    }
  }, [answer, custom, header, isSubmitting, onSubmitAnswer, question, requestDisabled, selectedOptionId])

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
    <PromptSurface tone="warning" className="mb-2 space-y-2 pb-1.5" data-ui="chat-question-user-card">
      {/* The header is a short name for the question, so it stands in only when there is none. */}
      {showQuestionBody && (
        <div
          ref={questionBodyRef}
          {...(questionScrolls ? {
            role: 'group',
            tabIndex: 0,
            'aria-label': t('core:chat.questionUser.questionBody', { defaultValue: 'Question' }),
          } : {})}
          className="max-h-36 overflow-y-auto whitespace-pre-wrap text-balance break-words rounded-sm outline-offset-2 chat-typo-exec-row-label font-medium text-text-primary"
          data-ui="chat-question-user-body"
        >
          {question}
        </div>
      )}
      {hasHeader && !showQuestionBody && <h2 className="chat-typo-exec-row-label font-medium">{header}</h2>}

      {options.length > 0 && (
        <div className="grid max-h-[40vh] min-w-0 gap-1 overflow-y-auto">
          {options.map((option, optionIndex) => {
            const optionId = String(option?.id || '').trim()
            const selected = !custom && Boolean(optionId && optionId === selectedOptionId)
            return (
              <button
                key={optionId || option.label}
                type="button"
                disabled={requestDisabled}
                onClick={() => handleOptionSelect(option)}
                aria-pressed={selected}
                className={`flex min-w-0 items-baseline gap-2.5 rounded-md border px-2.5 py-1.5 text-left text-xs transition-colors focus-visible:outline-offset-[-2px] disabled:opacity-60 ${selected
                  ? 'border-accent/55 bg-accent/8'
                  : 'border-transparent bg-text-primary/4 hover:bg-text-primary/8'}`}
                data-ui="chat-question-user-option"
              >
                <span className={`shrink-0 tabular-nums ${selected ? 'text-accent-soft' : 'text-text-secondary'}`} data-ui="chat-question-user-option-number">{optionIndex + 1}</span>
                <span className="min-w-0 flex-1 break-words">
                  <span className="font-medium text-text-primary">{option.label}</span>
                  {option.recommended && <span className="ml-2 text-[11px] text-text-tertiary">{t('core:chat.questionUser.recommended', { defaultValue: 'Recommended' })}</span>}
                  {option.description && <span className="mt-0.5 block text-text-secondary">{option.description}</span>}
                </span>
                <Icon name="check" size={14} className={`shrink-0 self-center text-accent-soft ${selected ? '' : 'invisible'}`} />
              </button>
            )
          })}
        </div>
      )}

      {custom && (
        <textarea
          autoFocus={writing}
          aria-label={t('core:chat.questionUser.yourAnswer', { defaultValue: 'Your answer' })}
          value={typedAnswer}
          onChange={(event) => setTypedAnswer(event.target.value)}
          onKeyDown={handleTextareaKeyDown}
          disabled={requestDisabled}
          rows={1}
          placeholder={t('core:chat.questionUser.answerPlaceholder', { defaultValue: 'Type your answer…' })}
          className="block max-h-32 min-h-6 w-full resize-none rounded-md bg-surface px-2 py-1 text-xs leading-5 field-sizing-content placeholder:text-text-muted disabled:opacity-60"
          data-ui="chat-question-user-answer"
        />
      )}
      <div className="flex items-center justify-end gap-2">
        {options.length > 0 && (
          <button type="button" className="mr-auto -ml-2 inline-flex h-6 items-center rounded-md px-2 text-[11px] text-text-tertiary transition-colors hover:bg-surface-panel-alt hover:text-text-secondary"
            disabled={requestDisabled} aria-expanded={custom} onClick={() => setWriting(!writing)}>
            {custom ? t('core:chat.planDirection.useListed', { defaultValue: 'Use a listed answer' })
              : t('core:chat.planDirection.writeOwn', { defaultValue: 'Write my own answer' })}
          </button>
        )}
        {sendButton}
      </div>
    </PromptSurface>
  )
}
