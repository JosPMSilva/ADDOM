import { parentPort } from 'worker_threads'
import { listDirectory, searchCode } from './file-tools.mjs'

const HANDLERS = {
  list_directory: listDirectory,
  search_code: searchCode,
}

// Only plain data crosses the thread boundary: the protected data folders the walk must skip.
function workerToolOptions(options) {
  const source = options && typeof options === 'object' ? options : {}
  const guard = source.addomDataGuard && typeof source.addomDataGuard === 'object' ? source.addomDataGuard : null
  const budget = Number(source.toolResultBudgetChars)
  return {
    ...(guard ? { addomDataGuard: guard, addomDataToolName: String(source.addomDataToolName || '') } : {}),
    ...(Number.isFinite(budget) && budget > 0 ? { toolResultBudgetChars: budget } : {}),
  }
}

if (parentPort) {
  parentPort.on('message', async (message = {}) => {
    const id = Number(message?.id || 0)
    if (!id) return
    const toolName = String(message?.toolName || '').trim()
    const handler = HANDLERS[toolName]
    if (!handler) {
      parentPort.postMessage({ id, ok: false, error: `Unsupported worker tool: ${toolName}` })
      return
    }

    try {
      const result = await handler(
        String(message?.projectRoot || ''),
        message?.toolInput && typeof message.toolInput === 'object' ? message.toolInput : {},
        workerToolOptions(message?.options),
      )
      parentPort.postMessage({ id, ok: true, result })
    } catch (error) {
      // A typed code (a missing folder, a file given for a folder) travels with the message.
      const code = typeof error?.code === 'string' ? error.code : ''
      parentPort.postMessage({ id, ok: false, error: String(error?.message || error || 'worker_error'), ...(code ? { code } : {}) })
    }
  })
}
