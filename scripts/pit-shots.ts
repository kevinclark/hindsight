/**
 * Renders the pit display from a laptop's own library, in the built desktop app (npm run build:app first): replays the newest
 * event, opens the display's window, and saves a 1920 x 1080 picture of each log's moment. Prints what each one says, and
 * fails if anything is cut off or no picture was taken.
 *
 *   node --experimental-strip-types scripts/pit-shots.ts <user-data folder with a library> <screenshot folder> [every nth] [look changes, as JSON]
 *
 * Point it at a copy of a user-data folder, without google-refresh.bin: the app writes to it. The pictures hold match data and
 * battery names: don't commit them.
 */
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import WebSocket from 'ws'
import { connect } from './electron-cdp.ts'

const [userData, shots] = process.argv.slice(2, 4).map((p) => p && resolve(p))
if (!userData || !shots) throw new Error('usage: pit-shots.ts <user-data folder> <screenshot folder> [every nth]')
if (existsSync(join(userData, 'google-refresh.bin'))) throw new Error('that folder is signed in to a Team Drive: use a copy without google-refresh.bin')
const every = Number(process.argv[4] ?? 1)
const look = process.argv[5]
mkdirSync(shots, { recursive: true })
const port = 9400 + Math.floor(Math.random() * 400)
const app = spawn(createRequire(import.meta.url)('electron') as unknown as string, ['.', `--remote-debugging-port=${port}`], { env: { ...process.env, HINDSIGHT_USER_DATA: userData }, stdio: 'ignore' })
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** The display's own window, as a second page. */
async function displayPage() {
  for (let i = 0; i < 40; i++) {
    const pages = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()) as { type: string; url: string; webSocketDebuggerUrl: string }[]
    const found = pages.find((p) => p.type === 'page' && p.url === 'about:blank')
    if (found) {
      const ws = new WebSocket(found.webSocketDebuggerUrl)
      await new Promise((r) => ws.once('open', r))
      let id = 0
      return (method: string, params: object = {}) => new Promise<any>((done) => {
        const mine = ++id
        const on = (d: unknown) => { const m = JSON.parse(String(d)); if (m.id === mine) { ws.off('message', on); done(m.result) } }
        ws.on('message', on); ws.send(JSON.stringify({ id: mine, method, params }))
      })
    }
    await sleep(250)
  }
  throw new Error('the display window did not open')
}

try {
  const page = await connect(port)
  const press = (text: string) => page.eval<boolean>(`(() => { const b = [...document.querySelectorAll('button')].find((b) => b.textContent.trim().startsWith(${JSON.stringify(text)}) && !b.disabled); b?.click(); return !!b })()`)
  const until = async (expression: string, what: string, ms: number) => {
    const end = Date.now() + ms
    while (!(await page.eval<boolean>(expression))) { if (Date.now() > end) throw new Error(`timed out waiting for ${what}`); await sleep(300) }
  }
  await until('!!window.hub', 'the app', 20000)
  await until(`[...document.querySelectorAll('button')].some((b) => b.textContent.trim().startsWith('Tools'))`, 'the menu', 20000)
  await press('Tools'); await sleep(300); await press('Pit display')
  await until(`!!document.querySelector('.pit')`, 'the tool', 5000)
  // The Session view remembers the logs it read, so a second run finds the event already there.
  const newest = `(() => { const s = document.querySelector('.pit select'), last = [...s.options].at(-1); if (!last.value) return false; s.value = last.value; s.dispatchEvent(new Event('change', { bubbles: true })); return true })()`
  await sleep(2000)
  if (!(await page.eval<boolean>(newest)) && !(await press('Load the latest event'))) throw new Error('no event to load')
  await until(`!!document.querySelector('.pit input[type=range]')`, 'the event', 300000)
  if (look) await page.eval(`(() => { const t = document.querySelector('.pit textarea'); t.value = ${JSON.stringify(look)}; t.dispatchEvent(new Event('input', { bubbles: true })) })()`)
  await sleep(3000)
  await page.screenshot(join(shots, 'tool.png'))
  await page.eval(`[...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Open the display').click()`)
  const send = await displayPage()
  await send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false })
  const count = Number(await page.eval(`document.querySelector('.pit input[type=range]').max`)) + 1
  let taken = 0, cut = 0
  for (let i = 0; i < count; i += every) {
    await page.eval(`(() => { const r = document.querySelector('.pit input[type=range]'); r.value = ${i}; r.dispatchEvent(new Event('input', { bubbles: true })) })()`)
    await sleep(900) // past the flash a new fault makes
    const seen = (await send('Runtime.evaluate', { returnByValue: true, expression: `(() => { const s = document.querySelector('.stage'), box = s.getBoundingClientRect(); return { banner: s.dataset.pit, height: s.offsetHeight, over: [...s.querySelectorAll('*')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && (r.right > box.right + 1 || r.bottom > innerHeight + 1 || (e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline')) }).map((e) => e.textContent.slice(0, 40)), cards: [...s.querySelectorAll('[data-card]')].map((e) => e.innerText.replace(/\\n+/g, ' | ')) } })()` })).result.value
    writeFileSync(join(shots, `${String(i).padStart(2, '0')}.png`), Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).data, 'base64'))
    taken++; if (seen.over.length) cut++
    console.log(JSON.stringify({ i, ...seen }))
  }
  console.log(`${taken} pictures, ${cut} with something cut off`)
  if (!taken || cut) process.exitCode = 1
  page.close()
} finally { app.kill() }
