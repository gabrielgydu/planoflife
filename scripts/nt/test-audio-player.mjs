// Tests of the audio player (src/utils/ntAudio/player.ts) and of its file cache
// (cache.ts), in plain Node: the audio element, the network and Cache Storage are fakes.
//
//   node scripts/nt/test-audio-player.mjs
//
// What they cannot show is how a real iPhone behaves; they pin the order of calls that
// the iPhone's rules demand.

import { test, beforeEach, afterEach, mock } from 'node:test'
import assert from 'node:assert/strict'
import { createNtAudioPlayer, ERROR_SHOWN_MS } from '../../src/utils/ntAudio/player.ts'
import {
  MAX_CACHED_FILES,
  dropAudio,
  getAudioBlob,
  prefetchAudio,
} from '../../src/utils/ntAudio/cache.ts'
import { ntAudioUrl } from '../../src/data/nt/audio/index.ts'

// --- fakes -------------------------------------------------------------------------------

class FakeAudio {
  constructor(log) {
    this.log = log
    this.handlers = new Map()
    this.reset()
    this.playResult = () => Promise.resolve()
  }
  reset() {
    this._src = ''
    this._time = 0
    this.paused = true
    this.ended = false
    this.readyState = 0
    this.error = null
  }
  get src() {
    return this._src
  }
  // What a browser does on a new src: everything about the old file is gone, silently.
  set src(value) {
    this.reset()
    this._src = value
    this.log.push(`src ${value.startsWith('data:audio/wav') ? 'silence' : value}`)
  }
  get currentTime() {
    return this._time
  }
  set currentTime(value) {
    this.log.push(`seek ${value}`)
    if (!this.ignoreSeeks) this._time = value
  }
  play() {
    this.log.push('play')
    this.paused = false
    this.ended = false
    return this.playResult()
  }
  pause() {
    if (this.paused) return
    this.log.push('pause')
    this.paused = true
  }
  load() {
    this.log.push('load')
  }
  removeAttribute(name) {
    if (name === 'src') this.reset()
    this.log.push(`remove ${name}`)
  }
  addEventListener(type, handler) {
    if (!this.handlers.has(type)) this.handlers.set(type, [])
    this.handlers.get(type).push(handler)
  }
  fire(type) {
    for (const handler of this.handlers.get(type) ?? []) handler()
  }
  /** The file is ready and starts to sound. */
  begin() {
    this.readyState = 1
    this.fire('loadedmetadata')
    this.readyState = 4
    this.fire('canplay')
    if (this.paused) return
    this.fire('play')
    this.fire('playing')
  }
  /** What a browser fires at the end of a file: `pause` first, then `ended`. */
  finishFile(at) {
    this._time = at
    this.ended = true
    this.paused = true
    this.fire('timeupdate')
    this.fire('pause')
    this.fire('ended')
  }
}

const unit = (chapter, verse, seg, at, offset) => ({ book: 'John', chapter, verse, seg, at, offset })
const NEXT = { book: 'John', chapter: 19, verse: 3 }

/** Three files: from 10 s in a (20 s long), all of b (15 s), c up to 8 s. */
const PLAN = {
  segments: [
    { f: 'a', from: 10, to: null, seconds: 10, book: 'John' },
    { f: 'b', from: 0, to: null, seconds: 15, book: 'John' },
    { f: 'c', from: 0, to: 8, seconds: 8, book: 'John' },
  ],
  units: [
    unit(18, 5, 0, 10, 0),
    unit(18, 6, 0, 15, 5),
    unit(18, 7, 1, 0, 10),
    unit(18, 8, 1, 7, 17),
    unit(19, 0, 2, 0, 25),
    unit(19, 1, 2, 2, 27),
    unit(19, 2, 2, 5, 30),
  ],
  seconds: 33,
  start: { book: 'John', chapter: 18, verse: 5 },
  last: { book: 'John', chapter: 19, verse: 2 },
  next: NEXT,
}

/** The same with the book's title first. */
const TITLE_PLAN = {
  ...PLAN,
  segments: [{ f: 't', from: 0, to: null, seconds: 3, book: 'John' }, ...PLAN.segments.slice(1)],
  units: PLAN.units.slice(2).map((u) => ({ ...u, offset: u.offset - 7 })),
  seconds: 26,
}

const settle = () => new Promise((resolve) => setImmediate(resolve))

function setup({ hold = false } = {}) {
  const log = []
  const live = new Set()
  const requests = []
  const events = []
  const media = { titles: [], playing: null, progress: [], handlers: null, cleared: 0 }
  const ctx = { log, live, requests, events, media, clock: 0, elements: 0, audio: null, fail: new Set(), bad: [] }
  let serial = 0
  ctx.player = createNtAudioPlayer({
    createAudio() {
      ctx.elements++
      return (ctx.audio = new FakeAudio(log))
    },
    getBlobUrl(f) {
      return new Promise((resolve, reject) => {
        const answer = () => {
          if (ctx.fail.has(f)) return reject(new Error(`no ${f}`))
          const url = `blob:${f}#${++serial}`
          live.add(url)
          resolve(url)
        }
        const request = { f, answer }
        requests.push(request)
        if (!hold) answer()
      })
    },
    revokeUrl(url) {
      assert.ok(live.delete(url), `${url} revoked twice`)
    },
    prefetch: (files) => log.push(`prefetch ${files.join('')}`),
    onBadFile: (f) => ctx.bad.push(f),
    media: {
      show: (title) => media.titles.push(title),
      setPlaying: (playing) => (media.playing = playing),
      setProgress: (duration, position) => media.progress.push([duration, position]),
      setHandlers: (handlers) => (media.handlers = handlers),
      clear: () => media.cleared++,
    },
    now: () => ctx.clock,
  })
  ctx.player.on('unit', (u) => events.push(u ? `unit ${u.chapter},${u.verse}` : 'unit null'))
  ctx.player.on('played', (s) => (ctx.played = (ctx.played ?? 0) + s))
  ctx.player.on('ended', ({ next }) => events.push(`ended ${next.chapter},${next.verse}`))
  /** Let the audio play on for some seconds, four reports a second. */
  ctx.listen = (seconds) => {
    for (let i = 0; i < seconds * 4; i++) {
      ctx.clock += 250
      ctx.audio._time += 0.25
      ctx.audio.fire('timeupdate')
    }
  }
  ctx.startReady = async (plan = PLAN) => {
    const handle = await ctx.player.prepare(plan)
    log.length = 0
    ctx.player.start(handle)
    return handle
  }
  return ctx
}

const near = (a, b) => assert.ok(Math.abs(a - b) < 0.01, `${a} != ${b}`)
const files = (live) => [...live].map((url) => url[5]).sort().join('')

// --- player --------------------------------------------------------------------------------

beforeEach(() => mock.timers.enable({ apis: ['setTimeout'] }))
afterEach(() => mock.timers.reset())

test('nothing is created before the first start', () => {
  const { player, elements } = setup()
  assert.equal(elements, 0)
  assert.deepEqual(player.getState(), { status: 'idle', secondsLeft: 0, unit: null })
  assert.equal(player.isActive(), false)
})

test('a ready start sets src and plays before it returns, and seeks once it has metadata', async () => {
  const ctx = setup()
  const { player, log } = ctx
  const handle = await ctx.startReady()
  assert.deepEqual(log.slice(0, 2), ['src blob:a#1', 'play'])
  assert.ok(!log.some((x) => x.startsWith('seek')))
  assert.equal(handle.url, null)
  assert.equal(player.getState().status, 'loading')
  assert.equal(player.getState().secondsLeft, 33)
  assert.equal(player.isActive(), true)
  ctx.audio.begin()
  assert.ok(log.includes('seek 10'))
  assert.equal(player.getState().status, 'playing')
  assert.equal(player.isPlaying(), true)
  assert.deepEqual(ctx.events, ['unit 18,5'])
})

test('a seek the element ignores is made again, and nothing is reported meanwhile', async () => {
  const ctx = setup()
  await ctx.startReady()
  ctx.audio.ignoreSeeks = true
  ctx.audio.begin()
  ctx.listen(0.5)
  assert.equal(ctx.played, undefined)
  assert.equal(ctx.player.getState().secondsLeft, 33)
  ctx.audio.ignoreSeeks = false
  ctx.listen(0.5)
  assert.ok(ctx.audio.currentTime >= 10 && ctx.audio.currentTime < 11)
  assert.ok(ctx.log.filter((x) => x === 'seek 10').length >= 3)
})

test('a bare plan unlocks the element with silence first, then plays the file', async () => {
  const ctx = setup()
  const { player, log } = ctx
  player.start(PLAN)
  assert.deepEqual(log.slice(0, 3), ['src silence', 'load', 'play'])
  assert.equal(player.getState().status, 'loading')
  assert.equal(player.getState().secondsLeft, 33)
  assert.deepEqual(ctx.events, [])
  ctx.audio.fire('playing') // the silence
  assert.equal(player.getState().status, 'loading')
  await settle()
  assert.deepEqual(log.filter((x) => x.startsWith('src')), ['src silence', 'src blob:a#1'])
  assert.equal(log.at(-1), 'play')
  ctx.audio.begin()
  assert.equal(player.getState().status, 'playing')
  assert.deepEqual(ctx.events, ['unit 18,5'])
  assert.equal(ctx.elements, 1)
})

test('a plan that is still being made: unlocked in the tap, started when it comes', async () => {
  const ctx = setup()
  const { player, log } = ctx
  let planned
  player.start(new Promise((resolve) => (planned = resolve)))
  assert.deepEqual(log, ['src silence', 'load', 'play'])
  assert.equal(player.getState().status, 'loading')
  assert.equal(player.isActive(), true)
  ctx.audio.fire('playing') // the silence, and its end
  ctx.audio.finishFile(0.25)
  player.skip(1)
  assert.equal(player.getState().status, 'loading')
  assert.deepEqual(ctx.events, [])
  planned(PLAN)
  await settle()
  assert.deepEqual(log.filter((x) => x.startsWith('src')), ['src silence', 'src blob:a#1'])
  assert.equal(log.at(-1), 'play')
  assert.equal(player.getState().secondsLeft, 33)
  ctx.audio.begin()
  assert.equal(player.getState().status, 'playing')
  assert.deepEqual(ctx.events, ['unit 18,5'])
  assert.equal(ctx.elements, 1)
})

test('a plan that fails: error, then idle; one that comes after stop() or another start is ignored', async () => {
  const failing = setup()
  failing.player.start(Promise.reject(new Error('no list')))
  await settle()
  assert.equal(failing.player.getState().status, 'error')
  assert.equal(failing.player.isActive(), false)
  mock.timers.tick(ERROR_SHOWN_MS)
  assert.equal(failing.player.getState().status, 'idle')

  for (const settleLate of ['resolve', 'reject']) {
    const ctx = setup()
    const late = {}
    ctx.player.start(new Promise((resolve, reject) => Object.assign(late, { resolve, reject })))
    ctx.player.stop()
    assert.equal(ctx.player.isActive(), false)
    assert.equal(ctx.audio.paused, true)
    late[settleLate](PLAN)
    await settle()
    assert.deepEqual(ctx.player.getState(), { status: 'idle', secondsLeft: 0, unit: null })
    assert.equal(ctx.requests.length, 0)
  }

  const ctx = setup()
  let planned
  ctx.player.start(new Promise((resolve) => (planned = resolve)))
  await ctx.startReady(TITLE_PLAN)
  planned(PLAN)
  await settle()
  assert.match(ctx.audio.src, /^blob:t/)
})

test('paused before the plan is here: it stays paused, and resume plays it', async () => {
  const ctx = setup()
  let planned
  ctx.player.start(new Promise((resolve) => (planned = resolve)))
  ctx.player.pause()
  assert.equal(ctx.player.getState().status, 'paused')
  assert.equal(ctx.audio.paused, true)
  ctx.player.resume()
  assert.equal(ctx.player.getState().status, 'loading')
  assert.equal(ctx.log.at(-1), 'play') // the silence again: this tap unlocks as well
  ctx.player.pause()
  ctx.log.length = 0
  planned(PLAN)
  await settle()
  assert.ok(!ctx.log.includes('play'))
  assert.equal(ctx.player.getState().status, 'paused')
  assert.equal(ctx.player.getState().secondsLeft, 33)
  ctx.player.resume()
  ctx.audio.begin()
  assert.equal(ctx.player.getState().status, 'playing')
})

test('from file to file inside `ended`, in the same turn', async () => {
  const ctx = setup()
  await ctx.startReady()
  ctx.audio.begin()
  await settle() // b is fetched while a plays
  assert.equal(files(ctx.live), 'ab')
  ctx.log.length = 0
  const statuses = []
  ctx.player.subscribe(() => statuses.push(ctx.player.getState().status))
  ctx.audio.finishFile(20)
  assert.match(ctx.log[0], /^src blob:b/)
  assert.equal(ctx.log[1], 'play')
  assert.equal(ctx.events.at(-1), 'unit 18,7')
  assert.ok(!files(ctx.live).includes('a'), 'the file that is done is let go')
  assert.ok(!statuses.includes('paused') && !statuses.includes('loading'), statuses.join())
  await settle()
  assert.equal(files(ctx.live), 'bc')
})

test('a next file that is late: loading, then it starts by itself', async () => {
  const ctx = setup({ hold: true })
  const ready = ctx.player.prepare(PLAN)
  ctx.requests[0].answer()
  ctx.player.start(await ready)
  ctx.audio.begin()
  ctx.audio.finishFile(20)
  assert.equal(ctx.player.getState().status, 'loading')
  assert.equal(ctx.requests.filter((r) => r.f === 'b').length, 1)
  ctx.requests.find((r) => r.f === 'b').answer()
  await settle()
  assert.match(ctx.audio.src, /^blob:b/)
  assert.equal(ctx.audio.paused, false)
  ctx.audio.begin()
  assert.equal(ctx.player.getState().status, 'playing')
})

test('units and whole seconds follow timeupdate; the state object is stable', async () => {
  const ctx = setup()
  await ctx.startReady()
  ctx.audio.begin()
  let changes = 0
  ctx.player.subscribe(() => changes++)
  ctx.listen(4)
  assert.deepEqual(ctx.events, ['unit 18,5'])
  assert.equal(ctx.player.getState().secondsLeft, 29)
  assert.ok(changes <= 5, `${changes} changes in four seconds`)
  const before = ctx.player.getState()
  ctx.audio.fire('timeupdate')
  assert.equal(ctx.player.getState(), before)
  ctx.listen(1)
  assert.deepEqual(ctx.events, ['unit 18,5', 'unit 18,6'])
  assert.equal(ctx.player.getState().unit, PLAN.units[1])
})

test('a title is a unit of null, and the lock screen names the chapter it leads to', async () => {
  const ctx = setup()
  await ctx.startReady(TITLE_PLAN)
  ctx.audio.begin()
  assert.deepEqual(ctx.events, ['unit null'])
  assert.equal(ctx.player.getState().unit, null)
  assert.deepEqual(ctx.media.titles, ['São João 18'])
  await settle()
  ctx.audio.finishFile(3)
  assert.deepEqual(ctx.events, ['unit null', 'unit 18,7'])
  assert.deepEqual(ctx.media.titles, ['São João 18'])
})

test('the lock screen gets the progress of the session, not of the file', async () => {
  const ctx = setup()
  const { progress } = ctx.media
  await ctx.startReady()
  assert.deepEqual(progress, [[33, 0]])
  ctx.audio.begin()
  await settle()
  ctx.listen(3)
  assert.ok(progress.length <= 5, 'about once a second')
  assert.deepEqual(progress.at(-1), [33, 3])
  ctx.audio.finishFile(20)
  assert.deepEqual(progress.at(-1), [33, 10]) // the start of b
  ctx.audio.begin()
  ctx.player.skip(1)
  assert.deepEqual(progress.at(-1), [33, 17])
  assert.ok(progress.every(([d, p]) => p >= 0 && p <= d))
  ctx.player.stop()
  assert.equal(ctx.media.cleared, 1)
})

/** Play PLAN up to the last file. */
async function atLastFile(ctx) {
  await ctx.startReady()
  ctx.audio.begin()
  await settle()
  ctx.audio.finishFile(20)
  ctx.audio.begin()
  await settle()
  ctx.audio.finishFile(15)
  ctx.audio.begin()
}

test('the end inside a file: stops at `to`, by timeupdate', async () => {
  const ctx = setup()
  await atLastFile(ctx)
  ctx.listen(7.75)
  assert.equal(ctx.player.isActive(), true)
  ctx.log.length = 0
  ctx.listen(0.25)
  assert.equal(ctx.log[0], 'pause')
  assert.equal(ctx.events.at(-1), 'ended 19,3')
  assert.deepEqual(ctx.player.getState(), { status: 'idle', secondsLeft: 0, unit: null })
  assert.equal(ctx.live.size, 0)
  assert.equal(ctx.media.cleared, 1)
  assert.deepEqual(ctx.media.titles, ['São João 18', 'São João 19'])
})

test('the end inside a file: a timer stops it between two timeupdates', async () => {
  const ctx = setup()
  await atLastFile(ctx)
  ctx.listen(7.25)
  ctx.clock += 750
  ctx.audio._time = 8
  mock.timers.tick(750)
  assert.equal(ctx.events.at(-1), 'ended 19,3')
  assert.equal(ctx.player.isActive(), false)
})

test('a session that ends with its file ends on `ended`, and a listener may start another', async () => {
  const ctx = setup()
  const plan = { ...PLAN, segments: PLAN.segments.slice(0, 1), units: PLAN.units.slice(0, 2), seconds: 10 }
  await ctx.startReady(plan)
  ctx.audio.begin()
  ctx.player.on('ended', () => ctx.player.start(PLAN))
  ctx.audio.finishFile(20)
  assert.equal(ctx.events.at(-1), 'ended 19,3')
  assert.equal(ctx.player.isActive(), true)
  await settle()
  assert.match(ctx.audio.src, /^blob:a/)
  assert.equal(ctx.elements, 1)
})

test('played seconds are what was heard: jumps do not count', async () => {
  const ctx = setup()
  await ctx.startReady()
  ctx.audio.begin()
  ctx.listen(2)
  ctx.audio._time = 18 // a jump of 6 s from outside
  ctx.audio.fire('seeking')
  ctx.audio.fire('timeupdate')
  ctx.listen(1)
  ctx.audio._time = 12 // and one back, without even a `seeking`
  ctx.audio.fire('timeupdate')
  ctx.listen(1)
  ctx.player.skip(1)
  ctx.audio.fire('timeupdate')
  ctx.listen(1)
  ctx.player.pause()
  near(ctx.played, 5)
})

test('played seconds: a locked phone reports late, and still in full', async () => {
  const ctx = setup()
  await ctx.startReady()
  ctx.audio.begin()
  ctx.clock += 7000
  ctx.audio._time += 7
  ctx.audio.fire('timeupdate')
  near(ctx.played, 7)
})

test('pause and resume', async () => {
  const ctx = setup()
  await ctx.startReady()
  ctx.audio.begin()
  ctx.listen(1.5)
  ctx.player.pause()
  ctx.audio.fire('pause')
  assert.equal(ctx.audio.paused, true)
  assert.equal(ctx.player.getState().status, 'paused')
  assert.equal(ctx.player.isActive(), true)
  assert.equal(ctx.media.playing, false)
  near(ctx.played, 1.5)
  ctx.clock += 60_000
  ctx.log.length = 0
  ctx.player.resume()
  assert.deepEqual(ctx.log, ['play']) // the same second of the same file
  ctx.audio.fire('play')
  ctx.audio.fire('playing')
  assert.equal(ctx.player.getState().status, 'playing')
  ctx.listen(1)
  ctx.player.pause()
  near(ctx.played, 2.5)
})

test('the element is the truth: a phone call pauses it, the lock screen starts it', async () => {
  const ctx = setup()
  await ctx.startReady()
  ctx.audio.begin()
  ctx.audio.paused = true
  ctx.audio.fire('pause')
  assert.equal(ctx.player.getState().status, 'paused')
  ctx.media.handlers.play()
  ctx.audio.fire('play')
  assert.equal(ctx.player.getState().status, 'playing')
  // A stall shows only when it lasts.
  ctx.audio.fire('waiting')
  assert.equal(ctx.player.getState().status, 'playing')
  mock.timers.tick(500)
  assert.equal(ctx.player.getState().status, 'loading')
  ctx.audio.fire('playing')
  assert.equal(ctx.player.getState().status, 'playing')
})

test('paused before the file is here: it arrives silently, and resume plays it', async () => {
  const ctx = setup({ hold: true })
  ctx.player.start(PLAN)
  ctx.player.pause()
  assert.equal(ctx.player.getState().status, 'paused')
  ctx.log.length = 0
  ctx.requests[0].answer()
  await settle()
  assert.ok(!ctx.log.includes('play'))
  assert.equal(ctx.player.getState().status, 'paused')
  ctx.player.resume()
  assert.equal(ctx.log.at(-1), 'play')
  ctx.audio.begin()
  assert.equal(ctx.player.getState().status, 'playing')
})

test('a browser that refuses to play without a tap shows as paused', async () => {
  const ctx = setup()
  const handle = await ctx.player.prepare(PLAN)
  const refuse = () => Promise.reject(Object.assign(new Error('no'), { name: 'NotAllowedError' }))
  ctx.player.start(PLAN)
  ctx.audio.playResult = refuse
  ctx.player.start(handle)
  ctx.audio.paused = true
  await settle()
  assert.equal(ctx.player.getState().status, 'paused')
  ctx.audio.playResult = () => Promise.resolve()
  ctx.player.resume()
  ctx.audio.begin()
  assert.equal(ctx.player.getState().status, 'playing')
})

test('skip: inside a file, across files both ways, and off the end', async () => {
  const ctx = setup()
  await ctx.startReady()
  ctx.audio.begin()
  await settle()
  ctx.player.skip(1)
  assert.equal(ctx.log.at(-1), 'seek 15')
  assert.equal(ctx.events.at(-1), 'unit 18,6')
  assert.equal(ctx.player.getState().secondsLeft, 28)
  ctx.audio.fire('seeked')
  ctx.media.handlers.next() // into b, which is ready
  assert.match(ctx.audio.src, /^blob:b/)
  assert.equal(ctx.events.at(-1), 'unit 18,7')
  ctx.audio.begin()
  await settle()
  ctx.media.handlers.previous() // back into a, which was let go and has to be fetched
  assert.equal(ctx.player.getState().status, 'loading')
  assert.equal(ctx.audio.paused, true)
  await settle()
  assert.match(ctx.audio.src, /^blob:a/)
  ctx.audio.begin()
  assert.equal(ctx.audio.currentTime, 15)
  assert.equal(ctx.events.at(-1), 'unit 18,6')
  ctx.player.skip(-1)
  ctx.audio.fire('seeked')
  ctx.player.skip(-1) // the first one again
  assert.equal(ctx.audio.currentTime, 10)
  assert.equal(ctx.events.at(-1), 'unit 18,5')
  ctx.player.stop()

  const late = setup()
  await atLastFile(late)
  late.player.skip(1)
  late.player.skip(1)
  assert.equal(late.events.at(-1), 'unit 19,2')
  late.player.skip(1)
  assert.equal(late.events.at(-1), 'ended 19,3')
  assert.equal(late.live.size, 0)
})

test('back during the title that opens a session reads the title again', async () => {
  const ctx = setup()
  await ctx.startReady(TITLE_PLAN)
  ctx.audio.begin()
  await settle()
  ctx.listen(2)
  ctx.media.handlers.previous()
  assert.equal(ctx.log.at(-1), 'seek 0')
  assert.match(ctx.audio.src, /^blob:t/)
  assert.equal(ctx.player.getState().secondsLeft, 26)
  assert.deepEqual(ctx.events, ['unit null'])
  ctx.audio.fire('seeked')
  ctx.player.skip(1)
  assert.equal(ctx.events.at(-1), 'unit 18,7')
})

test('skip while paused moves and stays paused', async () => {
  const ctx = setup()
  await ctx.startReady()
  ctx.audio.begin()
  await settle()
  ctx.player.pause()
  ctx.player.skip(1)
  ctx.player.skip(1)
  assert.match(ctx.audio.src, /^blob:b/)
  assert.equal(ctx.audio.paused, true)
  assert.equal(ctx.player.getState().status, 'paused')
  assert.equal(ctx.events.at(-1), 'unit 18,7')
})

test('stop: every URL revoked, idle, and no `ended`', async () => {
  const ctx = setup()
  await ctx.startReady()
  ctx.audio.begin()
  await settle()
  ctx.listen(1)
  ctx.player.stop()
  assert.equal(ctx.live.size, 0)
  assert.equal(ctx.audio.paused, true)
  assert.equal(ctx.audio.src, '')
  assert.deepEqual(ctx.player.getState(), { status: 'idle', secondsLeft: 0, unit: null })
  assert.ok(!ctx.events.some((e) => e.startsWith('ended')))
  near(ctx.played, 1)
})

test('stop while a file is on its way: its URL is revoked when it comes', async () => {
  const ctx = setup({ hold: true })
  ctx.player.start(PLAN)
  ctx.player.stop()
  ctx.requests[0].answer()
  await settle()
  assert.equal(ctx.live.size, 0)
  assert.equal(ctx.player.getState().status, 'idle')
  assert.equal(ctx.audio.src, '')
})

test('a new start replaces the session; discard lets go of a handle', async () => {
  const ctx = setup()
  await ctx.startReady()
  ctx.audio.begin()
  await settle()
  const second = await ctx.player.prepare(TITLE_PLAN)
  ctx.player.start(second)
  assert.match(ctx.audio.src, /^blob:t/)
  assert.equal(files(ctx.live), 'bt') // the new session's two, nothing of the old one
  const third = await ctx.player.prepare(PLAN)
  ctx.player.discard(third)
  ctx.player.discard(third)
  assert.equal(third.url, null)
  ctx.player.stop()
  assert.equal(ctx.live.size, 0)
})

test('a file that cannot be fetched: error, then idle', async () => {
  const ctx = setup()
  ctx.fail.add('a')
  ctx.player.start(PLAN)
  await settle()
  assert.equal(ctx.player.getState().status, 'error')
  assert.equal(ctx.player.isActive(), false)
  mock.timers.tick(ERROR_SHOWN_MS)
  assert.equal(ctx.player.getState().status, 'idle')
  await assert.rejects(ctx.player.prepare(PLAN))
})

test('a next file that fails is asked for again, while playing and at the end of the file', async () => {
  const ctx = setup()
  ctx.fail.add('b')
  await ctx.startReady()
  ctx.audio.begin()
  await settle()
  const asked = () => ctx.requests.filter((r) => r.f === 'b').length
  assert.equal(asked(), 1)
  assert.equal(ctx.player.getState().status, 'playing')
  ctx.clock += 11_000
  ctx.audio.fire('timeupdate')
  await settle()
  assert.equal(asked(), 2)
  ctx.audio.finishFile(20)
  await settle()
  assert.equal(asked(), 3)
  assert.equal(ctx.player.getState().status, 'error')
  assert.equal(ctx.live.size, 0)
})

test('a media error: error, the file is dropped, and a new start clears it', async () => {
  const ctx = setup()
  await ctx.startReady()
  ctx.audio.fire('error') // stale: the element holds no error
  assert.equal(ctx.player.isActive(), true)
  // At first the same file is simply given again, to start at the same second.
  ctx.log.length = 0
  ctx.audio.error = { code: 4 }
  ctx.audio.fire('error')
  assert.deepEqual(ctx.log, ['src blob:a#1', 'play'])
  assert.equal(ctx.player.isActive(), true)
  assert.deepEqual(ctx.bad, [])
  ctx.audio.begin()
  assert.equal(ctx.log.at(-1), 'seek 10')
  assert.equal(ctx.player.getState().status, 'playing')
  assert.deepEqual(ctx.events, ['unit 18,5'])
  for (let i = 2; i <= 5; i++) {
    assert.equal(ctx.player.isActive(), true)
    ctx.audio.error = { code: 4 }
    ctx.audio.fire('error')
  }
  assert.equal(ctx.player.getState().status, 'error')
  assert.deepEqual(ctx.bad, ['a'])
  assert.equal(ctx.live.size, 0)
  ctx.player.start(PLAN)
  mock.timers.tick(ERROR_SHOWN_MS)
  assert.equal(ctx.player.getState().status, 'loading')
})

test('late events of the file before change nothing', async () => {
  const ctx = setup()
  await ctx.startReady()
  ctx.audio.begin()
  await settle()
  ctx.audio.finishFile(20)
  ctx.audio.fire('pause')
  ctx.audio.fire('ended')
  assert.match(ctx.audio.src, /^blob:b/)
  assert.equal(ctx.player.getState().status, 'playing')
})

test('a listener that throws does not stop the playlist', async () => {
  const ctx = setup()
  const error = mock.method(console, 'error', () => {})
  ctx.player.on('unit', () => {
    throw new Error('listener')
  })
  await ctx.startReady()
  ctx.audio.begin()
  await settle()
  ctx.audio.finishFile(20)
  assert.match(ctx.audio.src, /^blob:b/)
  assert.ok(error.mock.callCount() >= 2)
  error.mock.restore()
})

// --- cache ------------------------------------------------------------------------------------

/** Browser globals for cache.ts: localStorage, Cache Storage, fetch, navigator. */
function fakeBrowser({ storage = true } = {}) {
  const stored = new Map()
  const local = new Map()
  const net = { requests: [], fail: false, online: true, saveData: false }
  const define = (name, value) => Object.defineProperty(globalThis, name, { value, configurable: true, writable: true })
  define('localStorage', { getItem: (k) => local.get(k) ?? null, setItem: (k, v) => void local.set(k, v) })
  define('navigator', {
    get onLine() {
      return net.online
    },
    get connection() {
      return { saveData: net.saveData }
    },
  })
  define(
    'caches',
    storage
      ? {
          open: async () => ({
            match: async (url) => stored.get(url)?.clone(),
            put: async (url, response) => void stored.set(url, response),
            keys: async () => [...stored.keys()].map((url) => ({ url })),
            delete: async (key) => stored.delete(key.url ?? key),
          }),
        }
      : undefined
  )
  define('fetch', async (url) => {
    net.requests.push(url)
    await settle()
    if (net.fail) throw new TypeError('offline')
    return new Response('mp3', { headers: { 'Content-Type': 'audio/mpeg' } })
  })
  const lastUsed = () => JSON.parse(local.get('ntAudioCache') ?? '{}')
  return { stored, local, net, lastUsed, has: (f) => stored.has(ntAudioUrl(f)) }
}

test('cache: one request for two calls, then none; a failure rejects and is not remembered', async () => {
  const browser = fakeBrowser()
  const [one, two] = await Promise.all([getAudioBlob('x'), getAudioBlob('x')])
  assert.equal(one, two)
  assert.equal(one.type, 'audio/mpeg')
  assert.equal(browser.net.requests.length, 1)
  assert.equal(await (await getAudioBlob('x')).text(), 'mp3')
  assert.equal(browser.net.requests.length, 1)
  browser.net.fail = true
  await assert.rejects(getAudioBlob('y'))
  browser.net.fail = false
  await getAudioBlob('y')
  await dropAudio('y')
  assert.equal(browser.has('y'), false)
})

test('cache: a corrupt map is rebuilt; the oldest go first, a file in use never', async () => {
  const browser = fakeBrowser()
  for (let i = 0; i < MAX_CACHED_FILES; i++) await getAudioBlob(`f${i}`)
  assert.equal(browser.stored.size, MAX_CACHED_FILES)
  browser.local.set('ntAudioCache', JSON.stringify(Object.fromEntries(
    Array.from({ length: MAX_CACHED_FILES }, (_, i) => [`f${i}`, i + 1])
  )))
  await getAudioBlob('new', { inUse: ['f0', 'f2'] })
  assert.equal(browser.stored.size, MAX_CACHED_FILES)
  assert.ok(browser.has('f0') && !browser.has('f1') && browser.has('new'))
  await getAudioBlob('newer', { inUse: ['f0', 'f2'] })
  assert.ok(browser.has('f2') && !browser.has('f3'))
  assert.equal(browser.lastUsed().f3, undefined)
  for (const corrupt of ['{oops', '[1,2]', 'null', '{"f0":"x","f2":null}']) {
    browser.local.set('ntAudioCache', corrupt)
    await getAudioBlob(`after ${corrupt}`, { inUse: ['f0'] })
    assert.equal(browser.stored.size, MAX_CACHED_FILES)
    assert.ok(browser.has('f0') && browser.has(`after ${corrupt}`))
    assert.equal(typeof browser.lastUsed()[`after ${corrupt}`], 'number')
  }
})

test('cache: prefetch fetches what is missing, never throws, and respects the connection', async () => {
  const browser = fakeBrowser()
  await getAudioBlob('p1')
  await prefetchAudio(['p1', 'p2', 'p3'])
  assert.deepEqual(browser.net.requests, ['p1', 'p2', 'p3'].map(ntAudioUrl))
  browser.net.fail = true
  await prefetchAudio(['p4'])
  browser.net.fail = false
  browser.net.online = false
  await prefetchAudio(['p4'])
  browser.net.online = true
  browser.net.saveData = true
  await prefetchAudio(['p4'])
  assert.equal(browser.net.requests.length, 4)
  await assert.rejects(getAudioBlob('p4', { ahead: true }))
  await getAudioBlob('p1', { ahead: true }) // on the device already
  await getAudioBlob('p4') // a tap may
  assert.equal(browser.net.requests.length, 5)
})

test('cache: a newer prefetch replaces an older one', async () => {
  const browser = fakeBrowser()
  const older = prefetchAudio(['q1', 'q2', 'q3'])
  await settle()
  const newer = prefetchAudio(['r1', 'r2'])
  await Promise.all([older, newer])
  assert.ok(browser.has('r1') && browser.has('r2'))
  assert.ok(!browser.has('q2') && !browser.has('q3'))
})

test('cache: without Cache Storage the files are kept in memory', async () => {
  const browser = fakeBrowser({ storage: false })
  await getAudioBlob('m1')
  await getAudioBlob('m1')
  assert.equal(browser.net.requests.length, 1)
})
