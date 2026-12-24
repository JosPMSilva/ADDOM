// Runs in every frame of the in-app browser's pages, before the page's own scripts, in frames
// of their own process too (a sandboxed frame often is one, where no page script setup reaches).
// A frame of a page opened from files loses WebRTC: a peer connection reaches STUN and TURN
// servers outside any request check or content policy, so it could carry what the page read.
// The app decides from the frame and its top page; when it cannot answer, the frame loses it too.
// alert, confirm and prompt go to the browser panel: the page waits, as in any browser, until the user
// or the agent answers. print opens the system's dialog only when the user is using the page.
const { contextBridge, ipcRenderer } = require('electron')

let filePage = true
try {
  filePage = ipcRenderer.sendSync('addom:browser-frame-is-file-page', String(location.href)) !== false
} catch {
  filePage = true
}

if (filePage) {
  contextBridge.executeInMainWorld({
    func: () => {
      for (const name of ['RTCPeerConnection', 'webkitRTCPeerConnection', 'RTCDataChannel', 'RTCIceTransport', 'RTCSctpTransport', 'RTCDtlsTransport']) {
        try { delete window[name] } catch { /* not present here */ }
        try { Object.defineProperty(window, name, { value: undefined, configurable: false, writable: false }) } catch { /* already gone */ }
      }
    },
  })
}

contextBridge.executeInMainWorld({
  func: (ask, mayPrint) => {
    const print = window.print.bind(window)
    window.print = function () { if (mayPrint()) print() }
    const text = (value) => { try { return String(value) } catch { return '' } }
    window.alert = function alert(message) { ask('alert', message === undefined ? '' : text(message), '') }
    window.confirm = function confirm(message) { return ask('confirm', message === undefined ? '' : text(message), '').accept }
    window.prompt = function prompt(message, value) {
      const answer = ask('prompt', message === undefined ? '' : text(message), value === undefined ? '' : text(value))
      return answer.accept ? answer.text : null
    }
  },
  args: [(type, message, value) => {
    try {
      const answer = ipcRenderer.sendSync('addom:browser-page-question', { type, message, value })
      return { accept: answer?.accept === true, text: String(answer?.text ?? '') }
    } catch {
      return { accept: false, text: '' }
    }
  }, () => {
    try { return ipcRenderer.sendSync('addom:browser-page-may-print') === true } catch { return false }
  }],
})
