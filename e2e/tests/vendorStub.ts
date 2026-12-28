// Minimal stand-in for https://www.qaladesk.com/widget.js used when offline.
// It mirrors the real vendor's observable DOM and events: elements with
// QALADESK ids, a pointerup toggle on the bubble (click fallback), `.open` on
// the container, and body overflow locking on phones.
export const VENDOR_STUB_SCRIPT = `(function () {
  if (window.__QALADESK_STUB_LOADED__) return
  window.__QALADESK_STUB_LOADED__ = true
  var current = document.currentScript
  var botId = current ? current.getAttribute('data-bot-id') : ''
  var style = document.createElement('style')
  style.textContent = [
    '#QALADESK-bubble{position:fixed;bottom:24px;right:24px;width:58px;height:58px;border-radius:50%;background:#1D9E75;z-index:9998;border:none;display:flex;align-items:center;justify-content:center}',
    '#QALADESK-pulse,#QALADESK-pulse2{position:fixed;bottom:24px;right:24px;width:58px;height:58px;border-radius:50%;background:#1D9E75;z-index:9997;pointer-events:none}',
    '#QALADESK-dot{position:fixed;bottom:66px;right:26px;width:14px;height:14px;border-radius:50%;background:#ef4444;z-index:9999;pointer-events:none}',
    '#QALADESK-tip{position:fixed;bottom:36px;right:94px;max-width:220px;background:#fff;color:#0f172a;padding:12px 14px;border-radius:14px;z-index:9998}',
    '#QALADESK-iframe-container{position:fixed;bottom:98px;right:24px;width:380px;height:560px;border-radius:16px;overflow:hidden;z-index:9999;display:none;border:none}',
    '#QALADESK-iframe-container.open{display:block}',
    '#QALADESK-iframe{width:100%;height:100%;border:none}',
    '.qd-hidden{display:none}',
    '@media (max-width:480px){#QALADESK-iframe-container{width:100vw;height:100vh;bottom:0;right:0;border-radius:0}#QALADESK-bubble{bottom:20px;right:20px}}'
  ].join('\\n')
  document.head.appendChild(style)

  function make(tag, id, cls) {
    var node = document.createElement(tag)
    node.id = id
    if (cls) node.className = cls
    document.body.appendChild(node)
    return node
  }

  make('div', 'QALADESK-pulse')
  make('div', 'QALADESK-pulse2')
  var bubble = document.createElement('button')
  bubble.id = 'QALADESK-bubble'
  bubble.type = 'button'
  bubble.setAttribute('aria-label', 'Open chat')
  var chatSvg = '<svg width="24" height="24" viewBox="0 0 24 24"><path d="M21 15a2 2 0 01-2 2H7l-4 4V5a2 2 0 012-2h14a2 2 0 012 2z" fill="white"/></svg>'
  var closeSvg = '<svg width="20" height="20" viewBox="0 0 24 24"><path d="M18 6L6 18M6 6l12 12" stroke="white" stroke-width="2.5"/></svg>'
  bubble.innerHTML = chatSvg
  document.body.appendChild(bubble)
  make('div', 'QALADESK-dot', 'qd-hidden')
  var tip = make('div', 'QALADESK-tip', 'qd-hidden')
  tip.innerHTML = '<strong>Need help?</strong><span>Ask me anything.</span>'

  var container = document.createElement('div')
  container.id = 'QALADESK-iframe-container'
  if (!window.__E2E_EMPTY_VENDOR__) {
    var iframe = document.createElement('iframe')
    iframe.id = 'QALADESK-iframe'
    iframe.src = 'https://www.qaladesk.com/widget/' + botId
    iframe.allow = 'microphone'
    container.appendChild(iframe)
  }
  document.body.appendChild(container)

  var isOpen = false
  function toggleChat() {
    isOpen = !isOpen
    container.classList.toggle('open', isOpen)
    if (isOpen) {
      var dot = document.getElementById('QALADESK-dot')
      var tipNode = document.getElementById('QALADESK-tip')
      if (dot) dot.classList.add('qd-hidden')
      if (tipNode) tipNode.classList.add('qd-hidden')
      bubble.classList.add('qd-engaged')
    }
    bubble.innerHTML = isOpen ? closeSvg : chatSvg
    if (window.innerWidth <= 480) {
      document.body.style.overflow = isOpen ? 'hidden' : ''
    }
  }
  if (window.PointerEvent) {
    bubble.addEventListener('pointerup', function (event) {
      event.preventDefault()
      toggleChat()
    })
  } else {
    bubble.addEventListener('touchend', function (event) {
      event.preventDefault()
      toggleChat()
    })
    bubble.addEventListener('click', toggleChat)
  }
  window.QALADESK = { init: function () {} }
})()`

export const VENDOR_STUB_IFRAME_HTML = `<!doctype html>
<html><head><title>Chat stub</title>
<style>body{margin:0;font-family:sans-serif;background:#fff;color:#2d1b45;display:grid;place-items:center;height:100vh}main{padding:16px;text-align:center}</style>
</head>
<body><main><h1>Chat with us</h1><p>Stubbed vendor chat is ready.</p><textarea placeholder="Write a message"></textarea></main></body></html>`
