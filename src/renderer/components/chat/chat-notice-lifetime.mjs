import { useEffect } from 'react'

export function getProviderRetryDeadline(notice) {
  if (notice?.meta?.noticeType !== 'provider_retry') return 0
  return Number(notice.meta.retryAt) || Number(notice.createdAt) + Number(notice.meta.seconds || 0) * 1000
}

export function useChatNoticeExpiry(notices, dismissNotice) {
  useEffect(() => {
    const first = getExpiringChatNotice(notices)
    if (!first?.id || first.meta?.action) return undefined
    const deadline = getProviderRetryDeadline(first)
    const timer = setTimeout(() => dismissNotice(first.id), deadline ? Math.max(0, deadline - Date.now()) : 5000)
    return () => clearTimeout(timer)
  }, [notices, dismissNotice])
}

export function getExpiringChatNotice(notices = []) {
  return notices?.find(notice => notice.meta?.noticeType !== 'image_request_resized')
}
