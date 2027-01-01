import { editTextareaText } from './textarea-edit.mjs'

// "- ", "* ", "+ ", "1. " or "1) ", with an optional "[ ] " box.
const LIST_ITEM = /^([ \t]*)(?:([-*+])|(\d{1,9})([.)]))([ \t]+)(\[[ xX]\][ \t]+)?/
const FENCE = /^[ \t]*(```|~~~)/

const indentWidth = (indent) => indent.replace(/\t/g, '    ').length
// "09" is followed by "10", "01" by "02".
const numberAfter = (digits, step = 1) => String(Number(digits) + step).padStart(digits.startsWith('0') ? digits.length : 0, '0')

function insideCodeFence(textBefore) {
  return textBefore.split('\n').filter((line) => FENCE.test(line)).length % 2 === 1
}

/** Moves the items after an inserted one up by one, for as long as they carry on from its number. */
function renumberFollowing(lines, { indent, delimiter, number }) {
  let taken = number
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]
    if (!line.trim()) break
    const width = indentWidth(line.match(/^[ \t]*/)[0])
    if (width > indentWidth(indent)) continue
    const item = line.match(LIST_ITEM)
    if (!item || width < indentWidth(indent) || item[4] !== delimiter || Number(item[3]) !== taken) break
    lines[index] = `${item[1]}${numberAfter(item[3])}${line.slice(item[1].length + item[3].length)}`
    taken += 1
  }
  return lines
}

/**
 * What a new line does inside a list: it starts the next item, or, on an item with no text, ends
 * the list. Returns the new text and caret, or null where a plain new line is right.
 */
export function continueList(text = '', selectionStart = 0, selectionEnd = selectionStart) {
  const value = String(text)
  if (value.slice(selectionStart, selectionEnd).includes('\n')) return null
  const lineStart = value.lastIndexOf('\n', selectionStart - 1) + 1
  const nextBreak = value.indexOf('\n', selectionEnd)
  const lineEnd = nextBreak < 0 ? value.length : nextBreak
  const line = value.slice(lineStart, lineEnd)
  const item = line.match(LIST_ITEM)
  if (!item || selectionStart < lineStart + item[0].length || insideCodeFence(value.slice(0, lineStart))) return null

  if (!line.slice(item[0].length).trim()) {
    return { text: value.slice(0, lineStart) + value.slice(lineEnd), caret: lineStart }
  }
  const [, indent, bullet, digits, delimiter, gap, box] = item
  const nextDigits = digits ? numberAfter(digits) : ''
  const marker = `${indent}${bullet || `${nextDigits}${delimiter}`}${gap}${box ? '[ ] ' : ''}`
  const before = value.slice(0, selectionStart).replace(/[ \t]+$/, '')
  const moved = value.slice(selectionEnd, lineEnd).replace(/^[ \t]+/, '')
  let rest = value.slice(lineEnd)
  if (digits && rest) {
    rest = `\n${renumberFollowing(rest.slice(1).split('\n'), { indent, delimiter, number: Number(nextDigits) }).join('\n')}`
  }
  const head = `${before}\n${marker}`
  return { text: `${head}${moved}${rest}`, caret: head.length }
}

/** Shift+Enter in a message box. True when it continued or ended a list. */
export function handleListNewLine(event) {
  if (event.key !== 'Enter' || !event.shiftKey || event.ctrlKey || event.metaKey || event.altKey || event.defaultPrevented) return false
  const node = event.target
  const next = continueList(node?.value, node?.selectionStart, node?.selectionEnd)
  if (!next || !editTextareaText(node, next.text, next.caret)) return false
  event.preventDefault()
  return true
}
