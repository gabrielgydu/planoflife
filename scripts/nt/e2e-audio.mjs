#!/usr/bin/env node
/**
 * Browser test of listening inside the New Testament reader, against a BUILT app that is
 * already being served. A fresh browser profile, so an empty database and no sync.
 *
 *   npm run build && npm run preview -- --port 5191    (keep the machine awake for --session)
 *   node scripts/nt/e2e-audio.mjs                      all the short parts (about 3 minutes)
 *   node scripts/nt/e2e-audio.mjs --session            one whole session in real time (5 to 7)
 *   node scripts/nt/e2e-audio.mjs --only pause,book    some parts by name
 *   options: --url http://localhost:5191/planoflife/   --browser webkit   --shots <folder>
 *
 * The audio comes from wherever the build points (VITE_NT_AUDIO_BASE, or the published
 * files). Playwright is resolved from the global modules, as in scripts/e2e-phase4.mjs.
 */
import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { setTimeout as sleep } from 'node:timers/promises'
import { planSession } from '../../src/data/nt/audio/plan.ts'

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`)
  return i < 0 ? fallback : process.argv[i + 1]
}
const URL_ = arg('url', 'http://localhost:5191/planoflife/')
const SHOTS = arg('shots', null)
const ONLY = arg('only', null)?.split(',')
const SESSION = process.argv.includes('--session')

const require = createRequire(execSync('npm root -g').toString().trim() + '/')
const browser = await require('playwright')[arg('browser', 'chromium')].launch()

let failed = 0
function check(name, ok, detail = '') {
  if (!ok) failed++
  console.log(`${ok ? '✓' : '✗'} ${name}${detail === '' ? '' : ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`}`)
}

/** Everything the checks look at, read from the page in one go. */
function probe() {
  const audio = document.querySelector('[data-nt-audio]')
  const painted = [...document.querySelectorAll('[data-audio-now]')]
  const button = [...document.querySelectorAll('button')].find((b) => /áudio|Ouvir a leitura/.test(b.ariaLabel ?? ''))
  const scroller = document.querySelector('.nt-text')?.parentElement
  const top = (el) => Math.round(el.getBoundingClientRect().top - scroller.getBoundingClientRect().top)
  return {
    paused: audio ? audio.paused : null,
    t: audio ? audio.currentTime : null,
    button: button ? [button.ariaLabel, button.textContent] : null,
    now: painted.map((el) => (el.dataset.chapterHead ? `${el.dataset.chapterHead},0` : `${el.dataset.c},${el.dataset.v}`)),
    nowTop: painted[0] ? top(painted[0]) : null,
    header: document.querySelector('[aria-label="Escolher livro e capítulo"] h1')?.textContent ?? null,
    scrollTop: scroller ? Math.round(scroller.scrollTop) : null,
    timer: Object.values(JSON.parse(localStorage.getItem('ntReadingTimer') ?? '{}'))[0] ?? 0,
    done: !!document.querySelector('[aria-label="Escolher livro e capítulo"] ~ [aria-label="Desmarcar"]'),
  }
}

async function openPage({ theme = 'light' } = {}) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 })
  // The lock screen's buttons, within reach of the test.
  await context.addInitScript(() => {
    window.lockScreen = {}
    const session = navigator.mediaSession
    if (!session) return
    const set = session.setActionHandler.bind(session)
    session.setActionHandler = (action, handler) => {
      window.lockScreen[action] = handler
      set(action, handler)
    }
  })
  await context.addInitScript((mode) => localStorage.setItem('theme-mode', mode), theme)
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))
  // Playwright's WebKit for Linux refuses about every second object URL given to an audio
  // element, whatever the page does; the player tries again (MAX_LOAD_TRIES).
  const refusal = (text) => arg('browser', '') === 'webkit' && text === 'Failed to load resource'
  page.on('console', (m) => m.type() === 'error' && !refusal(m.text()) && errors.push(`console: ${m.text()}`))
  page.setDefaultTimeout(10_000)
  await page.goto(URL_)
  // A new database opens on the review of yesterday, in two steps.
  for (const title of ['Revisão de ontem', 'Práticas não realizadas']) {
    await page.getByRole('heading', { name: title }).waitFor()
    await page.getByRole('button', { name: 'Pular' }).click()
  }
  const p = {
    page,
    errors,
    probe: () => page.evaluate(probe),
    row: (id = 'nt') =>
      page.evaluate(
        (id) =>
          new Promise((resolve, reject) => {
            const open = indexedDB.open('PlanOfLifeDB')
            open.onerror = () => reject(open.error)
            open.onsuccess = () => {
              const get = open.result.transaction('readingPositions').objectStore('readingPositions').get(id)
              get.onsuccess = () => {
                open.result.close()
                resolve(get.result ? `${get.result.book} ${get.result.chapter},${get.result.verse}` : null)
              }
            }
          }),
        id
      ),
    cached: () =>
      page.evaluate(async () => {
        if (!(await caches.has('nt-audio-v1'))) return []
        return (await (await caches.open('nt-audio-v1')).keys()).map((r) => r.url.split('/v1/')[1])
      }),
    openReader: async () => {
      await page.getByRole('button', { name: 'Leitura do Novo Testamento*' }).first().click()
      await page.waitForSelector('.nt-text')
    },
    pick: async (bookName, chapter) => {
      await page.getByRole('button', { name: 'Escolher livro e capítulo' }).click()
      const row = page.locator('button[aria-expanded]', { hasText: bookName }).first()
      if ((await row.getAttribute('aria-expanded')) === 'false') await row.click()
      await page.locator('.grid').getByRole('button', { name: String(chapter), exact: true }).click()
      // The heading near the top of the screen, and not the header alone: that one changes
      // while the old book's text is still there.
      await page.waitForFunction(
        ([b, c]) => Math.abs((document.querySelector(`[data-chapter-head="${c}"]`)?.getBoundingClientRect().top ?? 999) - 80) < 40 && document.querySelector('[aria-label="Escolher livro e capítulo"] h1')?.textContent === `${b} ${c}` && document.querySelector('.nt-text'),
        [bookName, String(chapter)]
      )
    },
    /** Scroll as a finger would: without telling the reader. */
    scrollTo: (chapter, verse) =>
      page.evaluate(
        ([c, v]) => {
          const el = document.querySelector(`[data-c="${c}"][data-v="${v}"]`)
          const scroller = document.querySelector('.nt-text').parentElement
          scroller.scrollTop += el.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 12
        },
        [chapter, verse]
      ),
    // A real tap, not a scripted click: the browser's autoplay rule sees the difference.
    tap: () => page.locator('button[aria-label*="áudio"], button[aria-label^="Ouvir a leitura"]').first().click(),
    until: async (what, test, timeout = 15000) => {
      const end = Date.now() + timeout
      let last
      do {
        last = await p.probe()
        if (await test(last)) return last
        await sleep(100)
      } while (Date.now() < end)
      check(`${what} (waited ${timeout / 1000} s)`, false, last)
      return last
    },
    playing: () => p.until('plays', (s) => s.paused === false && s.button[0].startsWith('Pausar') && s.t > 0.3),
    /** A button of the lock screen. WebKit on Linux has none: wait for the verse to pass. */
    lock: async (action) => {
      const before = (await p.probe()).now[0]
      const pressed = await page.evaluate((a) => {
        if (window.lockScreen[a]) window.lockScreen[a]()
        else if (a === 'pause') document.querySelector('[data-nt-audio]').pause()
        else return false
        return true
      }, action)
      if (!pressed) await p.until('the verse passes', (s) => s.now[0] !== before, 40_000)
    },
    shot: (name) => SHOTS && page.screenshot({ path: `${SHOTS}/${name}.png` }),
  }
  return p
}

const loadList = async (key) =>
  JSON.parse(readFileSync(new URL(`../../src/data/nt/audio/books/${key}.json`, import.meta.url), 'utf8'))
const plan = (book, chapter, verse) => planSession(loadList, { book, chapter, verse })
const filesOf = (session) => session.segments.map((s) => s.f)

const parts = {
  async start(p) {
    await p.openReader()
    const files = filesOf(await plan('Matt', 1, 1))
    const t0 = Date.now()
    await p.until('the first session is on the device', async () => {
      const cached = await p.cached()
      return files.every((f) => cached.includes(f))
    })
    check('the first session is on the device', true, `${files.length} files, ${Date.now() - t0} ms after opening`)
    await p.shot('idle-light')
    const before = Date.now()
    await p.tap()
    const s1 = await p.playing()
    check('a tap plays', s1.paused === false, `${Date.now() - before} ms, ${JSON.stringify(s1)}`)
    // The book's title first, then "Capítulo 1".
    const s2 = await p.until('the heading is lit', (s) => s.now[0] === '1,0')
    const s3 = await p.until('the first verse is lit', (s) => s.now[0] === '1,1', 20000)
    check('a verse is lit, one at a time', s2.now.length === 1 && s3.now.length === 1, [s2.now, s3.now, s3.button])
    await p.lock('nexttrack')
    await p.lock('nexttrack')
    await p.until('the reader follows', (s) => s.now[0] === '1,3' && Math.abs(s.nowTop - 12) <= 2)
    await p.lock('pause')
    await sleep(300)
    check('paused from the lock screen, the bookmark is the verse being read', (await p.row()) === 'Matt 1,3', await p.row())
  },

  async middle(p) {
    await p.openReader()
    await p.pick('São João', 3)
    await p.scrollTo(3, 16)
    const session = await plan('John', 3, 16)
    await sleep(3500)
    const cached = await p.cached()
    check('ready 2.5 s after coming to rest', cached.includes(session.segments[0].f), cached)
    await p.tap()
    const s = await p.playing()
    const { from } = session.segments[0]
    check('starts at the verse, not at the start of the file', s.t >= from && s.t < from + 1.5 && s.now[0] === '3,16', { from, ...s })
    const follow = await p.until('goes on to the next verse', (x) => x.now[0] === '3,17' && Math.abs(x.nowTop - 12) <= 2, 20000)
    check('header, highlight and page follow', follow.header === 'São João 3', follow)
    await p.shot('playing-light')
  },

  async cold(p) {
    await p.openReader()
    await p.pick('São Lucas', 10)
    await p.tap()
    const s = await p.playing()
    check('a tap right after a jump, with nothing ready, plays', s.t > 0 && s.now[0] === '10,0', s)
  },

  // The audio comes late, and he has read on meanwhile: the page must stay with him.
  async late(p) {
    const release = {}
    const held = new Promise((resolve) => (release.now = resolve))
    await p.page.context().route(/John_08_1of/, async (route) => {
      await held
      await route.continue()
    })
    await p.openReader()
    await p.pick('São João', 8)
    await p.tap()
    await sleep(300)
    const a = await p.probe()
    await p.scrollTo(8, 30)
    await sleep(600)
    const b = await p.probe()
    release.now()
    const c = await p.playing()
    await sleep(1200)
    const d = await p.probe()
    check('it was still loading', a.button[0].startsWith('Carregando') && a.t < 0.3, a.button)
    check('late audio plays and leaves the page where it is', d.scrollTop === b.scrollTop && c.now[0] === '8,0', [b.scrollTop, d.scrollTop, c.now])
  },

  // No pause and nothing hidden: the bookmark has to move all the same.
  async bookmark(p) {
    await p.openReader()
    await p.pick('São João', 3)
    await p.tap()
    await p.playing()
    const t0 = Date.now()
    const verse = async () => Number((await p.row())?.match(/^John 3,(\d+)$/)?.[1] ?? 0)
    await p.until('the bookmark moves on', async () => (await verse()) > 1, 45_000)
    const [written, s] = [await verse(), await p.probe()]
    check('the bookmark follows within about 40 s', written > 1 && s.now[0] === `3,${written}` && s.paused === false, `3,${written} after ${Math.round((Date.now() - t0) / 1000)} s`)
  },

  async pause(p) {
    await p.openReader()
    await p.pick('São João', 3)
    await p.tap()
    await p.playing()
    await p.lock('nexttrack')
    await p.lock('nexttrack')
    await p.until('3,2 follows', (s) => s.now[0] === '3,2' && Math.abs(s.nowTop - 12) <= 2)
    await sleep(2000)
    await p.tap()
    await sleep(400)
    const a = await p.probe()
    check('paused', a.paused === true && a.button[0].startsWith('Continuar'), a)
    check('the bookmark is the verse being read', `John ${a.now[0]}` === (await p.row()), await p.row())
    await p.shot('paused-light')
    await sleep(1500)
    check('it stays where it is', (await p.probe()).t === a.t)
    await p.tap()
    await sleep(500)
    const b = await p.probe()
    check('resumes at the same second', b.paused === false && b.t >= a.t && b.t < a.t + 1, [a.t, b.t])
    await p.tap()
    await sleep(300)
    await p.scrollTo(8, 12)
    await sleep(600)
    await p.tap()
    const c = await p.until('a new session', (s) => s.paused === false && s.now[0] === '8,12')
    check('paused, scrolled far away, tapped: a new session from there', c.now[0] === '8,12', c)
    await p.tap()
    await p.page.getByRole('button', { name: 'Encerrar áudio' }).click()
    const d = await p.probe()
    check('× ends it', d.paused === true && d.now.length === 0 && d.button[1] === 'Ouvir', d)
  },

  async away(p) {
    await p.openReader()
    await p.pick('São João', 3)
    await p.tap()
    await p.playing()
    await p.scrollTo(5, 1)
    await sleep(500)
    const a = await p.probe()
    await p.lock('nexttrack')
    await p.lock('nexttrack')
    await sleep(1200)
    const b = await p.probe()
    check('scrolled away: the audio goes on, the page stays', b.now[0] === '3,2' && b.scrollTop === a.scrollTop && b.paused === false, [a, b])
    await p.scrollTo(3, 2)
    await sleep(500)
    await p.lock('nexttrack')
    const c = await p.until('follows again', (s) => s.now[0] === '3,3' && Math.abs(s.nowTop - 12) <= 2)
    check('back at the verse being read: it follows again', c.now[0] === '3,3', c)
  },

  async book(p) {
    await p.openReader()
    await p.pick('São João', 3)
    await p.tap()
    await p.playing()
    await p.page.getByRole('button', { name: 'PT·LA', exact: false }).or(p.page.getByLabel('Português com latim')).first().click()
    await sleep(700)
    const a = await p.probe()
    check('a language switch keeps it playing, with the verse lit', a.paused === false && a.now.length === 1, a)
    await p.page.getByLabel('Português', { exact: true }).click()
    await p.page.getByRole('button', { name: /^Próximo livro/ }).click()
    await sleep(500)
    const b = await p.probe()
    check('going to another book stops it', b.paused === true && b.button[1] === 'Ouvir', b)
    await p.tap()
    await p.playing()
    await p.page.getByRole('button', { name: 'Fechar' }).first().click()
    await sleep(800)
    const c = await p.probe()
    check('closing the reader stops it', c.paused === true && c.button === null, c)
  },

  // The last verses of a book cannot be scrolled to the top, and the next book opens by itself.
  async crossing(p) {
    await p.openReader()
    await p.pick('São João', 21)
    await p.scrollTo(21, 17)
    await sleep(500)
    await p.tap()
    await p.playing()
    let s = await p.probe()
    const seen = []
    for (let i = 0; i < 12 && s.now[0] !== '21,25'; i++) {
      await p.lock('nexttrack')
      await sleep(1300)
      s = await p.probe()
      seen.push(`${s.header} | ${s.now[0]} at ${s.nowTop} | ${s.paused ? 'paused' : 'playing'}`)
    }
    await p.shot('book-end')
    // Not skipped but heard to its end, so that the title of the next book is spoken.
    s = await p.until('the next book', (x) => x.header.startsWith('Atos') && x.now[0], 60_000)
    check('the audio opens the next book and goes on', s.header === 'Atos dos Apóstolos 1' && s.paused === false, seen)
    check('the book left behind keeps its last verse as bookmark', (await p.row('nt:John')) === 'John 21,25', await p.row('nt:John'))
    s = await p.until('Acts 1 is lit', (x) => x.now[0]?.startsWith('1,'))
    await p.lock('pause')
    await sleep(400)
    check('and the bookmark is there', (await p.row())?.startsWith('Acts 1,'), await p.row())
  },

  async silent(p) {
    await p.openReader()
    await p.pick('São Marcos', 4)
    await sleep(1200)
    await p.scrollTo(4, 9)
    await sleep(1300)
    check('without audio the bookmark is written after about a second', (await p.row()) === 'Mark 4,9', await p.row())
    await p.page.getByRole('button', { name: /^Iniciar cronômetro/ }).click()
    await sleep(3300)
    await p.page.getByRole('button', { name: /^Pausar cronômetro/ }).click()
    const a = await p.probe()
    check('the countdown counts and pauses', a.timer > 3000 && a.timer < 4500, a.timer)
    // Near the end rather than five minutes long.
    await p.page.getByRole('button', { name: 'Fechar' }).first().click()
    await p.page.waitForSelector('.nt-text', { state: 'detached' })
    await p.page.evaluate(() => {
      const [day] = Object.keys(JSON.parse(localStorage.getItem('ntReadingTimer')))
      localStorage.setItem('ntReadingTimer', JSON.stringify({ [day]: 297000 }))
    })
    await p.openReader()
    await p.page.getByRole('button', { name: /^Continuar cronômetro/ }).click()
    await sleep(3800)
    const b = await p.probe()
    check('it finishes by itself and checks the practice off', b.timer === 300000 && b.done, b)
  },

  // The countdown is running: the seconds heard must not be added on top of it.
  async both(p) {
    await p.openReader()
    await p.pick('São João', 3)
    await p.tap()
    await p.playing()
    const before = await p.probe()
    await p.page.getByRole('button', { name: /^(Iniciar|Continuar) cronômetro/ }).click()
    await sleep(5000)
    const after = await p.probe()
    const counted = after.timer - before.timer
    check('countdown and audio together count once', counted >= 4000 && counted <= 6500, counted)
  },

  dark: (p) => showTheme(p, 'dark'),
  black: (p) => showTheme(p, 'black'),
}

async function showTheme(p, theme) {
  await p.openReader()
  await p.pick('São João', 3)
  await sleep(600) // the text has faded in
  await p.shot(`idle-${theme}`)
  await p.tap()
  await p.playing()
  await p.until('3,1 is lit', (s) => s.now[0] === '3,1')
  await sleep(900)
  await p.shot(`playing-${theme}`)
  await p.tap()
  await sleep(300)
  await p.shot(`paused-${theme}`)
}

/** One whole session in real time, up to its own end. */
async function wholeSession(p) {
  const from = { book: 'John', chapter: Number(arg('chapter', 17)), verse: Number(arg('verse', 1)) }
  const session = await plan(from.book, from.chapter, from.verse)
  console.log(`  ${from.book} ${from.chapter},${from.verse}: ${session.seconds} s, last ${JSON.stringify(session.last)}, next ${JSON.stringify(session.next)}`)
  await p.openReader()
  await p.pick('São João', from.chapter)
  if (from.verse > 1) await p.scrollTo(from.chapter, from.verse)
  await sleep(3500)
  const t0 = Date.now()
  await p.tap()
  await p.playing()
  let finishedAt = null
  let last = null
  const strays = []
  for (;;) {
    const s = await p.probe()
    if (s.done && finishedAt === null) finishedAt = Math.round((Date.now() - t0) / 1000)
    if (s.button[1] === 'Ouvir') break
    if (s.button[1] === 'Sem áudio' || Date.now() - t0 > (session.seconds + 30) * 1000) break
    // Lit for a second or more and still not at the top: the reader lost the voice.
    // (A chapter's first verse stands under its heading.)
    const lowest = s.now[0]?.endsWith(',1') ? 70 : 24
    if (s.now[0] && s.now[0] === last?.now[0] && (s.nowTop < 0 || s.nowTop > lowest)) strays.push([s.now[0], s.nowTop])
    last = s
    await sleep(1500)
  }
  const seconds = (Date.now() - t0) / 1000
  check('it ends by itself', Math.abs(seconds - session.seconds) < 5, `${seconds.toFixed(1)} s for a plan of ${session.seconds} s`)
  check('the reader kept up all the way', strays.length === 0, strays)
  await sleep(1500)
  const s = await p.probe()
  const { next } = session
  check('the bookmark stands on the first verse not heard', (await p.row()) === `${next.book} ${next.chapter},${next.verse}`, await p.row())
  const at = await p.page.evaluate(
    ([c, v]) => {
      const el =
        document.querySelector(`[data-chapter-head="${c}"][data-first-verse="${v}"]`) ??
        document.querySelector(`[data-c="${c}"][data-v="${v}"]`)
      return Math.round(el.getBoundingClientRect().top - document.querySelector('.nt-text').parentElement.getBoundingClientRect().top)
    },
    [next.chapter, next.verse]
  )
  check('and so does the page', Math.abs(at - 12) <= 2, `${s.header}, ${at} px from the top`)
  check("the day's timer is full and the practice checked", s.timer === 300000 && s.done, { timer: s.timer, done: s.done, finishedAt })
  const after = filesOf(await plan(next.book, next.chapter, next.verse))
  await p.until('the next session is on the device', async () => {
    const cached = await p.cached()
    return after.every((f) => cached.includes(f))
  })
  check('the next session is on the device', true, after)
  await p.shot('session-over')
}

for (const [name, run] of SESSION ? [['session', wholeSession]] : Object.entries(parts)) {
  if (!SESSION && ONLY && !ONLY.includes(name)) continue
  console.log(`\n${name}`)
  const p = await openPage({ theme: name in parts && ['dark', 'black'].includes(name) ? name : 'light' })
  try {
    await run(p)
  } catch (e) {
    check(`${name} ran to its end`, false, e.message)
  }
  check('no error in the console', p.errors.length === 0, p.errors.length ? p.errors : '')
  await p.page.context().close()
}
await browser.close()
console.log(failed ? `\n${failed} failed` : '\nall passed')
process.exit(failed ? 1 : 0)
