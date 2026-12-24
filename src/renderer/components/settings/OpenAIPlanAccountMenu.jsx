import React, { useRef, useState } from 'react'
import Icon from '../ui/Icon.jsx'
import PointerMenu, { POINTER_MENU_SEPARATOR } from '../ui/PointerMenu.jsx'
import { ACCOUNT_ACTION_QUIET } from './provider-row-layout.mjs'

const MENU_SIZE = { width: 240, height: 220 }

// The ChatGPT account's actions in one menu: the other signed-in accounts, adding one, reconnecting
// and signing out. The card keeps one line for the account in use, so a list of accounts never
// squeezes it. The menu opens in a layer of its own, so the card never clips it.
export default function OpenAIPlanAccountMenu({
  t,
  others = [],
  connected = false,
  disabled = false,
  onUse,
  onAdd,
  onReconnect,
  onSignOut,
  onSignOutOther,
}) {
  const [menu, setMenu] = useState(null)
  const triggerRef = useRef(null)
  const label = (key, defaultValue) => t(`settings:blocks.apiKeys.chatgptPlan.${key}`, { defaultValue })

  const toggle = () => {
    if (menu) { setMenu(null); return }
    const rect = triggerRef.current.getBoundingClientRect()
    // Under the button, ending at its right edge.
    setMenu({ point: { x: rect.right, y: rect.bottom + 4 }, alignEnd: true, trigger: triggerRef.current })
  }
  const close = (returnFocus = false) => {
    setMenu(null)
    if (returnFocus) triggerRef.current?.focus()
  }

  const items = [
    ...others.map((account) => ({
      id: `use:${account.id}`,
      icon: 'user',
      label: account.email || label('account', 'ChatGPT account'),
      detail: label('switchTo', 'Switch'),
    })),
    ...(others.length ? [POINTER_MENU_SEPARATOR] : []),
    { id: 'add', icon: 'plus', label: label('addAccount', 'Add account') },
    ...(connected ? [{ id: 'reconnect', icon: 'arrows-clockwise', label: t('settings:blocks.apiKeys.account.reconnect', { defaultValue: 'Reconnect' }) }] : []),
    POINTER_MENU_SEPARATOR,
    { id: 'sign-out', icon: 'sign-out', label: label('signOut', 'Sign out'), danger: true },
    ...(others.length ? [{ id: 'sign-out-others', icon: 'user-minus', label: label('signOutOthers', 'Sign out of other accounts'), danger: true }] : []),
  ]

  const select = (id) => {
    close(false)
    if (id.startsWith('use:')) onUse?.(others.find((account) => `use:${account.id}` === id))
    else if (id === 'add') onAdd?.()
    else if (id === 'reconnect') onReconnect?.()
    else if (id === 'sign-out') onSignOut?.()
    else if (id === 'sign-out-others') onSignOutOther?.()
  }

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        data-ui="openai-plan-account-menu-button"
        disabled={disabled}
        aria-haspopup="menu"
        aria-expanded={Boolean(menu)}
        onClick={toggle}
        className={`${ACCOUNT_ACTION_QUIET} gap-1`}
      >
        {label('accountMenu', 'Account')}
        <Icon name="caret-down" size={11} aria-hidden="true" />
      </button>
      <PointerMenu
        menu={menu}
        items={items}
        label={label('accountMenuLabel', 'ChatGPT accounts')}
        dataUi="openai-plan-account-menu"
        size={MENU_SIZE}
        onClose={close}
        onSelect={select}
      />
    </>
  )
}
