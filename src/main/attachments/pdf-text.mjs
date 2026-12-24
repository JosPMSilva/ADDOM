import fs from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { Worker } from 'node:worker_threads'
import { pdfTextCachePath } from './attachment-cache.mjs'

// https://nodejs.org/api/worker_threads.html (read 2026-12-13).
async function extract(data, signal, page = null, counted = false) {
  signal?.throwIfAborted()
  const bytes = new Uint8Array(Buffer.from(data, 'base64'))
  const worker = new Worker(new URL('./pdf-text-worker.mjs', import.meta.url), {
    workerData: { bytes, page, counted }, transferList: [bytes.buffer], resourceLimits: { maxOldGenerationSizeMb: 256 },
  })
  const timeout = AbortSignal.timeout(20_000)
  const stop = signal ? AbortSignal.any([signal, timeout]) : timeout
  const cancel = () => { void worker.terminate() }
  stop.addEventListener('abort', cancel, { once: true })
  try {
    return await new Promise((resolve, reject) => {
      worker.once('message', ({ value, reason }) => reason ? reject(new Error(`PDF ${reason}.`)) : resolve(value))
      worker.once('error', reject)
      worker.once('exit', () => reject(signal?.reason || new Error(timeout.aborted
        ? 'PDF extraction timed out.' : 'PDF extraction stopped before completion.')))
    })
  } finally {
    stop.removeEventListener('abort', cancel)
  }
}

/** The text of each page of a PDF; '' for a page that holds none, such as a scan. */
export const pdfTextPages = (bytes, signal) => extract(Buffer.from(bytes).toString('base64'), signal)

// Keep page images transient. Only the original and its text index live on disk.
export function pdfPageImage(record, page, signal) {
  return extract(record.data, signal, page)
}

/** One page's picture and how many pages there are: { image, pages }; image is null past the last one. */
export function pdfPageWithCount(record, page, signal) {
  return extract(record.data, signal, page, true)
}

// Only called with the scoped, checksum-verified original from reopenContextSource.
export async function pdfPages(record, signal) {
  signal?.throwIfAborted()
  const file = pdfTextCachePath(record)
  try {
    const stat = await fs.lstat(file)
    if (stat.isFile() && stat.size <= 24_010_000) {
      const pages = JSON.parse(await fs.readFile(file, { encoding: 'utf8', signal }))
      if (Array.isArray(pages) && pages.length <= 1000 && pages.every(p => typeof p === 'string')) return pages
    }
  } catch { /* Missing or incomplete cache. Extract from the verified PDF. */ }
  const pages = await extract(record.data, signal)
  const tmp = `${file}.${randomUUID()}.tmp`
  try {
    await fs.writeFile(tmp, JSON.stringify(pages), { flag: 'wx', signal })
    await fs.rename(tmp, file)
  } catch {
    // Non-fatal cache write; extracted pages are still returned.
  } finally {
    await fs.rm(tmp, { force: true }).catch(() => {})
  }
  signal?.throwIfAborted()
  return pages
}
