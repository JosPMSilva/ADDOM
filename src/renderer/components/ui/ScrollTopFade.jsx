import React from 'react'

/**
 * A fade at the top of a side panel's scrolling area: rows dim as they pass under the panel's
 * toolbar or summary, instead of being cut at a hard edge. Put it first inside the scroller. The scroller carries
 * `data-scroll-fade-root` so it answers the scroll-state query that shows the fade. It
 * appears over the first few pixels of scroll (the `[data-scroll-top-fade]` rule), so nothing
 * fades while the content sits at its top.
 *
 * `inset` cancels the scroller's padding so the fade meets its top edge and spans its width,
 * e.g. '-top-1 -mx-3' for 'px-3 pt-1'. `layer` places it among sticky rows: above closed ones,
 * below a header that should stay sharp while pinned.
 */
export default function ScrollTopFade({ inset = 'top-0', layer = 'z-[1]' }) {
  return (
    <div aria-hidden="true" className={`pointer-events-none sticky h-0 ${layer} ${inset}`}>
      <div className="absolute inset-x-0 top-0 h-7 bg-gradient-to-b from-surface to-transparent" data-scroll-top-fade="" />
    </div>
  )
}
