import { app, BrowserWindow, protocol } from 'electron'
import fs from 'node:fs/promises'
import path from 'node:path'
import { createAttachmentPreviewResponse } from '../../../src/main/attachments/attachment-preview-response.mjs'
import { registerPrivilegedSchemes } from '../../../src/main/main-protocol-registration.mjs'
import { installContentSecurityPolicy } from '../../../src/main/app-content-security-policy.mjs'

const root = process.argv.find((arg) => arg.startsWith('--fixture='))?.slice('--fixture='.length)
app.setPath('userData', path.join(root, 'profile'))
registerPrivilegedSchemes({ protocol, rendererAppScheme: 'addom-app', attachmentPreviewScheme: 'addom-attachment' })
let window
let stage = 'ready'
const watchdog = setTimeout(() => { console.error('Video fixture timed out at ' + stage); app.exit(1) }, 25_000)
app.whenReady().then(async () => {
  protocol.handle('addom-app', async () => new Response(await fs.readFile(path.join(root, 'index.html')), { headers: { 'Content-Type': 'text/html' } }))
  const requests = []
  protocol.handle('addom-attachment', async (request) => {
    requests.push(request.headers.get('range'))
    return createAttachmentPreviewResponse({ ok: true, absolutePath: path.join(root, 'clip.webm'), mediaType: 'video/webm' }, request)
  })
  installContentSecurityPolicy({ defaultSession: (await import('electron')).session.defaultSession })
  window = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } })
  await window.loadURL('about:blank')
  stage = 'recording'
  // Make a tiny real video locally; the test needs neither network access nor a binary fixture.
  const base64 = await window.webContents.executeJavaScript(`(async () => {
    const canvas = document.createElement('canvas'); canvas.width = 32; canvas.height = 32
    const context = canvas.getContext('2d'); context.fillRect(0, 0, 32, 32)
    const stream = canvas.captureStream(10)
    const recorder = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp8' })
    const chunks = []; recorder.ondataavailable = (event) => chunks.push(event.data)
    const done = new Promise((resolve) => { recorder.onstop = resolve })
    recorder.start()
    let frame = 0
    const drawing = setInterval(() => { context.fillStyle = frame++ % 2 ? 'red' : 'blue'; context.fillRect(0, 0, 32, 32) }, 50)
    await new Promise((resolve) => setTimeout(resolve, 600)); clearInterval(drawing); recorder.stop(); await done
    stream.getTracks().forEach((track) => track.stop())
    const bytes = new Uint8Array(await new Blob(chunks).arrayBuffer())
    return btoa(String.fromCharCode(...bytes))
  })()`)
  await fs.writeFile(path.join(root, 'clip.webm'), Buffer.from(base64, 'base64'))
  stage = 'loading'
  await window.loadURL('addom-app://renderer/')
  stage = 'playback'
  const playback = await window.webContents.executeJavaScript(`(async () => {
    const video = document.querySelector('video')
    await Promise.race([
      new Promise((resolve, reject) => { video.onloadeddata = resolve; video.onerror = () => reject(new Error('video error ' + video.error?.code)); if (video.readyState >= 2) resolve() }),
      new Promise((_, reject) => setTimeout(() => reject(new Error('video load timeout')), 10000)),
    ])
    await video.play(); await new Promise((resolve) => setTimeout(resolve, 150)); video.pause()
    const played = video.currentTime
    const seeked = new Promise((resolve) => video.addEventListener('seeked', resolve, { once: true }))
    video.currentTime = 0.25
    await seeked
    return { played, seeked: video.currentTime, width: video.videoWidth, controls: video.controls }
  })()`)
  await window.loadURL('addom-app://renderer/')
  stage = 'reload'
  const restored = await window.webContents.executeJavaScript(`(async () => {
    const video = document.querySelector('video')
    if (video.readyState < 1) await new Promise((resolve, reject) => { video.onloadedmetadata = resolve; video.onerror = reject })
    return video.videoWidth
  })()`)
  console.log('RESULT ' + JSON.stringify({ playback, restored, requests }))
  clearTimeout(watchdog)
  window.destroy()
  app.exit(0)
}).catch((error) => {
  console.error(error)
  window?.destroy()
  app.exit(1)
})
