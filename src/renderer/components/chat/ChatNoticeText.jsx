import React from 'react'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import { getProviderRetryDeadline } from './chat-notice-lifetime.mjs'
import { formatProviderRetryNotice } from './context-safety-copy.mjs'
import { formatProviderSwitchComplianceNotice } from './provider-switch-compliance-copy.mjs'
import { formatRequestImageNotice } from './request-image-notice-copy.mjs'

export default function ChatNoticeText({ notice }) {
  const { t } = useRendererTranslation(['core'])
  const [now, setNow] = React.useState(Date.now)
  const deadline = getProviderRetryDeadline(notice)
  React.useEffect(() => {
    if (!deadline) return undefined
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [deadline])
  return deadline
    ? formatProviderRetryNotice({ ...notice.meta, seconds: (deadline - now) / 1000 }, t)
    : formatRequestImageNotice(notice.meta, t) || formatProviderSwitchComplianceNotice(notice.meta, t) || notice.text
}
