// The mockup a model writes in an `addom-mockup` fence is untrusted HTML. It runs only in a locked
// frame of its own (src/main/chat-mockup-protocol.mjs) or as a page in the app's browser.
export const MOCKUP_FENCE_LANGUAGE = 'addom-mockup'
export const MOCKUP_SCHEME = 'addom-mockup'
export const MAX_MOCKUP_CHARS = 400_000
// The project's own files in one mockup, together. As data: addresses they grow by a third.
export const MAX_MOCKUP_FILES_BYTES = 24 * 1024 * 1024
export const MAX_MOCKUP_DOCUMENT_CHARS = MAX_MOCKUP_CHARS + 4096 + Math.ceil(MAX_MOCKUP_FILES_BYTES * 1.4)

/** Finds the files a mockup names: project:src/logo.svg, or attachment:att_… for an image in its chat. */
export const mockupFileReferences = () => /\bproject:([^\s"'`()<>,?#\\]+\.(?:png|jpe?g|webp|gif|avif|svg|ico|woff2?|ttf|otf))\b|\battachment:(att_[\w-]+)/gi

/**
 * Gives each large data: picture or font in a mockup a short address instead, from `place(type, base64)`.
 * A style rule with a variable in it is dropped once it passes 2 MB, so a long address can lose its picture.
 * The chat's frame runs this function from its text: it may use nothing from outside.
 */
export function shortenMockupData(text, place) {
  const start = /data:((?:image|font)\/[\w.+-]+);base64,/g
  const end = /[^\w+/%=]/g
  const placed = new Map()
  let out = ''
  let from = 0
  for (let match = start.exec(text); match; match = start.exec(text)) {
    end.lastIndex = start.lastIndex
    const stop = end.exec(text)?.index ?? text.length
    if (stop - start.lastIndex >= 100000) {
      const whole = text.slice(match.index, stop)
      if (!placed.has(whole)) placed.set(whole, place(match[1], decodeURIComponent(text.slice(start.lastIndex, stop))) || whole)
      out += text.slice(from, match.index) + placed.get(whole)
      from = stop
    }
    start.lastIndex = stop
  }
  return out + text.slice(from)
}

// Wider than this, a mockup needs more room than the chat column has.
const MAX_CHAT_MOCKUP_WIDTH = 760
const MAX_PAGE_WIDTH = 1920

export function isMockupLanguage(language = '') {
  return String(language || '').trim().toLowerCase() === MOCKUP_FENCE_LANGUAGE
}

function decodeText(value = '') {
  return value.replace(/<[^>]*>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ').trim().slice(0, 120)
}

/** The mockup's title, and whether it is a page: one whose viewport tag asks for more than the chat's width. */
export function readMockup(source = '') {
  const html = String(source || '').trim()
  const viewport = /<meta\b[^>]*\bname\s*=\s*["']?viewport\b[^>]*>/i.exec(html)?.[0] || ''
  const width = Number(/width\s*=\s*(\d+)/i.exec(viewport.replace(/name\s*=\s*["']?viewport["']?/i, ''))?.[1] || 0)
  return {
    html,
    title: decodeText(/<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] || ''),
    page: width > MAX_CHAT_MOCKUP_WIDTH,
    pageWidth: Math.min(width, MAX_PAGE_WIDTH),
    empty: !html,
    tooLong: html.length > MAX_MOCKUP_CHARS,
  }
}

const THEME_NAMES = ['bg', 'surface', 'border', 'text', 'text-muted', 'accent', 'on-accent', 'font', 'font-mono']

export function mockupThemeCss(theme = {}) {
  const values = theme.values || {}
  const safe = (value) => String(value || '').replace(/[<>{};]/g, '')
  const vars = THEME_NAMES.filter((name) => values[name]).map((name) => `--${name}:${safe(values[name])}`).join(';')
  return `:root{color-scheme:${theme.dark ? 'dark' : 'light'};${vars}}`
}

// Reports the height it needs, answers the app's checks that it still runs, and follows theme changes.
// Content that grew only because its frame did (100vh) asks for no more, or the two would chase each other.
// While the app starts, a frame can load before it has a size; nothing is measured until it does.
const FRAME_SCRIPT = `(()=>{let sent=0,over=0,base=0,view=0;const size=()=>{const b=document.body;if(!b||!innerWidth)return;const s=getComputedStyle(b),d=document.documentElement;
const own=Math.max(b.scrollHeight,b.getBoundingClientRect().height)+(parseFloat(s.marginTop)||0)+(parseFloat(s.marginBottom)||0);
if(d.scrollHeight>innerHeight){over=d.scrollHeight;base=own}else if(own!==base)over=0;const h=Math.ceil(Math.max(own,over));
const grew=view?innerHeight-view:0;view=innerHeight;if(h!==sent){const chasing=grew>0&&h>sent&&h-sent>=grew-1;sent=h;if(!chasing)parent.postMessage({mockup:'size',height:h},'*')}};
addEventListener('message',(e)=>{if(e.source!==parent||!e.data)return;if(e.data.mockup==='ping')parent.postMessage({mockup:'pong'},'*');
if(e.data.mockup==='theme')document.getElementById('addom-theme').textContent=e.data.css});
addEventListener('DOMContentLoaded',()=>{new ResizeObserver(size).observe(document.body);let soon=0;
new MutationObserver(()=>{soon||=setTimeout(()=>{soon=0;size();dispatchEvent(new Event('mockup-change'))},50)}).observe(document.body,{subtree:true,childList:true,characterData:true,attributes:true});size()});addEventListener('load',size);addEventListener('resize',size)})()`

// Finds the width a small mockup really draws in, so its card can be that wide. It measures once, and
// asks for the full width back if the narrower one squeezes the design or something outgrows it.
const FIT_SCRIPT = `(()=>{const root=document.documentElement;let fit=null,full=false;const post=(width)=>parent.postMessage({mockup:'width',width},'*');
const drawn=(e,page)=>{if(/^(img|svg|canvas|video|input|button|select|textarea|hr|meter|progress)$/i.test(e.tagName))return true;const s=getComputedStyle(e),c=s.backgroundColor;
return (c!=='rgba(0, 0, 0, 0)'&&c!==page)||s.backgroundImage!=='none'||s.boxShadow!=='none'||['Top','Right','Bottom','Left'].some((k)=>parseFloat(s['border'+k+'Width'])>0)};
const ink=()=>{const page=getComputedStyle(document.body).backgroundColor,r={l:1e9,r:-1e9};const add=(b,e)=>{if(!b.width||!b.height)return;if(b.left<r.l){r.l=b.left;r.le=e}if(b.right>r.r){r.r=b.right;r.re=e}};
const walk=document.createTreeWalker(document.body,5);for(let n=walk.nextNode(),i=0;n&&i<4000;n=walk.nextNode(),i++){const e=n.nodeType===3?n.parentElement:n;
if(e.closest('script,style,template')||getComputedStyle(e).visibility==='hidden')continue;
if(n.nodeType===3){if(n.data.trim()){const t=document.createRange();t.selectNodeContents(n);add(t.getBoundingClientRect(),e)}}else if(drawn(e,page))add(e.getBoundingClientRect(),e.parentElement)}return r};
const pads=(e,k)=>{let n=0;for(;e&&e!==root;e=e.parentElement)n+=parseFloat(getComputedStyle(e)['padding'+k])||0;return n};
const tall=()=>document.body.getBoundingClientRect().height;
const check=()=>{if(full)return;const i=fit&&root.clientWidth<fit.from-1?ink():null;
if(root.scrollWidth>root.clientWidth+1||(i&&!fit.ok&&(i.r-i.l<fit.ink-1||tall()>fit.tall+1))){full=true;post(0)}else if(i)fit.ok=true};
const start=()=>{if(!innerWidth)return addEventListener('resize',start,{once:true});const from=root.clientWidth,i=ink();if(i.r<i.l||root.scrollWidth>from+1)return check();
const left=pads(i.le,'Left'),width=Math.ceil(i.r-i.l+(i.l<left+40?i.l:left)+pads(i.re,'Right'))+1;
if(width<from-24){fit={from,ink:i.r-i.l,tall:tall()};post(width)}
new ResizeObserver(check).observe(document.body);addEventListener('mockup-change',check);for(const ms of [60,250,1000])setTimeout(check,ms)};addEventListener('load',start)})()`

/** The whole document for a mockup, with the app's colours and fonts to use. A page reaches the edges. `framed` adds the chat frame's script. */
export function buildMockupDocument(source = '', { theme = {}, framed = false } = {}) {
  return `<!doctype html><meta charset="utf-8"><style id="addom-theme">${mockupThemeCss(theme)}</style>`
    + `<style>*{box-sizing:border-box}html{scrollbar-width:thin}body{margin:0;padding:${readMockup(source).page ? 0 : 16}px;background:var(--bg);color:var(--text);font:14px/1.5 var(--font),system-ui,sans-serif}</style>`
    + (framed ? `<script>${FRAME_SCRIPT}</script><script>${FIT_SCRIPT}</script>` : '') + String(source || '')
}
