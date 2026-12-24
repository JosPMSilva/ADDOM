import React from 'react'
import Icon from './ui/Icon.jsx'

const PRIMARY_ACTION = 'inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-primary-fill px-3.5 text-[13px] font-medium text-on-primary transition-colors hover:bg-primary-fill-hover disabled:cursor-not-allowed disabled:opacity-60'
const SECONDARY_ACTION = 'inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-surface-border px-3 text-[13px] text-text-secondary transition-colors hover:border-border-hover hover:text-text-primary disabled:cursor-not-allowed disabled:opacity-60'
const QUIET_ACTION = 'inline-flex h-8 shrink-0 items-center rounded-md px-2 text-xs text-text-muted transition-colors hover:text-text-primary'

function StepMarker({ index, state }) {
  if (state === 'done') {
    return (
      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-border-hover bg-surface-panel-alt text-text-secondary">
        <Icon name="check" className="text-[12px]" />
      </span>
    )
  }
  return (
    <span
      className={state === 'active'
        ? 'flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-text-muted bg-text-primary/10 text-[11px] font-semibold tabular-nums text-text-primary'
        : 'flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-border-hover bg-surface-panel-alt text-[11px] font-medium tabular-nums text-text-secondary'}
    >
      {/* Centred on the digit itself: its line leaves more room above it than below. */}
      <span className="block leading-none [text-box:trim-both_cap_alphabetic]">{index}</span>
    </span>
  )
}

// One row of the first-use checklist. The active step carries the only filled button;
// an upcoming step still works, so nothing is locked behind the order.
function SetupStep({ index, state, title, detail, action, onAction, actionIcon, disabled = false, ui }) {
  const actionClass = state === 'active' ? PRIMARY_ACTION : state === 'done' ? QUIET_ACTION : SECONDARY_ACTION
  return (
    <li
      className="flex items-center gap-3.5 px-4 py-3.5"
      aria-current={state === 'active' ? 'step' : undefined}
      data-ui={ui}
      data-step-state={state}
    >
      <StepMarker index={index} state={state} />
      <div className="min-w-0 flex-1">
        <p className={`text-sm font-medium ${state === 'active' ? 'text-text-primary' : 'text-text-secondary'}`}>{title}</p>
        {/* Instructions wrap; a done step's detail (provider names, a folder) stays on one line. */}
        <p className={`mt-0.5 text-xs leading-5 text-text-muted ${state === 'done' ? 'truncate' : ''}`} title={state === 'done' ? detail : undefined}>{detail}</p>
      </div>
      {action && (
        <button type="button" onClick={onAction} disabled={disabled} className={actionClass} data-ui={`${ui}-action`}>
          {actionIcon && state !== 'done' && <Icon aria-hidden="true" name={actionIcon} className="text-[14px]" />}
          {action}
        </button>
      )}
    </li>
  )
}

export default function ProjectEntrySetupSteps({ label, model, folder, footnote }) {
  return (
    <div className="flex w-full max-w-[30rem] flex-col items-center">
      <ol
        aria-label={label}
        className="w-full divide-y divide-surface-border overflow-hidden rounded-xl border border-surface-border bg-surface-panel-alt text-left"
        data-ui="project-entry-home-setup"
      >
        <SetupStep index={1} ui="project-entry-home-step-model" actionIcon="key" {...model} />
        <SetupStep index={2} ui="project-entry-home-step-folder" actionIcon="folder-simple" {...folder} />
      </ol>
      {footnote && (
        // Inline icon so a wrapped note keeps the lock beside its first word.
        <p className="mt-3 text-balance text-center text-xs leading-5 text-text-muted">
          <Icon aria-hidden="true" name="lock-simple" className="mr-1.5 inline-block align-[-2px] text-[13px]" />
          {footnote}
        </p>
      )}
    </div>
  )
}
