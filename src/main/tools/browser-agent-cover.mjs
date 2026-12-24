import { ADDOM_MARK_VIEWBOX, buildAddomDuskSvgMarkup } from '../../common/ui/addom-mark.mjs'
import { DEFAULT_THEME_COLORS } from '../../common/ui/theme-color-contract.mjs'

// The height of the top bar of Chromium's PDF viewer, in the page's own pixels.
const PDF_BAR_HEIGHT = 56
const COLOR = /^(?:#[0-9a-f]{3,8}|(?:rgb|rgba|hsl|hsla|oklch|oklab|color)\([\w\s.,%/+-]*\))$/i
const DUSK = '#d9847a, #ffc2a3 22%, #cf91a1 46%, #866080 70%, #a287ac 86%, #d9847a'

const escapeHtml = (value) => String(value || '').replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`)
const color = (value, fallback) => (COLOR.test(String(value || '').trim()) ? String(value).trim() : fallback)

/** The look the panel sends, reduced to what the cover draws. */
export function agentCoverLook(value = {}) {
  const zoom = Number(value?.zoom)
  return {
    message: String(value?.message || '').slice(0, 200),
    stop: String(value?.stop || '').slice(0, 60),
    zoom: zoom >= 0.25 && zoom <= 5 ? zoom : 1,
    surface: color(value?.colors?.surface, DEFAULT_THEME_COLORS.surfacePanel),
    text: color(value?.colors?.text, DEFAULT_THEME_COLORS.textPrimary),
    border: color(value?.colors?.border, DEFAULT_THEME_COLORS.borderStrong),
    hover: color(value?.colors?.hover, DEFAULT_THEME_COLORS.borderStrong),
  }
}

/** `barHeight` above 0 draws the message as a bar of that height over the PDF viewer's own; otherwise it floats. */
export function agentCoverHtml(look, barHeight = 0) {
  return `<!doctype html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
<title>${escapeHtml(look.message)}</title><style>
*{box-sizing:border-box}
html,body{margin:0;height:100%;overflow:hidden;background:transparent;cursor:default;user-select:none;
font:500 13px/1.2 'Segoe UI Variable Text','Segoe UI',system-ui,sans-serif;color:${look.text}}
.glow,.edge{position:fixed;inset:0;pointer-events:none}
.glow{box-shadow:inset 0 0 14px 1px rgb(217 132 122/.55),inset 0 0 44px 4px rgb(207 145 161/.34),inset 0 0 96px 10px rgb(134 96 128/.24);
animation:breathe 2.8s ease-in-out infinite alternate}
.edge{padding:2px;background:linear-gradient(115deg,${DUSK});
mask:linear-gradient(#000 0 0) content-box exclude,linear-gradient(#000 0 0)}
.note{position:fixed;display:flex;align-items:center;gap:10px;background:${look.surface};border:1px solid ${look.border}}
.pill{top:14px;left:50%;max-width:calc(100% - 28px);height:40px;padding:0 6px 0 14px;border-radius:20px;translate:-50% 0;
box-shadow:0 8px 28px rgb(0 0 0/.28),0 0 26px rgb(207 145 161/.28);animation:arrive .24s cubic-bezier(.2,.8,.2,1)}
.bar{top:0;left:0;right:0;height:${Math.round(barHeight / look.zoom)}px;justify-content:center;border-width:0 0 1px;padding:0 12px;animation:appear .18s ease-out}
svg{flex:none;width:21px;height:16px}
span{overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
button{flex:none;display:flex;align-items:center;gap:7px;height:28px;margin-left:4px;padding:0 12px;border:1px solid ${look.border};border-radius:14px;
background:transparent;color:inherit;font:inherit;cursor:default}
button:hover{background:${look.hover}}
button:focus-visible{outline:2px solid #cf91a1;outline-offset:1px}
i{width:8px;height:8px;border-radius:2px;background:currentColor}
.note.nudge{animation:nudge .32s ease-out}
@keyframes breathe{from{opacity:.5}to{opacity:1}}
@keyframes arrive{from{opacity:0;transform:translateY(-10px) scale(.97)}}
@keyframes appear{from{opacity:0}}
@keyframes nudge{40%{transform:scale(1.045)}}
@media (prefers-reduced-motion:reduce){*{animation:none!important}}
</style></head><body style="zoom:${look.zoom}"><div class="glow"></div><div class="edge"></div>
<div class="note ${barHeight > 0 ? 'bar' : 'pill'}"><svg viewBox="${ADDOM_MARK_VIEWBOX}" aria-hidden="true">${buildAddomDuskSvgMarkup()}</svg>
<span role="status">${escapeHtml(look.message)}</span><button type="button"><i></i>${escapeHtml(look.stop)}</button></div>
<script>
const note=document.querySelector('.note');
document.querySelector('button').onclick=()=>open('about:blank');
// A click on the page says why nothing happened.
addEventListener('mousedown',(event)=>{if(event.target.closest('.note'))return;note.classList.remove('nudge');void note.offsetWidth;note.classList.add('nudge')});
</script></body></html>`
}

/**
 * A see-through view over the shown page while the agent works in it. It takes the user's clicks,
 * scrolling and keys; the agent's reach the page below, which it still sees without the cover.
 */
export function createAgentCover({ window, onStop = () => {}, onInput = () => {}, createView } = {}) {
  let view = null
  let drawn = ''
  const alive = () => Boolean(view) && !view.webContents.isDestroyed()

  function open() {
    view = createView({ webPreferences: { partition: 'addom-agent-cover', sandbox: true, contextIsolation: true, nodeIntegration: false, devTools: false, spellcheck: false } })
    view.setBackgroundColor('#00000000')
    const { webContents } = view
    // Its only link out is the Stop button's.
    webContents.setWindowOpenHandler(() => { onStop(); return { action: 'deny' } })
    webContents.on('will-navigate', (event) => event.preventDefault())
    webContents.on('before-input-event', onInput)
  }

  return {
    show({ x, y, width, height }, look, { pdf = false, scale = 1 } = {}) {
      if (window.isDestroyed()) return
      if (!alive()) { open(); drawn = '' }
      const html = agentCoverHtml(look, pdf ? PDF_BAR_HEIGHT * scale : 0)
      if (html !== drawn) {
        drawn = html
        void view.webContents.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`).catch(() => {})
      }
      view.setBounds({ x, y, width: Math.max(1, width), height: Math.max(1, height) })
      // Adding it again brings it above a page that was placed after it.
      window.contentView.addChildView(view)
    },
    hide() {
      if (view && !window.isDestroyed()) window.contentView.removeChildView(view)
    },
    focus() { if (alive()) view.webContents.focus() },
    dispose() {
      if (!view) return
      if (!window.isDestroyed()) window.contentView.removeChildView(view)
      if (alive()) view.webContents.close()
      view = null
    },
  }
}
