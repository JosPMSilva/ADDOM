import React, { useEffect, useRef, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import useVaultStore from '../../store/useVaultStore.js'
import { requestAppAlert, requestAppConfirm } from '../../store/useAppStore.js'
import { getLogoUrl } from '../../utils/model-logos.js'
import OpenAIPlanAccountMenu from './OpenAIPlanAccountMenu.jsx'
import { writeClipboardText } from '../../utils/clipboard-write.mjs'
import {
  ACCOUNT_ACTION_PRIMARY, ACCOUNT_ACTION_QUIET, ACCOUNT_LINE, ACCOUNT_LINE_ACTIONS, ACCOUNT_LINE_NOTE, ACCOUNT_LINE_TEXT,
} from './provider-row-layout.mjs'
import { isOpenAIPlanLoginPending } from './openai-plan-login.mjs'

// ADDOM's primary account action, with the OpenAI mark in the button's text colour.
const CHATGPT_BUTTON = `${ACCOUNT_ACTION_PRIMARY} inline-flex items-center gap-1.5`

function ContinueWithChatGPTButton({ onClick, disabled, label }) {
  const logoUrl = getLogoUrl('openai.svg')
  return (
    <button type="button" data-ui="continue-with-chatgpt" disabled={disabled} onClick={onClick} className={CHATGPT_BUTTON}>
      {/* The mark takes the button's text colour, so it reads on the accent fill in either mode. */}
      {logoUrl ? (
        <span aria-hidden="true" data-ui="continue-with-chatgpt-logo" className="size-3 shrink-0 bg-current"
          style={{ maskImage: `url("${logoUrl}")`, maskSize: 'contain', maskRepeat: 'no-repeat', maskPosition: 'center' }} />
      ) : null}
      {label}
    </button>
  )
}

// How long the active row says the switch happened: the rows reorder, so without it a switch between
// two similar addresses looks like nothing changed.
const SWITCH_NOTE_MS = 6000

// A note in another colour drops the muted one: with both classes, the muted colour wins.
function noteIn(colorClass) {
  return `${ACCOUNT_LINE_NOTE.replace('text-text-muted', '').trim()} ${colorClass}`
}

export default function OpenAIPlanAccountLines({ t }) {
  const [copied, setCopied] = useState(false)
  const [switchedId, setSwitchedId] = useState('')
  const switchNoteTimer = useRef(0)
  useEffect(() => () => window.clearTimeout(switchNoteTimer.current), [])
  const { state, busy, startLogin, cancelLogin, switchAccount, signOut } = useVaultStore(useShallow((s) => ({
    state: s.openAIPlanState,
    busy: s.openAIPlanBusy,
    startLogin: s.startOpenAIPlanLogin,
    cancelLogin: s.cancelOpenAIPlanLogin,
    switchAccount: s.switchOpenAIPlanAccount,
    signOut: s.signOutOpenAIPlan,
  })))
  const accounts = state?.accounts || []
  const login = state?.activeLogin || null
  const pending = isOpenAIPlanLoginPending(login)
  const active = accounts.find((account) => account.active) || null
  const others = accounts.filter((account) => !account.active)
  const connected = active?.status === 'connected'

  // OpenAI's guidelines: say once, on the first sign-in, that usage now draws on the plan.
  const hadAccounts = useRef(accounts.length > 0)
  useEffect(() => {
    if (!hadAccounts.current && connected && !pending) {
      void requestAppAlert({
        title: t('settings:blocks.apiKeys.chatgptPlan.welcomeTitle', { defaultValue: "You're using your ChatGPT plan" }),
        message: t('settings:blocks.apiKeys.chatgptPlan.welcomeMessage', { defaultValue: 'Eligible usage in ADDOM now uses your ChatGPT plan. You can manage it in ChatGPT settings.' }),
        confirmLabel: t('settings:blocks.apiKeys.chatgptPlan.welcomeDismiss', { defaultValue: 'Got it' }),
      })
    }
    hadAccounts.current = accounts.length > 0
  }, [accounts.length, connected, pending, t])

  const handleUse = async (account) => {
    await switchAccount(account.id)
    setSwitchedId(account.id)
    window.clearTimeout(switchNoteTimer.current)
    switchNoteTimer.current = window.setTimeout(() => setSwitchedId(''), SWITCH_NOTE_MS)
  }
  const justSwitched = Boolean(active && connected && switchedId === active.id)

  const continueLabel = t('settings:blocks.apiKeys.chatgptPlan.continue', { defaultValue: 'Continue with ChatGPT' })
  const start = (mode) => { if (!busy) void startLogin(mode) }

  const handleSignOut = async (account) => {
    const ok = await requestAppConfirm({
      title: t('settings:blocks.apiKeys.chatgptPlan.signOutTitle', { defaultValue: 'Sign out of ChatGPT' }),
      message: t('settings:blocks.apiKeys.chatgptPlan.signOutMessage', { defaultValue: 'Remove {{email}} from ADDOM? You can sign in again at any time.', email: account.email || 'this account' }),
      confirmLabel: t('settings:blocks.apiKeys.chatgptPlan.signOut', { defaultValue: 'Sign out' }),
      cancelLabel: t('core:common.cancel', { defaultValue: 'Cancel' }),
      tone: 'danger',
    })
    if (ok) await signOut(account.id)
  }

  const handleSignOutOthers = async () => {
    const ok = await requestAppConfirm({
      title: t('settings:blocks.apiKeys.chatgptPlan.signOutOthersTitle', { defaultValue: 'Sign out of other accounts' }),
      message: t('settings:blocks.apiKeys.chatgptPlan.signOutOthersMessage', { defaultValue: '{count, plural, one {Remove # other ChatGPT account from ADDOM? The account in use stays signed in.} other {Remove # other ChatGPT accounts from ADDOM? The account in use stays signed in.}}', count: others.length }),
      confirmLabel: t('settings:blocks.apiKeys.chatgptPlan.signOut', { defaultValue: 'Sign out' }),
      cancelLabel: t('core:common.cancel', { defaultValue: 'Cancel' }),
      tone: 'danger',
    })
    if (!ok) return
    for (const account of others) await signOut(account.id)
  }

  const handleCopyLink = async () => {
    if (!login?.authUrl) return
    if (await writeClipboardText(login.authUrl)) {
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1500)
      return
    }
    await requestAppAlert({
      title: t('settings:blocks.apiKeys.copyFailed.title', { defaultValue: 'Copy Failed' }),
      message: t('settings:blocks.apiKeys.chatgptPlan.copyFailed', { defaultValue: 'ADDOM could not copy the sign-in link.' }),
      tone: 'warning',
    })
  }

  let main
  if (pending) {
    main = (
      <div data-ui="openai-plan-row" className={ACCOUNT_LINE}>
        <div className={ACCOUNT_LINE_TEXT}>
          <div>{login.errorMessage || t('settings:blocks.apiKeys.chatgptPlan.waiting', { defaultValue: 'Finish signing in in your browser.' })}</div>
          {login.mode === 'reconnect' && active ? (
            <div className={ACCOUNT_LINE_NOTE}>
              {t('settings:blocks.apiKeys.chatgptPlan.workspaceHint', { defaultValue: 'Use the workspace you connected before. For another account or workspace, choose Add account.' })}
            </div>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center justify-end gap-1">
          <button type="button" onClick={handleCopyLink} className={ACCOUNT_ACTION_QUIET}>
            {copied
              ? t('settings:blocks.apiKeys.account.copiedLink', { defaultValue: 'Copied link' })
              : t('settings:blocks.apiKeys.chatgptPlan.copyLink', { defaultValue: 'Copy sign-in link' })}
          </button>
          <button type="button" disabled={busy} onClick={() => void cancelLogin(login.loginId)} className={ACCOUNT_ACTION_QUIET}>
            {t('core:common.cancel', { defaultValue: 'Cancel' })}
          </button>
        </div>
      </div>
    )
  } else if (active) {
    main = (
      <div data-ui="openai-plan-row" className={ACCOUNT_LINE}>
        <div className={ACCOUNT_LINE_TEXT}>
          <div className="flex min-w-0 items-center gap-2">
            <span className="truncate" title={active.email || undefined}>{active.email || t('settings:blocks.apiKeys.chatgptPlan.account', { defaultValue: 'ChatGPT account' })}</span>
          </div>
          <div role="status" data-ui="openai-plan-status"
            className={!connected ? noteIn('text-danger-soft') : justSwitched ? noteIn('text-success-soft') : ACCOUNT_LINE_NOTE}>
            {justSwitched
              ? t('settings:blocks.apiKeys.chatgptPlan.switched', { defaultValue: 'Switched to this account' })
              : connected
              ? t('settings:blocks.apiKeys.chatgptPlan.using', { defaultValue: 'Using ChatGPT plan' })
              : t('settings:blocks.apiKeys.chatgptPlan.signInAgain', { defaultValue: 'This sign-in has ended. Sign in again to keep using your plan.' })}
          </div>
        </div>
        <div className={ACCOUNT_LINE_ACTIONS}>
          {connected ? null : <ContinueWithChatGPTButton disabled={busy} onClick={() => start('reconnect')} label={continueLabel} />}
          <OpenAIPlanAccountMenu
            t={t}
            others={others}
            connected={connected}
            disabled={busy}
            onUse={(account) => void handleUse(account)}
            onAdd={() => start('add')}
            onReconnect={() => start('reconnect')}
            onSignOut={() => void handleSignOut(active)}
            onSignOutOther={() => void handleSignOutOthers()}
          />
        </div>
      </div>
    )
  } else {
    main = (
      <div data-ui="openai-plan-row" className={ACCOUNT_LINE}>
        <div className={ACCOUNT_LINE_TEXT}>
          {login?.phase === 'failed' && login.errorMessage ? (
            <div className="break-words text-danger-soft">{login.errorMessage}</div>
          ) : null}
        </div>
        <ContinueWithChatGPTButton disabled={busy} onClick={() => start(accounts.length ? 'add' : 'reconnect')} label={continueLabel} />
      </div>
    )
  }

  return (
    <>
      {main}
      {active && login?.phase === 'failed' && login.errorMessage ? (
        <div className={noteIn('text-danger-soft')}>{login.errorMessage}</div>
      ) : null}
    </>
  )
}
