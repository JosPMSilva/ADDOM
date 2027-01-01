import React from 'react'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import { MemoProseMarkdown } from '../markdown/LazyMarkdownRenderer.jsx'
import BaseActionButton from '../ui/ActionButton.jsx'
import Icon from '../ui/Icon.jsx'
import PromptSurface from '../ui/PromptSurface.jsx'
import { useChatMarkdownComponents } from './chat-rich-content-renderer.jsx'
import {
  createPlanDirectionAnswer,
  createPlanDirectionDrafts,
  isPlanDirectionDraftComplete,
  resolvePlanDirectionIndex,
} from './plan-direction-card-state.mjs'

const PROFILE_LABEL_KEYS = Object.freeze({
  implementation: 'implementation',
  technical_design: 'technicalDesign',
  investigation: 'investigation',
  deep_implementation: 'deepImplementation',
})

const PLAN_DIRECTION_MARKDOWN_CONFIG = Object.freeze({
  paragraphClassName: 'mb-2 text-text-secondary last:mb-0',
  unorderedListClassName: 'chat-list chat-list-ul mb-2',
  orderedListClassName: 'chat-list chat-list-ol mb-2',
  listItemClassName: 'text-text-secondary',
})

// The card has the fill a standard button has, so its buttons take the tint that shows on any surface.
function ActionButton(props) {
  return <BaseActionButton variant="quiet" {...props} />
}

function answerText(answer = null) {
  return String(answer?.text || '').trim()
}

function isInteractiveTarget(target = null) {
  return Boolean(target?.closest?.('textarea, button, details, [role="menu"]'))
}

function QuestionNavigation({ index, total, onMove, t }) {
  if (total < 2) return null
  const arrow = (offset, icon) => {
    const target = resolvePlanDirectionIndex(index, index + offset, total)
    return <button
      type="button"
      disabled={target === index}
      aria-label={t('core:chat.planDirection.goToQuestion', { count: target + 1 })}
      onClick={() => onMove(offset)}
      className="grid size-7 place-items-center rounded-md bg-text-primary/4 text-text-primary enabled:hover:bg-text-primary/10 disabled:opacity-40"
    >
      <Icon name={icon} size={14} />
    </button>
  }
  return <div className="ml-auto flex shrink-0 items-center gap-1.5" role="group" aria-label={t('core:chat.planDirection.questionNavigation')}>
    {arrow(-1, 'caret-left')}
    <span aria-live="polite" className="tabular-nums">{t('core:chat.planDirection.position', { current: index + 1, total })}</span>
    {arrow(1, 'caret-right')}
  </div>
}

function ProfileMenu({ disabled = false, recommendation = null, onCreatePlan = () => {}, label = '', t }) {
  const [open, setOpen] = React.useState(false)
  const containerRef = React.useRef(null)
  const menuRef = React.useRef(null)
  const triggerRef = React.useRef(null)
  const menuId = React.useId()

  React.useEffect(() => {
    if (!open) return undefined
    const close = (event) => {
      if (!containerRef.current?.contains(event.target)) setOpen(false)
    }
    document.addEventListener('pointerdown', close)
    queueMicrotask(() => menuRef.current?.querySelector('[role="menuitem"]')?.focus())
    return () => document.removeEventListener('pointerdown', close)
  }, [open])

  const recommendedProfile = String(recommendation?.profile || '').trim()
  const closeMenu = () => { setOpen(false); triggerRef.current?.focus() }
  const onMenuKeyDown = (event) => {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closeMenu(); return }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
    event.preventDefault()
    const items = [...(menuRef.current?.querySelectorAll('[role="menuitem"]') || [])]
    if (!items.length) return
    const current = items.indexOf(document.activeElement)
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1
      : (current + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length
    items[next]?.focus()
  }
  // The wrapper adds no box, so the open list takes its own line under the action buttons.
  return <div ref={containerRef} className="contents" onBlur={(event) => {
    if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false)
  }}>
    <ActionButton
      ref={triggerRef}
      size="sm"
      disabled={disabled}
      onClick={() => setOpen((value) => !value)}
      aria-haspopup="menu"
      aria-expanded={open}
      aria-controls={open ? menuId : undefined}
    >{label || t('core:chat.planDirection.create')}<Icon name="caret-down" size={11} className={`ml-1 transition-transform ${open ? 'rotate-180' : ''}`} /></ActionButton>
    {open ? <div
      ref={menuRef}
      id={menuId}
      role="menu"
      aria-label={t('core:chat.planDirection.profileMenu')}
      onKeyDown={onMenuKeyDown}
      data-ui="plan-direction-profile-menu"
      className="order-last grid basis-full gap-0.5 rounded-md border border-divider bg-surface p-1 sm:grid-cols-2"
    >{Object.entries(PROFILE_LABEL_KEYS).map(([id, labelKey]) => <button
      key={id}
      role="menuitem"
      type="button"
      onClick={() => { closeMenu(); onCreatePlan(id) }}
      className="block w-full rounded px-2 py-1.5 text-left text-xs text-text-secondary hover:bg-surface-panel hover:text-text-primary focus:bg-surface-panel focus:text-text-primary focus:outline-none"
    >
      {t(`core:chat.planDirection.profiles.${labelKey}`)}
      {id === recommendedProfile
        ? <span className="ml-1 text-text-tertiary">· {t('core:chat.planDirection.recommendedShort')}</span>
        : null}
      <span className="mt-0.5 block text-[11px] leading-4 text-text-tertiary">
        {t(`core:planProfileDescriptions.${labelKey}`)}
      </span>
    </button>)}</div> : null}
  </div>
}

function PlanDirectionScrollRegion({ summary = '', markdownComponents = {}, children = null }) {
  return <div
    data-ui="plan-direction-scroll-region"
    tabIndex={0}
    className="min-h-0 max-h-[min(42vh,420px)] overflow-y-auto overscroll-contain rounded-sm pr-1 outline-none"
  >
    <div data-text-selection-surface="plan" className="prose-chat chat-typo-agent-task min-w-0 break-words select-text text-text-secondary">
      <MemoProseMarkdown text={String(summary || '')} components={markdownComponents} />
    </div>
    {children}
  </div>
}

export default function PlanDirectionCard({
  plan = null,
  disabled = false,
  error = '',
  draftStopReason = '',
  onAnswer = () => {},
  onCreatePlan = () => {},
  onChangeDirection = () => {},
  onRetry = () => {},
  onKeepPlan = () => {},
  onRetryDraft = () => {},
  onOpenPlan = () => {},
  onFeedbackOpenChange = () => {},
}) {
  const { t } = useRendererTranslation(['core'])
  const direction = plan?.direction && typeof plan.direction === 'object' ? plan.direction : null
  // A plan type is chosen for one direction revision. After Change direction the old choice no longer
  // applies (the plan can't be written from it), so the card offers the type menu again.
  const profileForDirection = Boolean(plan?.profile) && Number(plan.profile.directionRevision) === Number(direction?.revision)
  const questions = React.useMemo(
    () => (Array.isArray(direction?.questions) ? direction.questions : []),
    [direction?.questions],
  )
  const stage = String(direction?.stage || '').trim() || (questions.length > 0 ? 'collecting_answers' : 'review')
  const [index, setIndex] = React.useState(0)
  const [drafts, setDrafts] = React.useState(() => createPlanDirectionDrafts(questions))
  const [feedbackOpen, setFeedbackOpen] = React.useState(false)
  const [feedback, setFeedback] = React.useState('')
  const [feedbackBusy, setFeedbackBusy] = React.useState(false)
  const feedbackPendingRef = React.useRef(false)
  React.useEffect(() => {
    onFeedbackOpenChange(feedbackOpen)
    return () => onFeedbackOpenChange(false)
  }, [feedbackOpen, onFeedbackOpenChange])
  const pointerStart = React.useRef(null)
  const markdownComponents = useChatMarkdownComponents({
    mode: 'execution-stream',
    config: PLAN_DIRECTION_MARKDOWN_CONFIG,
  })
  const question = questions[index] || null
  const draft = question ? drafts[question.id] : null
  const hasOptions = Boolean(question?.options?.length)
  const custom = !hasOptions || draft?.kind === 'custom'

  React.useEffect(() => {
    const next = questions.findIndex((item) => !item?.answer)
    setIndex(next >= 0 ? next : Math.max(0, questions.length - 1))
    setDrafts((current) => createPlanDirectionDrafts(questions, current))
  }, [plan?.revision, questions])

  if (!direction) return null

  const selectedProfileKey = PROFILE_LABEL_KEYS[String(plan?.profile?.selectedProfile || '').trim()]
  const selectedProfileLabel = selectedProfileKey ? t(`core:chat.planDirection.profiles.${selectedProfileKey}`) : ''

  const moveQuestion = (offset) => {
    setIndex((current) => resolvePlanDirectionIndex(current, current + offset, questions.length))
  }
  const onKeyDown = (event) => {
    if (stage !== 'collecting_answers' || !question || isInteractiveTarget(event.target)) return
    if (event.key === 'ArrowLeft') {
      event.preventDefault()
      moveQuestion(-1)
    } else if (event.key === 'ArrowRight') {
      event.preventDefault()
      moveQuestion(1)
    }
  }
  const onPointerUp = (event) => {
    const start = pointerStart.current
    pointerStart.current = null
    if (!start || isInteractiveTarget(event.target)) return
    const deltaX = Number(event.clientX) - start.x
    const deltaY = Number(event.clientY) - start.y
    if (Math.abs(deltaX) < 40 || Math.abs(deltaX) <= Math.abs(deltaY)) return
    moveQuestion(deltaX < 0 ? 1 : -1)
  }
  const setDraft = (next) => {
    if (!question) return
    setDrafts((current) => ({ ...current, [question.id]: next }))
  }
  const submitDirection = async () => {
    if (disabled || feedbackPendingRef.current || !feedback.trim()) return
    feedbackPendingRef.current = true
    setFeedbackBusy(true)
    try {
      if (await onChangeDirection(feedback.trim()) === true) {
        setFeedback('')
        setFeedbackOpen(false)
      }
    } finally {
      feedbackPendingRef.current = false
      setFeedbackBusy(false)
    }
  }

  // A change to a written plan can be given up at any point until the new plan replaces it.
  const keepPlanAction = plan.document && plan.lifecycle !== 'ready_for_review'
    ? <ActionButton size="sm" disabled={disabled} onClick={onKeepPlan}>{t('core:chat.planDirection.keepPlan')}</ActionButton>
    : null

  // Until Plan.md exists, a stopped draft keeps every choice open: retry it, pick another type or change the direction.
  const renderDirectionActions = ({ leadingAction = null, profileMenuLabel = '' } = {}) => (
    feedbackOpen ? <div className="space-y-2">
      <textarea
        value={feedback}
        onChange={(event) => setFeedback(event.target.value)}
        disabled={disabled || feedbackBusy}
        rows={3}
        autoFocus
        aria-label={t('core:chat.planDirection.changeFeedback')}
        placeholder={t('core:chat.planDirection.changePlaceholder')}
        data-ui="plan-direction-feedback"
        className="w-full resize-y rounded-lg border border-surface-border bg-surface px-3 py-2 text-[13px] leading-5 text-text-primary outline-none focus-visible:border-border-strong"
      />
      <div className="flex gap-2">
        <ActionButton size="sm" disabled={disabled || feedbackBusy || !feedback.trim()} onClick={submitDirection}>
          {t('core:chat.planDirection.updateDirection')}
        </ActionButton>
        <ActionButton size="sm" disabled={disabled || feedbackBusy} onClick={() => { setFeedbackOpen(false); setFeedback('') }}>
          {t('core:common.cancel')}
        </ActionButton>
        <ProfileMenu disabled={disabled || feedbackBusy} recommendation={direction.recommendation} onCreatePlan={profile => { setFeedbackOpen(false); setFeedback(''); onCreatePlan(profile) }} label={t('core:chat.planDirection.chooseAnotherProfile')} t={t} />
      </div>
    </div> : <div data-ui="plan-direction-actions" className="flex flex-wrap items-start gap-2">
      {leadingAction}
      <ActionButton size="sm" disabled={disabled} onClick={() => setFeedbackOpen(true)}>
        {t('core:chat.planDirection.change')}
      </ActionButton>
      {!profileForDirection && <ProfileMenu disabled={disabled} recommendation={direction.recommendation} onCreatePlan={onCreatePlan} label={profileMenuLabel} t={t} />}
      {keepPlanAction}
    </div>
  )

  if (plan.document && plan.lifecycle === 'ready_for_review') {
    return <div data-ui="plan-direction-modifications" className="mb-2 space-y-2">
      {renderDirectionActions({
        leadingAction: <ActionButton size="sm" onClick={onOpenPlan}>{t('core:chat.planDirection.open', { defaultValue: 'Open plan' })}</ActionButton>,
      })}
      {error && <p className="text-xs text-danger-soft" role="status">{error}</p>}
    </div>
  }

  return <PromptSurface
    tone="decision"
    className="mb-2 space-y-2.5"
    data-ui="chat-plan-direction-card"
    tabIndex={stage === 'collecting_answers' && question ? 0 : undefined}
    onKeyDown={onKeyDown}
    onPointerDown={(event) => { pointerStart.current = { x: Number(event.clientX), y: Number(event.clientY) } }}
    onPointerUp={onPointerUp}
  >
    {stage === 'collecting_answers' && question ? <>
      {(question.header || questions.length > 1) && <div className="flex items-center justify-between gap-2 px-1 pt-1 text-xs text-text-secondary">
        {question.header && <span className="min-w-0 break-words font-medium">{question.header}</span>}
        <QuestionNavigation index={index} total={questions.length} onMove={moveQuestion} t={t} />
      </div>}
      <div key={question.id} className="max-h-[46vh] space-y-2.5 overflow-y-auto overscroll-contain px-1">
        <h2 className="break-words text-base font-semibold leading-[1.375]">{question.question}</h2>
        {hasOptions && <div className="grid gap-1.5">
          {question.options.map((option, optionIndex) => {
            const selected = !custom && draft?.optionId === option.id
            return <button
              key={option.id}
              type="button"
              disabled={disabled}
              aria-pressed={selected}
              onClick={() => setDraft({ ...draft, kind: 'option', optionId: option.id })}
              className={`flex min-w-0 items-baseline gap-2.5 rounded-lg border px-3 py-2 text-left text-sm text-text-primary ${selected
                ? 'border-accent/55 bg-accent/8'
                : 'border-transparent bg-text-primary/4 transition-colors hover:bg-text-primary/8'}`}
            >
              <span className={`shrink-0 text-xs tabular-nums ${selected ? 'text-accent-soft' : 'text-text-secondary'}`}>{optionIndex + 1}</span>
              <span className="min-w-0 flex-1 break-words">
                <span className="font-medium">{option.label}</span>
                {option.recommended && <span className="ml-2 text-xs text-text-secondary">{t('core:chat.planDirection.recommendedShort')}</span>}
                {option.description && <span className="mt-0.5 block text-[13px] leading-[1.45] text-text-secondary">{option.description}</span>}
              </span>
              <Icon name="check" size={18} aria-hidden="true" className={`shrink-0 self-center text-accent-soft ${selected ? '' : 'invisible'}`} />
            </button>
          })}
        </div>}
        {custom && <textarea
          value={draft?.text || ''}
          onChange={(event) => setDraft({ ...draft, kind: 'custom', text: event.target.value })}
          disabled={disabled}
          rows={2}
          autoFocus={hasOptions}
          placeholder={t('core:chat.planDirection.customPlaceholder')}
          aria-label={t('core:chat.planDirection.customAnswer')}
          className="block w-full resize-y rounded-lg border border-accent/55 bg-surface px-3 py-2 text-sm text-text-primary outline-none placeholder:text-text-tertiary focus-visible:border-accent"
        />}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 px-1 pb-1">
        {/* https://www.w3.org/WAI/ARIA/apg/patterns/disclosure/ (read 2026-12-30) */}
        {hasOptions && <button
          type="button"
          disabled={disabled}
          aria-expanded={custom}
          onClick={() => setDraft({ ...draft, kind: custom ? 'option' : 'custom' })}
          className="inline-flex min-h-8 items-center gap-2 rounded-md px-1 text-[13px] text-text-secondary hover:text-text-primary disabled:opacity-45"
        >
          <Icon name="pencil-simple" size={14} />
          {custom ? t('core:chat.planDirection.useListed') : t('core:chat.planDirection.writeOwn')}
        </button>}
        <div className="ml-auto flex flex-wrap justify-end gap-2">
          {keepPlanAction}
          <button
            type="button"
            className="inline-flex min-h-8 items-center gap-1.5 rounded-lg bg-accent-key px-3 py-1.5 text-[13px] font-semibold text-on-accent enabled:hover:bg-accent-key-hover disabled:cursor-not-allowed disabled:opacity-45"
            disabled={disabled || !isPlanDirectionDraftComplete(draft, question)}
            onClick={() => onAnswer(question.id, createPlanDirectionAnswer(draft, question))}
          >
            {question.answer ? t('core:chat.planDirection.changeAnswer') : t('core:chat.planDirection.continue')}
            <Icon name="caret-right" size={14} />
          </button>
        </div>
      </div>
    </> : stage === 'synthesizing' ? <>
      <p className="text-xs leading-5 text-text-secondary">
        {/* An update no turn is running, failed or stopped, says so. The turn above holds the reason. */}
        {disabled && direction.synthesis?.status !== 'failed'
          ? t('core:chat.planDirection.synthesizing')
          : t(`core:chat.planDirection.${plan.document ? 'planUpdateFailed' : 'synthesisFailed'}`)}
      </p>
      {/* While the turn runs there is nothing to retry. */}
      {disabled ? null : <div className="flex flex-wrap gap-2">
        <ActionButton size="sm" onClick={onRetry}>{t('core:chat.planDirection.retry')}</ActionButton>
        {keepPlanAction}
      </div>}
    </> : plan?.lifecycle === 'drafting' ? <>
      <PlanDirectionScrollRegion summary={direction.summary} markdownComponents={markdownComponents} />
      {/* Status and its actions share a row; a narrow card wraps them. */}
      <div className="flex flex-wrap items-end gap-x-3 gap-y-2">
        <p data-ui="plan-direction-draft-status" className="mr-auto min-w-0 text-[11px] leading-4 text-text-tertiary">
          {selectedProfileLabel ? <span className="block font-medium text-text-secondary">
            {t('core:chat.planDirection.chosenProfile', { profile: selectedProfileLabel })}
          </span> : null}
          {disabled ? t('core:chat.planDirection.creating') : draftStopReason === 'output_limit'
            ? t('core:chat.planDirection.draftOutputLimit') : t('core:chat.planDirection.draftStopped')}
        </p>
        {renderDirectionActions({
          leadingAction: disabled ? null : <ActionButton size="sm" onClick={onRetryDraft}>
            {t('core:chat.planDirection.retryDraft')}
          </ActionButton>,
          profileMenuLabel: t('core:chat.planDirection.chooseAnotherProfile'),
        })}
      </div>
    </> : <>
      <PlanDirectionScrollRegion summary={direction.summary} markdownComponents={markdownComponents}>
        {questions.some((item) => item.answer) ? <details className="group mt-2.5 text-[11px] text-text-tertiary">
          <summary className="flex w-fit cursor-pointer select-none list-none items-center gap-1 hover:text-text-secondary">
            {t('core:chat.planDirection.reviewChoices')}
            <Icon name="caret-right" size={11} className="shrink-0 transition-transform group-open:rotate-90" />
          </summary>
          <div className="mt-1.5 space-y-1.5">
            {questions.filter((item) => item.answer).map((item) => <p key={item.id}>
              <span className="font-medium text-text-secondary">{item.header || item.question}</span>
              <span className="block">{answerText(item.answer)}</span>
            </p>)}
          </div>
        </details> : null}
        {direction.recommendation ? <p data-ui="plan-direction-recommendation" className="mt-2.5 text-[11px] leading-4 text-text-tertiary">
          <span data-ui="plan-direction-recommendation-label" className="block font-medium text-text-secondary">
            {t('core:chat.planDirection.recommended')}
          </span>
          <span data-ui="plan-direction-recommendation-detail" className="mt-0.5 block">
            {t('core:chat.planDirection.recommendationDetail', {
              profile: PROFILE_LABEL_KEYS[direction.recommendation.profile]
                ? t(`core:chat.planDirection.profiles.${PROFILE_LABEL_KEYS[direction.recommendation.profile]}`)
                : direction.recommendation.profile,
              rationale: direction.recommendation.rationale,
            })}
          </span>
        </p> : null}
      </PlanDirectionScrollRegion>
      {renderDirectionActions()}
    </>}
    {error ? <p className="text-[11px] text-danger-soft" role="status">{error}</p> : null}
  </PromptSurface>
}
