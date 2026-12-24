import { createContext, useContext, useState } from 'react'

// The rows the reader opened in one execution stream, by item id. When a turn ends its rows
// regroup and remount; a row the reader had open, and the group that now holds it, open again
// instead of folding away under the reader.
export const ExecutionOpenRowsContext = createContext(null)

export function useExecutionRowOpen(id = '') {
  const openRows = useContext(ExecutionOpenRowsContext)
  const key = String(id || '')
  const [open, setOpenState] = useState(() => Boolean(key && openRows?.has(key)))
  const setOpen = (update) => setOpenState((current) => {
    const next = typeof update === 'function' ? update(current) : update
    if (key && openRows) {
      if (next) openRows.add(key)
      else openRows.delete(key)
    }
    return next
  })
  return [open, setOpen]
}

export function useExecutionGroupOpen(items = []) {
  const openRows = useContext(ExecutionOpenRowsContext)
  return useState(() => Boolean(openRows && items.some((item) => openRows.has(String(item?.id || '')))))
}
