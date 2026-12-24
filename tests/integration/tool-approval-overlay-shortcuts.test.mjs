import test from 'node:test'
import assert from 'node:assert/strict'
import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

let resolveApprovalKeyboardAction = null
let approvalEnterAction = null

test.before(async () => {
  const mod = await ssrLoadRendererModule('/components/tool-approval-keyboard.mjs')
  resolveApprovalKeyboardAction = mod?.resolveApprovalKeyboardAction || null
  approvalEnterAction = mod?.approvalEnterAction || null
})

test.after(async () => {
  await closeViteSsrLoader()
})

test('resolveApprovalKeyboardAction maps Enter to approve and Escape to deny', () => {
  assert.equal(typeof resolveApprovalKeyboardAction, 'function')

  const approve = resolveApprovalKeyboardAction({
    event: { key: 'Enter', target: { tagName: 'DIV' } },
    expired: false,
    keyboardLocked: false,
  })
  assert.equal(approve, 'approve')

  const deny = resolveApprovalKeyboardAction({
    event: { key: 'Escape', target: { tagName: 'DIV' } },
    expired: false,
    keyboardLocked: false,
  })
  assert.equal(deny, 'deny')
})

test('resolveApprovalKeyboardAction blocks shortcuts for text fields, modifiers, locked state, and expired approvals', () => {
  const samples = [
    { event: { key: 'Enter', target: { tagName: 'INPUT' } } },
    { event: { key: 'Enter', ctrlKey: true, target: { tagName: 'DIV' } } },
    { event: { key: 'Enter', target: { tagName: 'DIV' } }, keyboardLocked: true },
    { event: { key: 'Enter', target: { tagName: 'DIV' } }, expired: true },
    { event: { key: 'x', target: { tagName: 'DIV' } } },
  ]
  for (const sample of samples) {
    const action = resolveApprovalKeyboardAction({
      event: sample.event,
      expired: !!sample.expired,
      keyboardLocked: !!sample.keyboardLocked,
    })
    assert.equal(action, 'none')
  }
})

test('resolveApprovalKeyboardAction leaves Enter to the focused approval action', () => {
  const focusedButtonEnter = resolveApprovalKeyboardAction({
    event: { key: 'Enter', target: { tagName: 'BUTTON' } },
  })
  assert.equal(focusedButtonEnter, 'none')

  const nestedButtonEnter = resolveApprovalKeyboardAction({
    event: {
      key: 'Enter',
      target: {
        tagName: 'SPAN',
        closest: () => ({ tagName: 'BUTTON' }),
      },
    },
  })
  assert.equal(nestedButtonEnter, 'none')

  const focusedButtonEscape = resolveApprovalKeyboardAction({
    event: { key: 'Escape', target: { tagName: 'BUTTON' } },
  })
  assert.equal(focusedButtonEscape, 'deny')
})

test('every card answers Enter with its own one-time proceed button', () => {
  const host = { requireExplicitHostFullAccess: true, showHostFullAccessApproval: true, disableDefaultAllow: true }
  const wsl = { requireExplicitWslCompatibilityApproval: true, showWslCompatibilityApproval: true, disableDefaultAllow: true }
  assert.equal(approvalEnterAction({}), 'approve')
  assert.equal(approvalEnterAction({ confirmOnce: true, actionsVariant: host }), 'approve')
  assert.equal(approvalEnterAction({ actionsVariant: host }), 'host')
  assert.equal(approvalEnterAction({ actionsVariant: wsl }), 'wsl')
  assert.equal(approvalEnterAction({ actionsVariant: host, localServerCall: true }), 'host')
  // An install without its isolated environment runs only on the host, so Enter never sends a plain Allow.
  assert.equal(approvalEnterAction({ actionsVariant: { showHostInstallFallback: true } }), 'hostInstall')
  // A local-server card without its host actions has no button for Enter to press.
  assert.equal(approvalEnterAction({ actionsVariant: {}, localServerCall: true }), 'none')
})
