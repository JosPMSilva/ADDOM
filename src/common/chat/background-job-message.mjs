import { APPLICATION_NOTICE_KIND } from './turn-user-message.mjs'

export function buildBackgroundJobMessage({ notice, content = '' } = {}) {
  if (!notice?.id || !content) return null
  return {
    id: `background-job-ended:${notice.id}`, role: 'system', status: 'done', content,
    backgroundJobNotice: notice,
    addomHistory: { kind: APPLICATION_NOTICE_KIND, backgroundJobIds: [notice.id] },
  }
}

export function backgroundJobIdsInHistory(history = []) {
  return new Set(history.flatMap(message => message?.addomHistory?.backgroundJobIds || []))
}
