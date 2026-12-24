import {
  resolveThemePalette,
} from '../common/ui/theme-color-contract.mjs'
import {
  ADDOM_MARK_CENTERLINE,
  ADDOM_MARK_PATH,
  ADDOM_MARK_VIEWBOX,
  buildAddomDuskSvgMarkup,
} from '../common/ui/addom-mark.mjs'

function rgba(channelValue, alpha) {
  return `rgba(${String(channelValue).trim().replaceAll(' ', ', ')}, ${alpha})`
}

export function buildStartupSplashHtml({ resolvedAppearance = 'dark', palette = null } = {}) {
  const { colors, channels } = palette || resolveThemePalette(resolvedAppearance)
  const splashBackground = colors.surface
  const markBase = rgba(channels.accent, resolvedAppearance === 'light' ? 0.22 : 0.16)
  return `<!DOCTYPE html>
  <html lang="en">
    <head>
      <meta charset="UTF-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1.0" />
      <title>ADDOM</title>
      <style>
        *, *::before, *::after {
          box-sizing: border-box;
        }
        html, body {
          margin: 0;
          width: 100%;
          height: 100%;
          overflow: hidden;
          background: ${splashBackground};
          color: ${colors.textPrimary};
          font-family: "Geist Sans", Inter, "Segoe UI", sans-serif;
        }
        body {
          display: flex;
          align-items: center;
          justify-content: center;
          position: relative;
          border: 1px solid ${colors.surfaceBorder};
        }
        .inner {
          position: relative;
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 16px;
          padding: 32px;
          text-align: center;
          user-select: none;
        }
        .logo {
          width: 78px;
          height: auto;
          display: block;
        }
        .spine-pulse {
          stroke-dasharray: 42 158;
          stroke-dashoffset: 100;
          animation: spinePulse 1.75s cubic-bezier(0.4, 0, 0.2, 1) infinite;
        }
        .label {
          font-size: 13px;
          line-height: 1.5;
          letter-spacing: -0.01em;
          color: ${rgba(channels.textSecondary, 0.85)};
        }
        @keyframes spinePulse {
          0% { stroke-dashoffset: 100; opacity: 0.2; }
          15% { opacity: 1; }
          75% { opacity: 0.95; }
          100% { stroke-dashoffset: -100; opacity: 0.15; }
        }
        @media (prefers-reduced-motion: reduce) {
          .spine-pulse {
            stroke-dasharray: none;
            stroke-dashoffset: 0;
            animation: none;
            opacity: 0.78;
          }
        }
      </style>
    </head>
    <body>
      <div class="inner" aria-hidden="true">
        <svg class="logo" viewBox="${ADDOM_MARK_VIEWBOX}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="ADDOM">
          <defs>
            <mask id="splash-spine-mask">
              <rect width="920" height="620" fill="black" />
              <path
                d="${ADDOM_MARK_CENTERLINE}"
                pathLength="100"
                fill="none"
                stroke="white"
                stroke-width="126"
                stroke-linecap="round"
                stroke-linejoin="round"
                class="spine-pulse"
              />
            </mask>
          </defs>
          <path fill="${markBase}" d="${ADDOM_MARK_PATH}" />
          <g mask="url(#splash-spine-mask)">
            ${buildAddomDuskSvgMarkup({ idPrefix: 'splash-dusk' })}
          </g>
        </svg>
        <div class="label">Preparing your workspace…</div>
      </div>
    </body>
  </html>`
}
