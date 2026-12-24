import { useCallback, useEffect, useRef, useState } from 'react'

export const ESCAPE_STOP_WINDOW_MS = 2000

/**
 * Two presses of Escape stop a running turn, so a stray one cannot. The first arms it for two
 * seconds; the second, in that time, stops. Any other key, or the wait, lets it go. A held key is
 * one press.
 */
export function createEscapeStop({ onStop, onArmedChange, setTimer = setTimeout, clearTimer = clearTimeout }) {
  let timer = null
  const disarm = () => {
    if (timer === null) return
    clearTimer(timer)
    timer = null
    onArmedChange(false)
  }
  /** True when the key was an Escape meant for the turn. */
  const handleKeyDown = (event, active) => {
    if (event.key !== 'Escape') {
      disarm()
      return false
    }
    if (!active || event.defaultPrevented || event.isComposing || event.nativeEvent?.isComposing
      || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) return false
    event.preventDefault()
    if (event.repeat || event.nativeEvent?.repeat) return true
    if (timer !== null) {
      disarm()
      onStop()
      return true
    }
    timer = setTimer(disarm, ESCAPE_STOP_WINDOW_MS)
    onArmedChange(true)
    return true
  }
  return { handleKeyDown, disarm }
}

/** `scopeKey` names the turn's owner: another thread or agent never inherits the first press. */
export function useEscapeStop({ active = false, scopeKey = '', onStop }) {
  const [armed, setArmed] = useState(false)
  const onStopRef = useRef(onStop)
  onStopRef.current = onStop
  const controllerRef = useRef(null)
  controllerRef.current ??= createEscapeStop({ onStop: () => { void onStopRef.current?.() }, onArmedChange: setArmed })
  useEffect(() => () => controllerRef.current.disarm(), [active, scopeKey])
  const handleKeyDown = useCallback((event, { blocked = false } = {}) => (
    controllerRef.current.handleKeyDown(event, active && !blocked)
  ), [active])
  return { armed: armed && active, handleKeyDown }
}
