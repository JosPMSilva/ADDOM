import { useEffect } from 'react'

export function getProviderRetryDeadline(notice) {
  if (notice?.meta?.noticeType !== 'provider_retry') return 0
  return Number(notice.meta.retryAt) || Number(notice.createdAt) + Number(notice.meta.seconds || 0) * 1000
}

export function useChatNoticeExpiry(notices, dismissNotice) {
  useEffect(() => {
    const first = getExpiringChatNotice(notices)
    if (!first?.id || first.meta?.action) return undefined
    const timer = setTimeout(() => dismissNotice(first.id), 5000)
    return () => clearTimeout(timer)
  }, [notices, dismissNotice])
}

// The reconnect notice stays until the provider answers or the turn ends, so the chat does not move between attempts.
export function getExpiringChatNotice(notices = []) {
  return notices?.find(notice => !['image_request_resized', 'provider_retry'].includes(notice.meta?.noticeType))
}
