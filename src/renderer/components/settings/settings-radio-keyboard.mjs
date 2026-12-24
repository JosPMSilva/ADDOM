/** Keyboard selection for the button-based appearance radio groups. */
export function handleSettingsRadioKeyDown(event) {
  const directions = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }
  if (!(event.key in directions) && event.key !== 'Home' && event.key !== 'End') return
  const radios = Array.from(event.currentTarget.querySelectorAll('[role="radio"]'))
    .filter((radio) => !radio.disabled)
  const index = radios.indexOf(event.target.closest('[role="radio"]'))
  if (index < 0) return
  const nextIndex = event.key === 'Home' ? 0
    : event.key === 'End' ? radios.length - 1
      : (index + directions[event.key] + radios.length) % radios.length
  event.preventDefault()
  radios[nextIndex].focus()
  radios[nextIndex].click()
}
