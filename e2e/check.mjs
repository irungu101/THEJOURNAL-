import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const BASE_URL = process.env.E2E_BASE_URL ?? 'http://127.0.0.1:4173'
const BROWSER =
  process.env.E2E_BROWSER ??
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
const WIDTHS = [320, 375, 414, 768, 1280]
const ROUTES = ['/', '/articles', '/events', '/products', '/membership', '/about', '/login', '/community']
const PORT = 9333

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function waitForJson(url, attempts = 40) {
  for (let i = 0; i < attempts; i += 1) {
    try {
      const res = await fetch(url)
      if (res.ok) return res.json()
    } catch {
      // browser still starting
    }
    await sleep(250)
  }
  throw new Error(`Could not reach ${url}`)
}

class Cdp {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl)
    this.id = 0
    this.pending = new Map()
    this.ws.addEventListener('message', (event) => {
      const msg = JSON.parse(event.data)
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id)
        this.pending.delete(msg.id)
        if (msg.error) reject(new Error(msg.error.message))
        else resolve(msg.result)
      }
    })
  }

  ready() {
    return new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true })
      this.ws.addEventListener('error', reject, { once: true })
    })
  }

  send(method, params = {}, sessionId) {
    const id = ++this.id
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject })
      this.ws.send(JSON.stringify({ id, method, params, sessionId }))
    })
  }
}

const profile = mkdtempSync(join(tmpdir(), 'journal-e2e-'))
const browser = spawn(
  BROWSER,
  [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${profile}`,
    'about:blank',
  ],
  { stdio: 'ignore' },
)

let failures = 0
let checks = 0

try {
  const version = await waitForJson(`http://127.0.0.1:${PORT}/json/version`)
  const cdp = new Cdp(version.webSocketDebuggerUrl)
  await cdp.ready()
  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' })
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true })
  await cdp.send('Page.enable', {}, sessionId)
  await cdp.send('Runtime.enable', {}, sessionId)

  for (const width of WIDTHS) {
    await cdp.send(
      'Emulation.setDeviceMetricsOverride',
      { width, height: 800, deviceScaleFactor: 2, mobile: width < 640 },
      sessionId,
    )
    for (const route of ROUTES) {
      await cdp.send('Page.navigate', { url: `${BASE_URL}${route}` }, sessionId)
      await sleep(900)
      const { result } = await cdp.send(
        'Runtime.evaluate',
        {
          expression: `(() => {
            const doc = document.documentElement
            const bodyText = (document.body?.innerText || '').trim()
            return {
              scrollWidth: doc.scrollWidth,
              innerWidth: window.innerWidth,
              bodyLength: bodyText.length,
              bad: /\\bundefined\\b|\\bNaN\\b|\\[object Object\\]/.test(bodyText),
            }
          })()`,
          returnByValue: true,
        },
        sessionId,
      )
      const value = result.value
      checks += 1
      const overflow = value.scrollWidth > value.innerWidth + 1
      if (overflow || value.bodyLength === 0 || value.bad) {
        failures += 1
        console.log(
          `FAIL width=${width} route=${route} scrollWidth=${value.scrollWidth} innerWidth=${value.innerWidth} body=${value.bodyLength} bad=${value.bad}`,
        )
      }
    }
  }
  console.log(`Checked ${checks} page/width combinations at ${BASE_URL}. Failures: ${failures}.`)
} finally {
  browser.kill()
  await sleep(600)
  try {
    rmSync(profile, { recursive: true, force: true })
  } catch {
    // the browser may still hold a file for a moment on Windows
  }
}

process.exit(failures > 0 ? 1 : 0)
