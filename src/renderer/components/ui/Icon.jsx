import React from 'react'
import { ICON_STROKE_WIDTH, LINE_ICON_PATHS, resolveLineIcon } from './icon-registry.mjs'

/**
 * One icon component for the whole app: every name in icon-registry.mjs draws as a
 * line SVG in a 1em box at the shared stroke weight.
 */
export default function Icon({
    name,
    size,
    className = '',
    style,
    ...props
}) {
    const iconName = String(name || '').trim()
    if (!iconName) return null

    const sized = size == null
        ? style
        : {
            fontSize: typeof size === 'number' ? `${size}px` : size,
            lineHeight: 1,
            ...style,
        }

    const lineIcon = resolveLineIcon(iconName)
    if (!lineIcon) return null
    return (
        <svg
            viewBox="0 0 24 24"
            width="1em"
            height="1em"
            fill="none"
            stroke="currentColor"
            strokeWidth={ICON_STROKE_WIDTH}
            strokeLinecap="round"
            strokeLinejoin="round"
            className={['addom-line-icon', className].filter(Boolean).join(' ')}
            data-icon={iconName}
            aria-hidden="true"
            focusable="false"
            style={{ display: 'inline-block', flexShrink: 0, verticalAlign: '-0.125em', ...sized }}
            dangerouslySetInnerHTML={{ __html: LINE_ICON_PATHS[lineIcon] }}
            {...props}
        />
    )
}
