// The player that reads the New Testament aloud: one audio element, a playlist of
// recorded files, and an external store that React reads with useSyncExternalStore.
//
// Most of what looks odd here is the iPhone:
//
// - Sound may only start inside a tap, so `start()` is a plain synchronous function that
//   reaches `play()` before it returns. An element that has played in a tap may be started
//   by script afterwards, which is why there is ONE element, created once and never thrown
//   away, and why a start whose file is not here yet plays a moment of silence first.
// - With the screen locked, timers and promises may not run. Only the element's own events
//   do, so the next file is started inside the `ended` event, in the same turn, from an
//   object URL made while the previous file was playing.
// - A phone call, the lock screen or the headphones pause the element without asking. The
//   element is therefore the truth, and the state follows its events.
//
// The factory touches no browser global, so scripts/nt/test-audio-player.mjs drives it in
// plain Node with a fake element. `.ts` extensions for the same reason.

import { getNtBook } from '../../data/nt/books.ts'
import type { NtRef, PlanUnit, SessionPlan } from '../../data/nt/audio/plan.ts'
import { dropAudio, getAudioBlob, prefetchAudio } from './cache.ts'

/** How long `error` shows before the player is `idle` again. */
export const ERROR_SHOWN_MS = 4000
// A stall shorter than this is not worth a spinner. Every change of file causes one.
const WAITING_GRACE_MS = 400
// The seek after `loadedmetadata` is sometimes ignored by Safari until the element has
// data; it is repeated on the events that follow, this many times.
const MAX_SEEK_TRIES = 8
// How often one file is given to the element before it counts as bad. WebKit (seen in its
// Linux build, where it hits about every second try) can refuse a good object URL within
// milliseconds and play the very same one a moment later. A file that really is bad costs
// nothing but these milliseconds: it is in memory.
const MAX_LOAD_TRIES = 5
// A seek is done when the element is no further than this before the asked second, or
// has already read on this far past it by the time an event says so.
const SEEK_EARLY_S = 0.5
const SEEK_LATE_S = 2
// A seek to a unit may land a hair before it, and must not report the unit before. The
// second named by the list lies in the pause, so a little early is still silence.
const UNIT_TOLERANCE_S = 0.25
// Within this of `to`, the session has reached its end.
const END_TOLERANCE_S = 0.03
// How far ahead of the clock the element may run before it is a jump and not playing.
const PLAYED_TOLERANCE_S = 0.5
// A next file that could not be fetched is asked for again this often while the current
// one plays: a tunnel is shorter than a file.
const RETRY_NEXT_MS = 10_000

export type NtAudioStatus = 'idle' | 'loading' | 'playing' | 'paused' | 'error'

export interface NtAudioState {
  readonly status: NtAudioStatus
  /** Whole seconds left in the session; 0 without one. */
  readonly secondsLeft: number
  /** What is being read; null during a book's spoken title and without a session. */
  readonly unit: PlanUnit | null
}

export interface NtAudioEvents {
  /**
   * A unit begins: at the start of a session, as the audio moves on, and after a skip.
   * null = a book's spoken title. Nothing is emitted when the session is over.
   */
  unit: PlanUnit | null
  /** Seconds really heard since the last report: about once a second, and at every stop. */
  played: number
  /** The session reached its own end. The player is already idle, so a listener may start another. */
  ended: { plan: SessionPlan; next: NtRef | null }
}

/** A session whose first file is in memory, so that a tap can start it at once. */
export interface PreparedSession {
  readonly plan: SessionPlan
  /** The first file's object URL; null once it was started or discarded. */
  url: string | null
}

/** The part of HTMLAudioElement the player uses. */
export interface NtAudioElement {
  src: string
  currentTime: number
  readonly paused: boolean
  readonly ended: boolean
  readonly readyState: number
  readonly error: unknown
  play(): Promise<void>
  pause(): void
  load(): void
  removeAttribute(name: string): void
  addEventListener(type: string, listener: () => void): void
}

/** What the lock screen shows and which of its buttons work. */
export interface NtMediaControls {
  show(title: string): void
  setPlaying(playing: boolean): void
  /** How far the whole session is, in seconds; the element knows only its own file. */
  setProgress(duration: number, position: number): void
  setHandlers(handlers: { play(): void; pause(): void; previous(): void; next(): void }): void
  clear(): void
}

export interface NtAudioPlayerDeps {
  /** Called once, on the first start. */
  createAudio(): NtAudioElement
  /** An object URL for a file; rejects when the file cannot be had. */
  getBlobUrl(f: string, options: { inUse: string[]; ahead: boolean }): Promise<string>
  revokeUrl(url: string): void
  /** Fetch the rest of a session in the background. */
  prefetch?(files: string[]): void
  /** A file that did not play. */
  onBadFile?(f: string): void
  media?: NtMediaControls
  /** Monotonic milliseconds. */
  now?(): number
}

export type NtAudioPlayer = ReturnType<typeof createNtAudioPlayer>

/** The object URL of one segment's file. */
interface Slot {
  url: string | null
  pending: Promise<void> | null
  failedAt: number | null
}

interface Session {
  plan: SessionPlan
  slots: Slot[]
  /** Session second at which each segment starts. */
  starts: number[]
  seg: number
  /**
   * True while the element holds the file of `seg`. False while that file is on its way:
   * the element then holds silence or a file that is over, and its events mean nothing.
   */
  loaded: boolean
  /** Whether it should be playing, as far as the user is concerned. */
  wanted: boolean
  /** Where to start in the file, until the element has really gone there. */
  seek: { to: number; tries: number } | null
  /** How often the file of `refusedSeg` was refused by the element. */
  refusals: number
  refusedSeg: number
  /** Index in plan.units, or TITLE, or NOT_STARTED. */
  unit: number
  /** The last position counted as heard, and when; null right after a jump. */
  heard: { at: number; now: number } | null
}

/** A tap whose session is still being planned: the element is unlocked and waits. */
interface Opening {
  /** As in Session: a pause that comes before the plan does must hold. */
  wanted: boolean
}

/** `Session.unit` in a book's title, which has no units. */
const TITLE = -1
/** `Session.unit` before the first file is there. */
const NOT_STARTED = -2

const IDLE: NtAudioState = { status: 'idle', secondsLeft: 0, unit: null }

let silence: string | null = null

/**
 * A quarter of a second of silence as a WAV data URI. It needs no request, so an element
 * can play it, and be unlocked, within the tap.
 */
function silentUri(): string {
  if (silence) return silence
  const rate = 8000
  const samples = rate / 4
  const bytes = new Uint8Array(44 + samples).fill(128) // 128 = zero in unsigned 8-bit PCM
  const view = new DataView(bytes.buffer)
  const text = (at: number, s: string) => [...s].forEach((ch, i) => view.setUint8(at + i, ch.charCodeAt(0)))
  text(0, 'RIFF')
  view.setUint32(4, 36 + samples, true)
  text(8, 'WAVEfmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true) // PCM
  view.setUint16(22, 1, true) // mono
  view.setUint32(24, rate, true)
  view.setUint32(28, rate, true)
  view.setUint16(32, 1, true)
  view.setUint16(34, 8, true)
  text(36, 'data')
  view.setUint32(40, samples, true)
  silence = `data:audio/wav;base64,${btoa(String.fromCharCode(...bytes))}`
  return silence
}

/** Rounded up, so that it says 0:01 until the very end; blind to float noise. */
const wholeSeconds = (seconds: number) => Math.ceil(seconds - 0.001)

const filesOf = (plan: SessionPlan) => plan.segments.map((s) => s.f)

export function createNtAudioPlayer(deps: NtAudioPlayerDeps) {
  const now = deps.now ?? (() => performance.now())

  let element: NtAudioElement | null = null
  let session: Session | null = null
  /** Never set at the same time as `session`. */
  let opening: Opening | null = null
  let state: NtAudioState = IDLE
  /** Seconds heard and not reported yet. */
  let unreported = 0
  let shownTitle: string | null = null
  /** The seconds left the lock screen was last told; null = tell it again. */
  let shownLeft: number | null = null

  let endTimer: ReturnType<typeof setTimeout> | null = null
  let waitingTimer: ReturnType<typeof setTimeout> | null = null
  let errorTimer: ReturnType<typeof setTimeout> | null = null

  // --- store and listeners ---------------------------------------------------------

  const subscribers = new Set<() => void>()
  const listeners: { [K in keyof NtAudioEvents]: Set<(value: NtAudioEvents[K]) => void> } = {
    unit: new Set(),
    played: new Set(),
    ended: new Set(),
  }

  // A listener that throws must not take the playlist down with it: these run inside the
  // element's own events, where the next file is started.
  function guarded(run: () => void) {
    try {
      run()
    } catch (error) {
      console.error('NT audio listener failed', error)
    }
  }

  function emit<K extends keyof NtAudioEvents>(type: K, value: NtAudioEvents[K]) {
    for (const listener of [...listeners[type]]) guarded(() => listener(value))
  }

  function setState(patch: Partial<NtAudioState>) {
    const next = { ...state, ...patch }
    if (
      next.status === state.status &&
      next.secondsLeft === state.secondsLeft &&
      next.unit === state.unit
    ) {
      return
    }
    if (next.status !== state.status && (session || opening)) {
      deps.media?.setPlaying(next.status === 'playing' || next.status === 'loading')
    }
    state = next
    for (const notify of [...subscribers]) guarded(notify)
  }

  // --- timers ------------------------------------------------------------------------

  function clearEndTimer() {
    if (endTimer !== null) clearTimeout(endTimer)
    endTimer = null
  }

  function clearWaitingTimer() {
    if (waitingTimer !== null) clearTimeout(waitingTimer)
    waitingTimer = null
  }

  function clearErrorTimer() {
    if (errorTimer !== null) clearTimeout(errorTimer)
    errorTimer = null
  }

  // --- object URLs ---------------------------------------------------------------------

  function release(slot: Slot) {
    if (slot.url === null) return
    deps.revokeUrl(slot.url)
    slot.url = null
  }

  /** Only the file being played and the one after it are worth holding in memory. */
  function isNeeded(s: Session, i: number) {
    return s === session && (i === s.seg || i === s.seg + 1)
  }

  /** Fetch a segment's object URL. Settles without rejecting: look at the slot. */
  function fetchSlot(s: Session, i: number): Promise<void> {
    const slot = s.slots[i]
    if (slot.url !== null) return Promise.resolve()
    if (slot.pending) return slot.pending
    slot.pending = deps.getBlobUrl(s.plan.segments[i].f, { inUse: filesOf(s.plan), ahead: false }).then(
      (url) => {
        slot.pending = null
        slot.failedAt = null
        // The session may be over, or have skipped elsewhere, while this was on its way.
        if (isNeeded(s, i)) slot.url = url
        else deps.revokeUrl(url)
      },
      () => {
        slot.pending = null
        slot.failedAt = now()
      }
    )
    return slot.pending
  }

  // --- the element -----------------------------------------------------------------------

  function audio(): NtAudioElement {
    if (element) return element
    const a = deps.createAudio()
    element = a
    a.addEventListener('loadedmetadata', applySeek)
    a.addEventListener('canplay', applySeek)
    a.addEventListener('play', onPlay)
    a.addEventListener('playing', onPlaying)
    a.addEventListener('pause', onPause)
    a.addEventListener('waiting', onWaiting)
    a.addEventListener('seeking', onSeeking)
    a.addEventListener('seeked', applySeek)
    a.addEventListener('timeupdate', onTimeUpdate)
    a.addEventListener('ended', onEnded)
    a.addEventListener('error', onError)
    return a
  }

  /** The session whose file the element holds, or null: then an event is none of ours. */
  function current(): Session | null {
    return session?.loaded ? session : null
  }

  function play(s: Session) {
    audio()
      .play()
      .catch((error: unknown) => {
        // AbortError only says that another src or a pause came first. NotSupportedError
        // comes with an `error` event. What is left is the browser refusing to start
        // sound without a tap: show the play button, and the next tap is one.
        if (s !== session || (error as { name?: string } | null)?.name !== 'NotAllowedError') return
        s.wanted = false
        clearWaitingTimer()
        setState({ status: 'paused' })
      })
  }

  /** Let this tap count for the element although its file is not here yet. */
  function unlock() {
    const a = audio()
    a.src = silentUri()
    a.load()
    a.play().catch(() => {}) // interrupted by the real file, as a rule
  }

  /** Go to a second of the current file, now or as soon as the element can. */
  function seekTo(s: Session, to: number) {
    s.seek = { to, tries: 0 }
    s.heard = null
    clearEndTimer()
    applySeek()
  }

  /**
   * Bring the element to where it should be. Runs again on every event until the element
   * is really there: Safari may ignore the first attempt without a word.
   */
  function applySeek() {
    const s = current()
    const a = element
    if (!s?.seek || !a || a.readyState < 1) return // HAVE_METADATA
    const off = a.currentTime - s.seek.to
    const arrived = s.seek.tries > 0 && off >= -SEEK_EARLY_S && off <= SEEK_LATE_S
    // An element that will not go there is left where it is: that beats silence.
    if (arrived || s.seek.tries >= MAX_SEEK_TRIES) {
      s.seek = null
      return
    }
    s.seek.tries++
    a.currentTime = s.seek.to
  }

  // --- playlist ----------------------------------------------------------------------------

  /**
   * Give the element segment `i`, whose URL is here, and play it if wanted. Synchronous
   * to the last line: this is what runs inside a tap and inside `ended`.
   */
  function loadSegment(s: Session, i: number, from: number) {
    const a = audio()
    s.seg = i
    s.loaded = true
    s.heard = null
    shownLeft = null // a new file may have put its own length on the lock screen
    s.seek = from > 0 ? { to: from, tries: 0 } : null
    clearEndTimer()
    a.src = s.slots[i].url as string
    if (s.wanted) play(s)
    // Everything below may take its time; the sound is on its way.
    s.slots.forEach((slot, k) => {
      if (k !== i && k !== i + 1) release(slot)
    })
    if (i + 1 < s.slots.length) void fetchSlot(s, i + 1)
    // From one file to the next it simply stays `playing`.
    if (s.wanted && state.status !== 'playing') setState({ status: 'loading' })
    showUnit(s, unitAt(s, from))
    showProgress(s, from)
  }

  /** Go to a second of segment `i`, waiting for its file if it has to. */
  function openSegment(s: Session, i: number, from: number) {
    if (s.slots[i].url !== null) {
      loadSegment(s, i, from)
      return
    }
    s.seg = i
    s.loaded = false
    s.heard = null
    s.seek = null
    clearEndTimer()
    clearWaitingTimer()
    // After a skip the old file is still playing; at the end of one this does nothing.
    if (element && !element.paused && s.unit !== NOT_STARTED) element.pause()
    if (s.wanted) setState({ status: 'loading' })
    void fetchSlot(s, i).then(() => {
      if (s !== session || s.loaded || s.seg !== i) return
      if (s.slots[i].url !== null) loadSegment(s, i, from)
      else fail()
    })
  }

  function onEnded() {
    const s = current()
    if (!s || !element?.ended) return // a late event of the file before
    countHeard(s)
    if (s.seg + 1 < s.plan.segments.length) openSegment(s, s.seg + 1, 0)
    else finish(s)
  }

  // --- where we are --------------------------------------------------------------------------

  /** The unit at a second of the current file, or TITLE. */
  function unitAt(s: Session, time: number): number {
    const { units } = s.plan
    let found = TITLE
    for (let i = 0; i < units.length; i++) {
      if (units[i].seg > s.seg) break
      if (units[i].seg < s.seg) continue
      if (found === TITLE || units[i].at <= time + UNIT_TOLERANCE_S) found = i
    }
    return found
  }

  function showUnit(s: Session, index: number) {
    if (s !== session || index === s.unit) return
    s.unit = index
    const unit = index === TITLE ? null : s.plan.units[index]
    setState({ unit })
    // During a title the lock screen already names the chapter it leads to.
    const about = unit ?? s.plan.units.find((u) => u.seg > s.seg)
    if (about) {
      const title = `${getNtBook(about.book)?.name ?? about.book} ${about.chapter}`
      if (title !== shownTitle) deps.media?.show(title)
      shownTitle = title
    }
    emit('unit', unit)
  }

  function showProgress(s: Session, time: number) {
    if (s !== session) return
    const position = s.starts[s.seg] + time - s.plan.segments[s.seg].from
    const secondsLeft = Math.max(0, wholeSeconds(s.plan.seconds - position))
    if (secondsLeft !== shownLeft) {
      shownLeft = secondsLeft
      // Never outside the session: the browser throws on a position past the duration.
      deps.media?.setProgress(s.plan.seconds, Math.min(s.plan.seconds, Math.max(0, position)))
    }
    setState({ secondsLeft })
  }

  /** Count what was heard since the last look. A jump, in either direction, is not hearing. */
  function countHeard(s: Session) {
    if (!s.loaded || s.seek || !element) return
    const at = element.currentTime
    const time = now()
    if (s.heard) {
      const heard = at - s.heard.at
      const passed = (time - s.heard.now) / 1000
      if (heard > 0 && heard <= passed + PLAYED_TOLERANCE_S) unreported += heard
    }
    s.heard = { at, now: time }
  }

  function reportHeard() {
    if (unreported <= 0) return
    const seconds = unreported
    unreported = 0
    emit('played', seconds)
  }

  /** The session's end inside a file. True when it was reached. */
  function reachedEnd(s: Session): boolean {
    const { to } = s.plan.segments[s.seg]
    if (to === null || !element) return false
    clearEndTimer()
    const left = to - element.currentTime
    if (left <= END_TOLERANCE_S) {
      finish(s)
      return true
    }
    // `timeupdate` comes about four times a second; the last stretch gets an exact timer.
    // On a locked phone it may not fire, and then the next `timeupdate` stops it instead.
    if (left < 1 && !element.paused) {
      endTimer = setTimeout(() => {
        endTimer = null
        if (s !== current() || s.seek) return
        countHeard(s)
        reachedEnd(s)
      }, left * 1000)
    }
    return false
  }

  function onTimeUpdate() {
    const s = current()
    const a = element
    if (!s || !a) return
    if (s.seek) {
      applySeek()
      if (s.seek) return // not there yet: this second is not where the session is
    }
    const before = s.heard?.at
    countHeard(s)
    // Time that moves is playing, whatever other events did or did not come.
    if (!a.paused && before !== undefined && a.currentTime > before) onPlaying()
    if (reachedEnd(s)) return
    showUnit(s, unitAt(s, a.currentTime))
    showProgress(s, a.currentTime)
    if (unreported >= 1) reportHeard()
    // Listeners have run, and any of them may have ended the session.
    if (s !== session) return
    const next = s.slots[s.seg + 1]
    if (next && next.url === null && next.failedAt !== null && now() - next.failedAt > RETRY_NEXT_MS) {
      void fetchSlot(s, s.seg + 1)
    }
  }

  // --- the element's own word -------------------------------------------------------------------

  function onPlay() {
    const s = current()
    if (!s || !element || element.paused) return
    s.wanted = true
    s.heard = null
    if (state.status === 'paused') {
      setState({ status: element.readyState >= 3 ? 'playing' : 'loading' }) // HAVE_FUTURE_DATA
    }
  }

  function onPlaying() {
    const s = current()
    if (!s || !element || element.paused) return
    if (!s.heard) countHeard(s) // from here on it is being heard
    clearWaitingTimer()
    setState({ status: 'playing' })
  }

  function onPause() {
    const s = current()
    // At the end of a file the browser says `pause` before `ended`; and after a change of
    // file a late one may arrive for the file before.
    if (!s || !element?.paused || element.ended) return
    s.wanted = false
    settlePause(s)
  }

  function settlePause(s: Session) {
    countHeard(s)
    s.heard = null
    clearEndTimer()
    clearWaitingTimer()
    setState({ status: 'paused' })
    reportHeard()
  }

  function onWaiting() {
    const s = current()
    if (!s || waitingTimer !== null) return
    waitingTimer = setTimeout(() => {
      waitingTimer = null
      if (s === current() && element && !element.paused) setState({ status: 'loading' })
    }, WAITING_GRACE_MS)
  }

  function onSeeking() {
    const s = current()
    if (s) s.heard = null
  }

  function onError() {
    // `error` is null again as soon as a new src is set: then this one is old news.
    const s = current()
    if (!s || !element?.error) return
    s.refusals = s.refusedSeg === s.seg ? s.refusals + 1 : 1
    s.refusedSeg = s.seg
    // Again from where it was, in this same event: no timer, which a locked phone may not
    // run, and no tap, which an unlocked element does not need.
    if (s.refusals < MAX_LOAD_TRIES) {
      loadSegment(s, s.seg, s.seek?.to ?? s.heard?.at ?? s.plan.segments[s.seg].from)
      return
    }
    deps.onBadFile?.(s.plan.segments[s.seg].f)
    fail()
  }

  // --- the end of a session ------------------------------------------------------------------------

  /** Let go of everything the session holds. The caller sets the state that follows. */
  function close() {
    const s = session
    if (!s && !opening) return
    if (s) countHeard(s)
    session = null
    opening = null
    clearEndTimer()
    clearWaitingTimer()
    if (element) {
      element.pause()
      // No src rather than an empty one, which would be an error. The element itself
      // stays, and stays unlocked.
      element.removeAttribute('src')
      element.load()
    }
    s?.slots.forEach(release)
    shownTitle = null
    deps.media?.clear()
  }

  function finish(s: Session) {
    close()
    setState(IDLE)
    reportHeard()
    // Last, and with the player idle: the listener may start the next session.
    emit('ended', { plan: s.plan, next: s.plan.next })
  }

  function fail() {
    close()
    setState({ ...IDLE, status: 'error' })
    clearErrorTimer()
    errorTimer = setTimeout(() => {
      errorTimer = null
      if (state.status === 'error') setState(IDLE)
    }, ERROR_SHOWN_MS)
    reportHeard()
  }

  // --- what the app calls ---------------------------------------------------------------------------

  /**
   * Get a session ready ahead of the tap: the first file in memory, the rest on its way to
   * the device. Rejects when the first file is not here and cannot, or may not, be fetched
   * ahead; the plan itself can still be started. A handle that is not started must be
   * given to `discard`.
   */
  async function prepare(plan: SessionPlan): Promise<PreparedSession> {
    const files = filesOf(plan)
    const url = await deps.getBlobUrl(files[0], { inUse: files, ahead: true })
    deps.prefetch?.(files)
    return { plan, url }
  }

  function discard(handle: PreparedSession) {
    if (handle.url === null) return
    deps.revokeUrl(handle.url)
    handle.url = null
  }

  /**
   * Play a session from its beginning, in place of the one that may be running. Call it
   * directly in the tap, with nothing awaited before it.
   *
   * A plan that is still being made can be given as its promise: the tap then unlocks the
   * element at once, and the session starts when the plan is there. A plan that fails shows
   * as `error`, like a file that cannot be had.
   */
  function start(source: PreparedSession | SessionPlan | Promise<SessionPlan>): void {
    const previous = session
    if (previous) {
      countHeard(previous)
      session = null
      previous.slots.forEach(release) // the element gets a new src a few lines below
      clearEndTimer()
      clearWaitingTimer()
    }
    opening = null
    clearErrorTimer()

    if (source instanceof Promise) {
      startWhenPlanned(source)
    } else if ('plan' in source) {
      const { url } = source
      source.url = null // the session owns it now
      if (url === null) unlock()
      begin(source.plan, url, true)
    } else {
      unlock()
      begin(source, null, true)
    }
    reportHeard()
  }

  function startWhenPlanned(plan: Promise<SessionPlan>) {
    const o: Opening = { wanted: true }
    opening = o
    unlock()
    setState({ status: 'loading', secondsLeft: 0, unit: null })
    // So that the lock screen's pause button works in this moment too. (Skipping does
    // nothing without a session.)
    setMediaHandlers()
    plan.then(
      (planned) => {
        // Stopped, or replaced by another start, while the plan was being made.
        if (o !== opening) return
        opening = null
        begin(planned, null, o.wanted)
      },
      () => {
        if (o === opening) fail()
      }
    )
  }

  function setMediaHandlers() {
    deps.media?.setHandlers({ play: resume, pause, previous: () => skip(-1), next: () => skip(1) })
  }

  /** Make `plan` the session. Without a URL the element must have been unlocked before. */
  function begin(plan: SessionPlan, url: string | null, wanted: boolean) {
    let elapsed = 0
    const starts = plan.segments.map(({ seconds }) => {
      const at = elapsed
      elapsed += seconds
      return at
    })
    const s: Session = {
      plan,
      slots: plan.segments.map(() => ({ url: null, pending: null, failedAt: null })),
      starts,
      seg: 0,
      loaded: false,
      wanted,
      seek: null,
      refusals: 0,
      refusedSeg: 0,
      unit: NOT_STARTED,
      heard: null,
    }
    s.slots[0].url = url
    session = s
    if (url !== null) loadSegment(s, 0, plan.segments[0].from)

    // The sound is under way, or as good as: now the rest. (A listener that heard of the
    // first unit may already have ended the session.)
    if (s !== session) return
    setMediaHandlers()
    if (url === null) {
      const status = wanted ? 'loading' : 'paused'
      setState({ status, secondsLeft: wholeSeconds(plan.seconds), unit: null })
      openSegment(s, 0, plan.segments[0].from)
    }
    deps.prefetch?.(filesOf(plan))
  }

  function pause(): void {
    if (opening?.wanted) {
      opening.wanted = false
      element?.pause()
      setState({ status: 'paused' })
      return
    }
    const s = session
    if (!s || !s.wanted) return
    s.wanted = false
    // Counted before the element stops; its own `pause` event finds nothing left to do.
    settlePause(s)
    element?.pause()
  }

  /** Go on after a pause. Call it directly in the tap, like `start`. */
  function resume(): void {
    if (opening && !opening.wanted) {
      opening.wanted = true
      unlock()
      setState({ status: 'loading' })
      return
    }
    const s = session
    if (!s || s.wanted) return
    s.wanted = true
    if (s.loaded) {
      play(s)
      return
    }
    // Paused before its file arrived: this tap has to unlock the element as well.
    unlock()
    setState({ status: 'loading' })
  }

  /** End the session. Not an `ended`: the listeners hear only the seconds still owed. */
  function stop(): void {
    clearErrorTimer()
    close()
    setState(IDLE)
    reportHeard()
  }

  /**
   * One unit back or forward, across files, playing or paused. Back from the first unit
   * reads it again; forward from the last one ends the session, as if it had been read.
   */
  function skip(by: 1 | -1): void {
    const s = session
    if (!s || s.unit === NOT_STARTED) return
    const { units, segments } = s.plan
    let target: number
    if (s.unit === TITLE) {
      // In a title: the units around it.
      const after = units.findIndex((u) => u.seg > s.seg)
      if (by === -1 && after === 0) {
        // The session began with this title, so there is nothing before it: hear it again.
        countHeard(s)
        if (s.loaded) seekTo(s, 0)
        else openSegment(s, s.seg, 0)
        showProgress(s, 0)
        reportHeard()
        return
      }
      target = by === 1 ? after : Math.max(0, after - 1)
    } else {
      target = Math.max(0, s.unit + by)
    }
    countHeard(s)
    if (target >= units.length) {
      finish(s)
      return
    }
    const { seg, at } = units[target]
    // A file's first unit starts with the file, silence and all.
    const from = target === 0 || units[target - 1].seg !== seg ? segments[seg].from : at
    if (seg === s.seg && s.loaded) {
      seekTo(s, from)
      showUnit(s, target)
      showProgress(s, from)
    } else {
      openSegment(s, seg, from)
    }
    reportHeard()
  }

  return {
    getState: (): NtAudioState => state,
    subscribe(notify: () => void): () => void {
      subscribers.add(notify)
      return () => {
        subscribers.delete(notify)
      }
    },
    /** Listen to one kind of event; returns the function that stops listening. */
    on<K extends keyof NtAudioEvents>(type: K, listener: (value: NtAudioEvents[K]) => void): () => void {
      listeners[type].add(listener)
      return () => {
        listeners[type].delete(listener)
      }
    },
    prepare,
    discard,
    start,
    pause,
    resume,
    stop,
    skip,
    /** There is a session: loading, playing or paused. */
    isActive: (): boolean => session !== null || opening !== null,
    isPlaying: (): boolean => state.status === 'playing',
  }
}

// --- the app's player ----------------------------------------------------------------------------

function createHiddenAudio(): NtAudioElement {
  const a = new Audio()
  a.preload = 'auto'
  a.hidden = true
  a.setAttribute('playsinline', '')
  a.dataset.ntAudio = '' // how a browser test finds it
  document.body.append(a)
  return a
}

const mediaControls: NtMediaControls = {
  show(title) {
    if (!('mediaSession' in navigator) || typeof MediaMetadata === 'undefined') return
    // A PNG of favicon.svg: iOS shows no artwork at all for an SVG.
    const cover = new URL(`${import.meta.env.BASE_URL}nt-audio-cover.png`, location.href).href
    navigator.mediaSession.metadata = new MediaMetadata({
      title,
      artist: 'Novo Testamento',
      artwork: [{ src: cover, sizes: '512x512', type: 'image/png' }],
    })
  },
  setPlaying(playing) {
    if ('mediaSession' in navigator) navigator.mediaSession.playbackState = playing ? 'playing' : 'paused'
  },
  setProgress(duration, position) {
    if (!('mediaSession' in navigator)) return
    try {
      navigator.mediaSession.setPositionState?.({ duration, position, playbackRate: 1 })
    } catch {
      // Only the progress bar is lost.
    }
  },
  setHandlers({ play, pause, previous, next }) {
    setAction('play', play)
    setAction('pause', pause)
    setAction('previoustrack', previous)
    setAction('nexttrack', next)
  },
  clear() {
    if (!('mediaSession' in navigator)) return
    navigator.mediaSession.metadata = null
    navigator.mediaSession.playbackState = 'none'
    try {
      navigator.mediaSession.setPositionState?.() // without arguments it clears
    } catch {
      // Nothing is shown without metadata anyway.
    }
    for (const action of ['play', 'pause', 'previoustrack', 'nexttrack'] as const) setAction(action, null)
  },
}

function setAction(action: MediaSessionAction, handler: (() => void) | null) {
  if (!('mediaSession' in navigator)) return
  try {
    navigator.mediaSession.setActionHandler(action, handler)
  } catch {
    // An action this browser does not know.
  }
}

/** The one player of the app. */
export const ntAudioPlayer: NtAudioPlayer = createNtAudioPlayer({
  createAudio: createHiddenAudio,
  getBlobUrl: async (f, options) => URL.createObjectURL(await getAudioBlob(f, options)),
  revokeUrl: (url) => URL.revokeObjectURL(url),
  prefetch: (files) => void prefetchAudio(files),
  onBadFile: (f) => void dropAudio(f),
  media: mediaControls,
})
