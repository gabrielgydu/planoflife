import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { NT_TIMER_KEY } from '../data/novoTestamento'
import type { NtBookText } from '../data/nt'
import { loadNtAudioBook } from '../data/nt/audio'
import { planSession, type NtRef, type PlanUnit, type SessionPlan } from '../data/nt/audio/plan'
import { ntAudioPlayer as player, type PreparedSession } from '../utils/ntAudio/player'
import { creditReadingTime } from './useReadingTimer'

// How long the reader must rest on a verse before its session is made ready.
const PREPARE_DELAY_MS = 2500
// While audio plays, the anchor moves with every verse, and each save marks the sync state
// dirty. So the reader's own save, which starts over with every verse, is put off, and the
// hook writes the bookmark as the audio moves on, this often at most. Pausing, hiding the
// page and the end of the session write it at once. Without the regular write a session
// that the phone kills behind the lock screen would be lost whole.
const PLAYING_SAVE_DELAY_MS = 15_000
const PLAYING_FLUSH_MS = 30_000
// By when a smooth scroll has surely come to rest.
const SETTLE_MS = 1000
// A verse whose top is no lower than this counts as standing at the top of the screen.
// A little more than the reader's own anchor offset, for rounding.
const AT_TOP_PX = 16
// What a session heard from beginning to end may lack in counted seconds: a fraction may get
// lost at its start and at every change of file.
const UNCOUNTED_MAX_S = 3

/** The bookmark's save delay: the reader's own, or a longer one while audio plays. */
export function ntSaveDelay(usual: number): number {
  return player.isPlaying() ? PLAYING_SAVE_DELAY_MS : usual
}

interface UseNtAudioOptions {
  bookKey: string | null
  /** The text on screen. During a book change it is null or still the old one. */
  book: NtBookText | null
  lang: string
  /** The verse at the top of the screen. */
  current: { chapter: number; verse: number }
  dateStr: string
  scrollRef: RefObject<HTMLDivElement | null>
  /** Move the reader inside the book it shows. */
  followAudio: (chapter: number, verse: number, smooth: boolean) => void
  goToBook: (key: string, chapter: number, verse: number, dir: number) => void
  flushPending: () => void
}

/** The session that would start on `ref`, as far as it is ready. */
interface Preparation {
  ref: NtRef
  planning: Promise<SessionPlan>
  plan: SessionPlan | null
  /** With the first file in memory. */
  handle: PreparedSession | null
  /** Used or replaced: a handle that still arrives is let go. */
  over: boolean
}

const sameRef = (a: NtRef, b: NtRef) => a.book === b.book && a.chapter === b.chapter && a.verse === b.verse

/**
 * What ties the audio player to the New Testament reader: it starts a session on the verse
 * at the top of the screen, moves the reader along with the voice, tints the verse being
 * read, keeps the bookmark and the day's timer, and stops with the reader.
 *
 * Returns what the button does. Call it inside the tap, with nothing awaited before it.
 *
 * The verses are reached through their data attributes and not through React: the reader
 * renders every verse of a book on any change of its state, which is too much to do for a
 * tint. The player's listeners run outside React, some of them with the screen locked, so
 * everything they need is read from refs.
 */
export function useNtAudio(options: UseNtAudioOptions): () => void {
  const { bookKey, book, lang, current, scrollRef, flushPending } = options

  const optionsRef = useRef(options)
  // Where the reader is. Written by the reader's commits and, ahead of them, by `move`.
  const atRef = useRef<NtRef | null>(null)
  useLayoutEffect(() => {
    optionsRef.current = options
    atRef.current = bookKey ? { book: bookKey, ...current } : null
  })

  // The verse the audio is at: where the reader stands as long as it follows. "Capítulo N."
  // counts as the chapter's first verse, which the reader shows with its heading.
  const voiceRef = useRef<NtRef | null>(null)
  /** Seconds of this session credited to the day's timer. */
  const heardRef = useRef(0)
  // A book the audio itself is opening, to tell it from one the user opens.
  const openingBookRef = useRef<string | null>(null)
  const settleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const paintedRef = useRef<Element | null>(null)
  const preparationRef = useRef<Preparation | null>(null)
  const prepareTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const preparedOnceRef = useRef(false)

  // --- bookmark -----------------------------------------------------------------------
  // flushPending writes what the reader's persist effect recorded, and after a move that
  // happens only once the move is committed. This effect is declared after that one, so in
  // the commit that carries both it runs second.
  const [flushes, setFlushes] = useState(0)
  const lastFlushRef = useRef(0)
  useEffect(() => {
    if (flushes === 0) return
    lastFlushRef.current = Date.now()
    flushPending()
  }, [flushes, flushPending])

  // --- the reader's place -----------------------------------------------------------------
  /**
   * Whether the reader stands on a verse. As a rule that is its anchor. The page decides
   * where the anchor cannot: during a smooth scroll it may stay on the verse before, and
   * the last verses of a book cannot be scrolled up to the top at all.
   */
  const standsOn = useCallback(
    (ref: NtRef): boolean => {
      const at = atRef.current
      if (!at || at.book !== ref.book) return false
      if (sameRef(at, ref)) return true
      const container = scrollRef.current
      if (!container || optionsRef.current.book?.key !== ref.book) return false
      const el =
        container.querySelector(`[data-chapter-head="${ref.chapter}"][data-first-verse="${ref.verse}"]`) ??
        container.querySelector(`[data-c="${ref.chapter}"][data-v="${ref.verse}"]`)
      if (!el) return false
      const top = el.getBoundingClientRect().top - container.getBoundingClientRect().top
      if (top < 0) return false
      return top <= AT_TOP_PX || container.scrollTop + container.clientHeight >= container.scrollHeight - 2
    },
    [scrollRef]
  )

  const move = useCallback((ref: NtRef, smooth: boolean) => {
    const { followAudio, goToBook } = optionsRef.current
    const changesBook = atRef.current?.book !== ref.book
    atRef.current = ref
    if (changesBook) {
      openingBookRef.current = ref.book
      goToBook(ref.book, ref.chapter, ref.verse, 1)
    } else {
      followAudio(ref.chapter, ref.verse, smooth)
    }
  }, [])

  /** The anchor strayed from the verse although the page stands on it: put it right. */
  const settle = useCallback(() => {
    const voice = voiceRef.current
    if (voice && atRef.current && !sameRef(atRef.current, voice) && standsOn(voice)) move(voice, false)
  }, [move, standsOn])

  // --- the tint -------------------------------------------------------------------------------
  const paint = useCallback(
    (unit: PlanUnit | null) => {
      const shown = unit !== null && optionsRef.current.book?.key === unit.book
      const el = shown
        ? scrollRef.current?.querySelector(
            unit.verse === 0
              ? `[data-chapter-head="${unit.chapter}"]`
              : `[data-c="${unit.chapter}"][data-v="${unit.verse}"]`
          )
        : null
      if (paintedRef.current !== el) paintedRef.current?.removeAttribute('data-audio-now')
      el?.setAttribute('data-audio-now', '')
      paintedRef.current = el ?? null
    },
    [scrollRef]
  )

  // A book or language change mounts every verse anew.
  useLayoutEffect(() => {
    paint(player.getState().unit)
  }, [book, lang, paint])

  // --- ready before the tap ----------------------------------------------------------------------
  const dropPreparation = useCallback(() => {
    const p = preparationRef.current
    preparationRef.current = null
    if (!p) return
    p.over = true
    if (p.handle) player.discard(p.handle)
  }, [])

  const prepareFrom = useCallback(
    (ref: NtRef) => {
      if (preparationRef.current && sameRef(preparationRef.current.ref, ref)) return
      dropPreparation()
      const planning = planSession(loadNtAudioBook, ref)
      const p: Preparation = { ref, planning, plan: null, handle: null, over: false }
      preparationRef.current = p
      planning.then(
        async (plan) => {
          p.plan = plan
          if (p.over) return
          try {
            const handle = await player.prepare(plan)
            if (p.over) player.discard(handle)
            else p.handle = handle
          } catch {
            // Offline, or saving data: the tap starts the bare plan, and may fetch.
          }
        },
        () => {
          // No list. Forgotten, so that the tap tries again.
          if (preparationRef.current === p) preparationRef.current = null
        }
      )
    },
    [dropPreparation]
  )

  /** Make ready the session from wherever the reader is by then. */
  const schedulePreparation = useCallback(
    (delay: number) => {
      if (prepareTimerRef.current) clearTimeout(prepareTimerRef.current)
      prepareTimerRef.current = setTimeout(() => {
        prepareTimerRef.current = null
        if (atRef.current && !player.isActive()) prepareFrom(atRef.current)
      }, delay)
    },
    [prepareFrom]
  )

  const ready = book !== null && book.key === bookKey
  useEffect(() => {
    if (!ready) return
    schedulePreparation(preparedOnceRef.current ? PREPARE_DELAY_MS : 0)
    preparedOnceRef.current = true
  }, [ready, bookKey, current, schedulePreparation])

  // --- the tap ---------------------------------------------------------------------------------------
  const startHere = useCallback(() => {
    const at = atRef.current
    if (!at) return
    const prepared = preparationRef.current
    const p = prepared && sameRef(prepared.ref, at) ? prepared : null
    if (p) {
      preparationRef.current = null
      p.over = true
    } else {
      dropPreparation()
    }
    voiceRef.current = at
    heardRef.current = 0
    // With nothing ready the player gets the promise: it unlocks the sound in this tap and
    // starts when the plan is there.
    player.start(p?.handle ?? p?.plan ?? p?.planning ?? planSession(loadNtAudioBook, at))
  }, [dropPreparation])

  const toggle = useCallback(() => {
    const { status } = player.getState()
    if (status === 'playing' || status === 'loading') player.pause()
    else if (status === 'paused' && voiceRef.current && standsOn(voiceRef.current)) player.resume()
    else startHere()
  }, [standsOn, startHere])

  // --- following the voice -----------------------------------------------------------------------------
  useEffect(() => {
    const onUnit = (unit: PlanUnit | null) => {
      // At the first unit this is the verse of the tap. Its audio may have been long in
      // coming, and a reader who has scrolled on by then is not pulled back either.
      const follows = voiceRef.current !== null && standsOn(voiceRef.current)
      paint(unit)
      // A book's title belongs to no verse; the reader moves with what comes after it.
      if (!unit) return
      const { book: text } = optionsRef.current
      const firstVerse = (text?.key === unit.book && text.chapters[String(unit.chapter)]?.[0]?.v) || 1
      const voice = { book: unit.book, chapter: unit.chapter, verse: unit.verse || firstVerse }
      voiceRef.current = voice
      if (!follows) return
      const smooth = !document.hidden && !matchMedia('(prefers-reduced-motion: reduce)').matches
      move(voice, smooth)
      if (Date.now() - lastFlushRef.current > PLAYING_FLUSH_MS) setFlushes((n) => n + 1)
      if (settleTimerRef.current) clearTimeout(settleTimerRef.current)
      settleTimerRef.current = smooth ? setTimeout(settle, SETTLE_MS) : null
    }

    let { status } = player.getState()
    const onState = () => {
      const before = status
      status = player.getState().status
      if (status === before || status === 'playing' || status === 'loading') return
      // Paused, over, or failed: write down where the reader is.
      settle()
      setFlushes((n) => n + 1)
      if (status !== 'paused') {
        paint(null)
        schedulePreparation(PREPARE_DELAY_MS)
      }
    }

    const credit = (seconds: number) => {
      heardRef.current += seconds
      creditReadingTime(NT_TIMER_KEY, optionsRef.current.dateStr, seconds * 1000)
    }

    const onEnded = ({ plan, next }: { plan: SessionPlan; next: NtRef | null }) => {
      // The shortest sessions last five minutes to the second, like the timer. One that was
      // heard in full must not leave it standing at 0:01.
      const uncounted = plan.seconds - heardRef.current
      if (uncounted > 0 && uncounted <= UNCOUNTED_MAX_S) credit(uncounted)
      // Scrolled away: the page, and the bookmark with it, stays where the user put it.
      if (!next || !voiceRef.current || !standsOn(voiceRef.current)) return
      voiceRef.current = next
      move(next, false)
      setFlushes((n) => n + 1)
      prepareFrom(next)
      // On a tall screen `next` may be among the verses that never reach the top.
      settleTimerRef.current = setTimeout(settle, SETTLE_MS)
    }

    const onVisibility = () => {
      if (!player.isActive()) return
      if (document.hidden) optionsRef.current.flushPending()
      else if (voiceRef.current && standsOn(voiceRef.current)) move(voiceRef.current, false)
    }

    const unsubscribe = [
      player.on('unit', onUnit),
      player.on('ended', onEnded),
      player.on('played', credit),
      player.subscribe(onState),
    ]
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      // First, while the last seconds heard still reach the timer. The bookmark is written
      // by the reader's own clean-up.
      player.stop()
      for (const off of unsubscribe) off()
      dropPreparation()
      if (settleTimerRef.current) clearTimeout(settleTimerRef.current)
      if (prepareTimerRef.current) clearTimeout(prepareTimerRef.current)
    }
  }, [dropPreparation, move, paint, prepareFrom, schedulePreparation, settle, standsOn])

  // The anchor also strays while the last verses of a book are read (see `standsOn`).
  useEffect(() => {
    if (player.isActive()) settle()
  }, [current, settle])

  // --- a book the audio did not ask for ------------------------------------------------------------------
  const shownBookRef = useRef(bookKey)
  useEffect(() => {
    if (shownBookRef.current === bookKey) return
    shownBookRef.current = bookKey
    const asked = openingBookRef.current === bookKey
    openingBookRef.current = null
    if (!asked && player.isActive()) player.stop()
  }, [bookKey])

  return toggle
}
