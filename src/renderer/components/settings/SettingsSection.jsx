import React from 'react'
import { SettingsSectionHeaderContext } from './settings-section-context.mjs'

export default function SettingsSection({ title = '', description = '', children }) {
  const showHeader = React.useContext(SettingsSectionHeaderContext) !== false
  // Inside a settings group the group draws the heading; the rows join the group's list.
  if (!showHeader) return <section className="contents">{children}</section>
  return (
    <section className="flex flex-col gap-2">
      {(title || description) && (
        <div className="flex flex-col gap-1">
          {title && <h3 className="flex items-center gap-2 font-display text-[13px] font-semibold tracking-normal text-text-primary">{title}</h3>}
          {description && <p className="text-[12px] leading-[1.125rem] text-text-secondary">{description}</p>}
        </div>
      )}
      {children}
    </section>
  )
}
