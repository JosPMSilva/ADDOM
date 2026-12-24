import i18n from '../../i18n/init.mjs'
import { createRendererTranslator } from '../../i18n/index.mjs'
import { resolveRegistryModel } from '../../../common/api-clients/model-registry.mjs'

const fallbackTranslator = createRendererTranslator({ locale: 'en' })

export function formatRequestImageNotice(meta = {}, t = i18n.isInitialized ? i18n.t.bind(i18n) : fallbackTranslator) {
  if (!meta || typeof meta !== 'object') return ''
  if (meta.noticeType === 'image_request_resized') {
    const resized = Array.isArray(meta.resized) ? meta.resized : []
    if (!resized.length) return ''
    const model = resolveRegistryModel(meta.providerId, meta.model)?.model?.label
      || meta.modelLabel || t('core:uiLabels.model')
    return t(meta.byteOptimized ? 'core:composerReferences.requestImagesOptimized' : 'core:composerReferences.requestImagesResized', {
      count: resized.length, limit: Math.max(...resized.map(row => Number(row.limit) || 0)), model,
    })
  }
  if (meta.noticeType !== 'image_request_rejected') return ''
  return (meta.rejected || []).map(row => {
    if (row.reason === 'image_byte_limit' || row.reason === 'request_byte_limit') return t(row.reason === 'image_byte_limit'
      ? 'core:composerReferences.requestImageByteLimit' : 'core:composerReferences.requestByteLimit', { limit: Math.floor(row.limit / 1_000_000) })
    return t(row.reason === 'image_too_large'
    ? 'core:composerReferences.requestImageTooLarge' : 'core:composerReferences.requestImageInvalid', {
    fileName: row.fileName || '?', limit: row.limit,
    })
  }).join(' ')
}

export function withRequestImageNoticeBlocks(blocks = [], notices = []) {
  const byIndex = new Map()
  for (const notice of notices) {
    if (notice?.meta?.noticeType !== 'image_request_resized') continue
    const turnId = String(notice.meta.turnId || '')
    const index = blocks.findLastIndex(block => turnId && turnId === String(block.turnId || block.entry?.message?.streamMeta?.turnId || ''))
    if (index < 0) continue
    byIndex.set(index, [...(byIndex.get(index) || []), { kind: 'image_resize_notice', id: `image-resize:${notice.id}`, turnId, notice }])
  }
  if (byIndex.size === 0) return blocks
  return blocks.flatMap((block, index) => [block, ...(byIndex.get(index) || [])])
}
