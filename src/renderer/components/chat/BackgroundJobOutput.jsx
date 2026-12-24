import React from 'react'
import CopyBlockButton from './CopyBlockButton.jsx'

const OUTPUT_POLL_MS = 1500
// Within this distance of the bottom the view follows new output; further up, the reader keeps their place.
const FOLLOW_SLACK_PX = 24

/** The recent output of one background command, refreshed while it is shown. */
export default function BackgroundJobOutput({ t, jobId, running }) {
  const [state, setState] = React.useState({ loading: true, output: '', omittedChars: 0, unavailable: false, error: '' })
  const preRef = React.useRef(null)
  const followRef = React.useRef(true)

  React.useEffect(() => {
    let cancelled = false
    let timer = null
    const onVisible = () => {
      if (document.visibilityState === 'hidden') return
      document.removeEventListener('visibilitychange', onVisible)
      if (!cancelled) load()
    }
    const load = async () => {
      // A hidden window reads nothing; it reads once the window shows again, finished job or not.
      if (document.visibilityState === 'hidden') {
        if (!cancelled) document.addEventListener('visibilitychange', onVisible)
        return
      }
      try {
        const read = await window.addom?.processes?.readBackgroundOutput?.(jobId)
        if (cancelled) return
        setState({
          loading: false,
          output: String(read?.output || ''),
          omittedChars: Number(read?.omittedChars || 0),
          unavailable: read?.unavailable === true,
          stopped: read?.stopped === true,
          error: read ? '' : t('backgroundJobs.outputGone', { defaultValue: 'This job is no longer available.' }),
        })
      } catch (err) {
        if (!cancelled) setState((prev) => ({ ...prev, loading: false, error: String(err?.message || err) }))
      }
      if (!cancelled && running) timer = setTimeout(load, OUTPUT_POLL_MS)
    }
    load()
    return () => {
      cancelled = true
      if (timer) clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [jobId, running, t])

  React.useLayoutEffect(() => {
    const pre = preRef.current
    if (pre && followRef.current) pre.scrollTop = pre.scrollHeight
  }, [state.output])

  const onScroll = () => {
    const pre = preRef.current
    if (pre) followRef.current = pre.scrollHeight - pre.scrollTop - pre.clientHeight <= FOLLOW_SLACK_PX
  }

  let note = ''
  if (state.loading) note = t('backgroundJobs.outputLoading', { defaultValue: 'Loading output...' })
  else if (state.error) note = state.error
  else if (state.stopped) note = t('backgroundJobs.outputStopped', { defaultValue: 'Stopped before it finished. Its output wasn’t kept.' })
  // A command row reads its tool result in the chat; one that cannot be read is no longer recorded there.
  else if (state.unavailable && !state.output && /^cmd-/.test(jobId)) note = t('backgroundJobs.outputNotRecorded', { defaultValue: 'This command’s output is no longer in the chat.' })
  else if (state.unavailable && !state.output) note = t('backgroundJobs.outputUnavailable', { defaultValue: 'Output from before ADDOM restarted is not available.' })
  else if (!state.output) note = t('backgroundJobs.outputEmpty', { defaultValue: 'No output yet.' })

  return (
    <div className="mt-2" data-background-job-output={jobId} data-text-selection-surface="job-output">
      {state.omittedChars > 0 ? (
        <p className="mb-1 text-[10px] text-text-tertiary">
          {t('backgroundJobs.outputOmitted', { defaultValue: 'Earlier output not kept ({{count}} characters).', count: state.omittedChars })}
        </p>
      ) : null}
      {note ? (
        <p className="rounded-md border border-surface-border bg-surface px-3 py-2 text-[11px] text-text-secondary">{note}</p>
      ) : (
        <div className="relative" data-ui="background-job-output-box">
        <pre
          ref={preRef}
          onScroll={onScroll}
          tabIndex={0}
          aria-label={t('backgroundJobs.outputLabel', { defaultValue: 'Command output' })}
          className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-md border border-surface-border bg-surface py-2 pl-3 pr-8 font-mono text-[11px] leading-4 text-text-primary select-text focus:outline-none"
        >
          {state.output}
        </pre>
        <CopyBlockButton
          text={state.output}
          variant="ghost"
          className="absolute right-1.5 top-1.5"
          idleLabel={t('messageActions.copy', { defaultValue: 'Copy' })}
          copiedLabel={t('messageActions.copied', { defaultValue: 'Copied' })}
          failedLabel={t('messageActions.copyFailed', { defaultValue: 'Copy failed' })}
        />
        </div>
      )}
    </div>
  )
}
