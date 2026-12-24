// Electron main for browser-page-requests-native.test.mjs: real pages that ask questions, start
// downloads and follow the mouse, driven through the browser tool. Prints one RESULT line of JSON.
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { app, BrowserWindow, nativeImage } from 'electron'

const profile = process.argv.find((arg) => arg.startsWith('--profile=')).slice('--profile='.length)
const downloads = path.join(profile, 'Downloads')
fs.mkdirSync(downloads)
app.setPath('userData', path.join(profile, 'data'))
app.setPath('downloads', downloads)
app.disableHardwareAcceleration()

const results = {}

function serve(handler) {
  const server = http.createServer(handler)
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(`http://127.0.0.1:${server.address().port}`)))
}

const page = (body) => `<!doctype html><title>Start</title><style>*{box-sizing:border-box}body{margin:0}button{width:120px;height:30px}</style>${body}`

app.whenReady().then(async () => {
  const other = await serve((_req, res) => {
    res.setHeader('content-type', 'text/html')
    res.end('<script>parent.postMessage(String(confirm("From another site?")), "*")</script>')
  })
  const site = await serve((req, res) => {
    if (req.url === '/file') {
      res.setHeader('content-disposition', 'attachment; filename="table.csv"')
      return res.end('a,b\n1,2\n')
    }
    res.setHeader('content-type', 'text/html')
    if (req.url === '/worker.js') {
      res.setHeader('content-type', 'text/javascript')
      return res.end(`oninstall = (e) => e.waitUntil(caches.open('app').then((cache) => cache.add('/app'))); onactivate = (e) => e.waitUntil(clients.claim()); onfetch = (e) => e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request)))`)
    }
    if (req.url === '/app') return res.end('<!doctype html><title>App</title><script>navigator.serviceWorker.register("/worker.js"); navigator.serviceWorker.ready.then(() => { document.title = "App ready" })</script>')
    if (req.url === '/form') return res.end(`<!doctype html><title>Form</title>
<form id="apply" action="/sent"><input name="action" aria-label="First name"><textarea name="id" aria-label="Notes"></textarea>
<select aria-label="Country"><option>Portugal</option><option>Spain</option></select>
<label id="agree"><input type="checkbox" aria-label="Agree"> I agree</label><div id="rich" contenteditable role="textbox" aria-label="Rich">-</div>
<input id="secret" type="password" aria-label="Password"><input id="card" autocomplete="billing cc-number" aria-label="Card">
<button>Send</button></form>
<form action="/other"><input id="other" aria-label="Other"></form><input id="loose" aria-label="Loose">`)
    if (req.url === '/tall') return res.end('<!doctype html><title>Tall</title><style>*{margin:0;box-sizing:border-box}main{height:3000px;border-right:4px solid #f00;background:#fff}header{position:sticky;top:0;height:40px;background:#00f}</style><header></header><main>Tall</main>')
    if (req.url === '/print') return res.end(`<!doctype html><title>Print</title><style>body{margin:0;background:#800}#sheet{display:none}@media print{body{background:#fff}#screen{display:none}#sheet{display:block}#two{break-before:page}}
@keyframes grow{to{width:400px}}.go{animation:grow 1s linear forwards}#bar{height:40px;width:0;background:#0f0}</style>
<div id="screen"><button id="print" onclick="document.title = 'printing'; print(); document.title = 'printed'">Print</button><button id="go" onclick="bar.className = 'go'">Go</button><div id="bar"></div></div><div id="sheet"><p>Sheet one</p><p id="two">Sheet two</p></div>`)
    if (req.url === '/next') return res.end('<!doctype html><title>Next</title><p>Next page</p>')
    if (req.url === '/editing') return res.end(page('<button id="edit" onclick="onbeforeunload = (e) => e.preventDefault(); document.title = \'edited\'">Edit</button><button id="other" onclick="document.title = \'other\'">Other</button><a id="link" href="/next">Next</a>'))
    if (req.url === '/asks-first') return res.end(page('<script>document.title = "first:" + confirm("Before anything?")</script>'))
    if (req.url === '/framed') return res.end(page(`<script>onmessage = (e) => { document.title = "frame:" + e.data }</script><iframe src="${other}"></iframe>`))
    res.end(page(`
      <button id="delete" onclick="document.title = 'deleted:' + confirm('Delete this item?')">Delete</button>
      <button id="name" onclick="document.title = 'named:' + prompt('Your name?', 'Ana')">Name</button>
      <button id="export" onclick="const a = document.createElement('a'); a.href = window.URL.createObjectURL(new Blob(['{}'])); a.download = 'export.json'; a.click()">Export</button>
      <button id="twice" ondblclick="document.title = 'double'">Twice</button>
      <button id="menu" oncontextmenu="event.preventDefault(); document.title = 'menu:' + event.button">Menu</button>
      <input id="slider" type="range" min="0" max="100" value="0" aria-label="Hour" style="position:absolute;left:100px;top:200px;width:400px;margin:0" oninput="document.title = 'slider:' + this.value">
      <canvas id="map" width="300" height="100" style="position:absolute;left:100px;top:300px" onclick="document.title = 'map:' + event.offsetX + ',' + event.offsetY"></canvas>
      <div id="card" draggable="true" style="position:absolute;left:100px;top:450px;width:80px;height:40px;background:#ccc" ondragstart="event.dataTransfer.setData('text', 'card')">Card</div>
      <div id="column" style="position:absolute;left:400px;top:450px;width:120px;height:80px;background:#eee" ondragover="event.preventDefault()" ondrop="event.preventDefault(); document.title = 'dropped:' + event.dataTransfer.getData('text')">Column</div>`))
  })

  const tools = new URL('../../../src/main/tools/', import.meta.url)
  const tool = await import(new URL('browser-tool.mjs', tools))
  const { createNativeBrowserHost } = await import(new URL('browser-native-host.mjs', tools))
  const { answerBrowserPreviewRequest, browserPreviewRequestsState } = await import(new URL('browser-preview-requests.mjs', tools))
  const { endBrowserEmulation } = await import(new URL('browser-emulation.mjs', tools))
  // Kept site data has long paths, which Windows refuses in a deep temporary folder; nothing here needs it on disk.
  const { updateBrowserUserSettings } = await import(new URL('browser-user-settings.mjs', tools))
  updateBrowserUserSettings({ keepCookies: 'session' })
  const window = new BrowserWindow({ show: false, width: 1200, height: 800 })
  tool.registerNativeBrowserHost((options) => createNativeBrowserHost({ window, ...options }))
  const options = { threadId: 'requests' }
  const act = async (action, input = {}) => {
    const started = Date.now()
    try {
      return { text: String(await tool.browserAction(profile, { action, ...input }, options)), ms: Date.now() - started }
    } catch (error) {
      return { error: String(error.message), ms: Date.now() - started }
    }
  }
  const session = () => tool.getBrowserToolSession(options)
  const title = async () => await session().page.title()
  // Every name that ever appears in the user's folder, however briefly.
  const seen = new Set()
  fs.watch(downloads, (_event, name) => seen.add(String(name)))
  const files = () => fs.readdirSync(downloads).sort()
  const waiting = () => browserPreviewRequestsState(session())

  try {
    await act('set_viewport', { width: 1000, height: 700 })
    results.open = await act('navigate', { url: site })

    results.confirm = await act('click', { selector: '#delete' })
    results.confirmState = waiting().question
    results.blocked = await act('read_text')
    results.blockedApproval = await tool.resolveBrowserActionApprovalContext({ action: 'click', selector: '#name' }, options).then(() => 'resolved', (error) => error.message)
    results.answerApproval = await tool.resolveBrowserActionApprovalContext({ action: 'answer_dialog', accept: true }, options)
    results.answered = await act('answer_dialog', { accept: true })
    results.confirmTitle = await title()
    results.nothingWaits = await act('answer_dialog', { accept: true })
    await act('click', { selector: '#delete' })
    await act('answer_dialog', { accept: false })
    results.cancelTitle = await title()

    await act('click', { selector: '#name' })
    await act('answer_dialog', { accept: true, text: 'José' })
    results.promptTitle = await title()

    await act('click', { selector: '#delete' })
    answerBrowserPreviewRequest(session(), { action: 'accept', requestId: waiting().question.id })
    results.userTitle = await title()
    results.userNotice = await act('get_page_info')

    results.framed = await act('navigate', { url: `${site}/framed` })
    await new Promise((resolve) => setTimeout(resolve, 300))
    results.frameTitle = await title()

    results.asksFirst = await act('navigate', { url: `${site}/asks-first` })
    await act('answer_dialog', { accept: true })
    results.firstTitle = await title()

    await act('navigate', { url: site })
    results.download = await act('click', { selector: '#export' })
    results.heldFiles = files()
    results.downloadApproval = await tool.resolveBrowserActionApprovalContext({ action: 'answer_download', accept: true }, options)
    results.saved = await act('answer_download', { accept: true })
    results.savedFiles = files()
    await act('click', { selector: '#export' })
    await act('answer_download', { accept: true })
    results.secondFiles = files()
    await act('click', { selector: '#export' })
    results.dropped = await act('answer_download', { accept: false })
    results.droppedFiles = files()
    results.savedContent = fs.readFileSync(path.join(downloads, 'export.json'), 'utf8')
    results.fileAddress = await act('navigate', { url: `${site}/file` })
    answerBrowserPreviewRequest(session(), { action: 'accept', requestId: waiting().downloads.find((entry) => entry.state === 'waiting').id })
    await session().native.requests.until(() => waiting().downloads.every((entry) => entry.state === 'saved'), 5000)
    results.userFiles = files()
    await new Promise((resolve) => setTimeout(resolve, 300))
    results.seenFiles = [...seen].sort()
    results.held = fs.readdirSync(path.join(profile, 'data', 'browser-downloads'))

    await act('navigate', { url: site })
    results.double = await act('double_click', { selector: '#twice' })
    results.doubleTitle = await title()
    results.right = await act('right_click', { selector: '#menu' })
    results.rightTitle = await title()
    results.drag = await act('drag', { x: 104, y: 208, to_x: 300, to_y: 208 })
    results.dragTitle = await title()
    results.pointApproval = await tool.resolveBrowserActionApprovalContext({ action: 'click', x: 150, y: 340 }, options)
    results.point = await act('click', { x: 150, y: 340 })
    results.pointTitle = await title()
    results.drop = await act('drag', { selector: '#card', to_selector: '#column' })
    results.dropTitle = await title()
    results.outside = await act('click', { x: 5000, y: 10 })

    const edit = async () => { await act('navigate', { url: `${site}/editing` }); return await act('click', { selector: '#edit' }) }
    results.edit = await edit()
    results.leaveLink = await act('click', { selector: '#link' })
    results.leaveState = waiting().question
    results.stay = await act('answer_dialog', { accept: false })
    results.stayClick = await act('click', { selector: '#other' })
    results.stayTitle = await title()
    await act('click', { selector: '#link' })
    results.leave = await act('answer_dialog', { accept: true })
    results.leaveWait = await act('wait_for', { selector: 'p' })
    results.leaveTitle = await title()
    await edit()
    results.leaveAddress = await act('navigate', { url: `${site}/next` })
    results.leaveAddressAnswer = await act('answer_dialog', { accept: true })
    results.leaveAgain = await act('navigate', { url: `${site}/next` })
    results.leaveAgainTitle = await title()
    results.afterLeave = waiting().question

    await act('navigate', { url: `${site}/next` })
    const conditions = async () => await session().page.evaluate(async (url) => [matchMedia('(prefers-color-scheme: dark)').matches, navigator.onLine, await fetch(url).then(() => 'reached', () => 'failed')], `${site}/next`)
    await act('navigate', { url: `${site}/form` })
    results.forms = {}
    for (const [name, input] of Object.entries({
      name: { action: 'type', selector: '[name=action]', text: 'Ana' }, notes: { action: 'type', selector: 'textarea', text: 'Hi' },
      country: { action: 'select_option', selector: 'select', label: 'Spain' }, box: { action: 'click', selector: '[type=checkbox]' },
      rich: { action: 'type', selector: '#rich', text: 'Hi' }, boxLabel: { action: 'click', selector: '#agree' }, password: { action: 'type', selector: '#secret', text: 'x' },
      card: { action: 'type', selector: '#card', text: '1' }, send: { action: 'click', selector: 'button' },
      enter: { action: 'press', selector: '[name=action]', key: 'Enter' }, other: { action: 'type', selector: '#other', text: 'x' },
      loose: { action: 'type', selector: '#loose', text: 'x' },
    })) results.forms[name] = (await tool.resolveBrowserActionApprovalContext(input, options)).form || ''

    await act('navigate', { url: `${site}/print` })
    results.printAsked = await act('click', { selector: '#print' })
    results.printTitle = await title()
    const sheet = await tool.browserAction(profile, { action: 'screenshot', print: 'A4', print_page: 2 }, options)
    const { width: sheetWidth, height: sheetHeight } = nativeImage.createFromPath(sheet.filepath).getSize()
    results.sheet = { text: sheet.result, ratio: sheetHeight / sheetWidth, corner: [...nativeImage.createFromPath(sheet.filepath).toBitmap().subarray(0, 3)].map((value) => value > 127) }
    results.sheetPast = await act('screenshot', { print: 'A4', print_page: 3 })
    const timed = await tool.browserAction(profile, { action: 'click', selector: '#go', capture_after_ms: 400 }, options)
    const picture = nativeImage.createFromPath(timed.filepath)
    const pixels = picture.toBitmap()
    const row = Math.round(picture.getSize().height * 0.075) * picture.getSize().width
    let green = 0
    for (let x = 0; x < picture.getSize().width; x += 1) if (pixels[(row + x) * 4 + 1] > 200 && pixels[(row + x) * 4] < 60) green += 1
    results.timed = { text: timed.result, share: green / picture.getSize().width }

    await act('navigate', { url: `${site}/tall` })
    await session().page.evaluate(() => window.scrollTo(0, 900))
    for (const [name, input] of [['tallElement', { selector: 'main' }], ['tallPage', { full_page: true }]]) {
      const shot = await tool.browserAction(profile, { action: 'screenshot', ...input }, options)
      const image = nativeImage.createFromPath(shot.filepath)
      const { width } = image.getSize()
      const edge = (300 * width + width - 2) * 4
      results[name] = [...image.toBitmap().subarray(edge, edge + 3)].map((value) => value > 127)
    }
    const whole = nativeImage.createFromPath((await tool.browserAction(profile, { action: 'screenshot', full_page: true }, options)).filepath)
    results.tallHeader = [...whole.toBitmap().subarray((10 * whole.getSize().width + 10) * 4, (10 * whole.getSize().width + 10) * 4 + 3)].map((value) => value > 127)
    results.tallScroll = await session().page.evaluate(() => Math.round(window.scrollY))
    results.tallScrollbar = await session().page.evaluate(() => document.documentElement.getAttributeNames())

    await act('navigate', { url: `${site}/app` })
    await session().page.waitForFunction(() => document.title === 'App ready', null, { timeout: 10_000 }).catch(() => {})
    results.appReady = await title()
    await act('emulate', { offline: true })
    results.offlineApp = await act('navigate', { url: `${site}/app` })
    results.offlineOther = await act('navigate', { url: `${site}/next` })
    await act('emulate', { offline: false })
    await act('navigate', { url: `${site}/next` })
    results.emulateNone = await act('emulate')
    results.emulateLight = await act('emulate', { color_scheme: 'light' })
    results.light = await conditions()
    results.emulate = await act('emulate', { color_scheme: 'dark', offline: true })
    results.dark = await conditions()
    await endBrowserEmulation(session())
    await act('emulate', { color_scheme: 'light' })
    results.online = await conditions()

    fs.writeFileSync(path.join(profile, 'form.pdf'), '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 300]>>endobj\ntrailer<</Root 1 0 R>>')
    results.pdf = await act('open_file', { path: 'form.pdf' })
    results.pdfDownloads = waiting().downloads.filter((entry) => entry.state === 'waiting').length

    await act('new_tab')
    await act('navigate', { url: site })
    await act('click', { selector: '#delete' })
    results.closeAsking = await act('close_tab')
    results.afterClose = await act('get_page_info')
    await act('click', { selector: '#delete' })
    results.closeBrowser = await act('close')
  } catch (error) {
    results.error = String(error?.stack || error)
  }
  process.stdout.write(`\nRESULT ${JSON.stringify(results)}\n`, () => app.exit(0))
})
