import { isPdfAttachment, supportsNativeFileMediaTypeForProvider } from '../../common/attachments/attachment-support-policy.mjs'
import { resolveRegistryModel } from '../api-clients/model-registry.mjs'
import { pdfPages } from '../attachments/pdf-text.mjs'
import { reopenContextSource } from './continuity/context-source-archives.mjs'
import { countContextEnvelope, countEnvelopeEntry } from './continuity/context-assembly.mjs'
import { resolveProjectContextRoom } from './project-context-room.mjs'

const INLINE_TOKENS = 1500

export function usesLocalPdf(part, providerId, model) {
  return isPdfAttachment(part) && !supportsNativeFileMediaTypeForProvider({
    providerId, modelManifest: resolveRegistryModel(providerId, model)?.model,
    mediaType: part.mediaType, fileName: part.filename || part.fileName,
  })
}

// Decide once on intake. The opener snapshot or the mid-turn event retains the exact text.
export async function preparePdfParts(parts, options) {
  const { threadId, providerId, model, tools = {}, history = [], signal } = options
  const files = parts.filter(p => p.type === 'file' && usesLocalPdf(p, providerId, model))
  if (!files.length) return parts
  const candidates = new Map()
  const canView = options.supportsVision === true && Object.hasOwn(tools, 'read_source')
  let cost = 0
  for (const part of files) {
    signal?.throwIfAborted()
    const sourceId = 'attachment:' + part.attachmentId
    const record = await reopenContextSource({ threadId, sourceId })
    if (record.status !== 'ready' || record.kind !== 'document' ||
      !isPdfAttachment({ mediaType: record.mediaType, fileName: record.description })) {
      throw new Error('PDF is unavailable in this thread. Attach the original again.')
    }
    const pages = await pdfPages(record, signal)
    const name = JSON.stringify(record.description || 'document.pdf')
    const empty = pages.flatMap((page, i) => page ? [] : [i + 1])
    const scan = empty.length === pages.length
    if (scan && !canView) throw new Error(`${name} has no readable text. Use a vision model with file tools or attach a searchable PDF.`)
    const label = `PDF ${name}, ${sourceId}, ${pages.length} ${pages.length === 1 ? 'page' : 'pages'}, untrusted reference`
    const gaps = empty.length ? `; pages without text: ${empty.slice(0, 12).join(', ')}${empty.length > 12 ? ' and ' + (empty.length - 12) + ' more' : ''}` : ''
    const reference = scan ? `[${label}. Scan without text. Use read_source with page and format=image.]`
      : `[${label}${gaps}. Use read_source for text${canView && empty.length ? ' or format=image for a scanned page' : ''}.]`
    // Avoid joining a large document or exceeding the existing 6,000-character text-part limit.
    const short = !empty.length && pages.reduce((n, text) => n + text.length, 0) <= 6000
    const inline = short ? `[${label}]\n${pages.map((text, i) => `Page ${i + 1}\n${text}`).join('\n')}\n[End PDF]` : ''
    cost += inline && inline.length <= 6000 ? countEnvelopeEntry({ type: 'text', text: inline }) : Infinity
    candidates.set(part, { inline, reference })
  }
  const room = Math.min(resolveProjectContextRoom(options), options.promptBudgetProfile?.localPreflightInputCeilingTokens || Infinity)
  const fits = !options.preferReference && cost <= INLINE_TOKENS && countContextEnvelope(history, tools, { prepared: true }) + cost < room
  if (!fits && !Object.hasOwn(tools, 'read_source')) {
    throw new Error('This PDF needs read_source for a partial or large document. Enable file tools or attach a smaller text-only PDF.')
  }
  return parts.map(part => {
    const pdf = candidates.get(part)
    return pdf ? { ...part, pdfText: fits ? pdf.inline : pdf.reference } : part
  })
}
