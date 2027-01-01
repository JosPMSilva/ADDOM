import React from 'react'
import { runLabel } from './automation-text.mjs'

export default function RunStatus({ run, fresh, t }) {
  const { text, tone } = runLabel(run, t)
  const color = run.status === 'running' ? 'text-accent' : !fresh ? 'text-text-secondary' : run.status === 'missed' ? 'text-warning-soft' : tone
  return <span className={color}>{text}</span>
}
