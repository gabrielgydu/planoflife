// The listening session: which files to play, from where to where, for a starting verse.
//
// Pure — no browser API and no clock — and loadable by plain Node (`.ts` extensions,
// erasable syntax only), so scripts/nt/test-audio-plan.mjs runs it over every verse of
// the real lists. The only async thing about it is that a book's list has to be loaded.

import { NT_FIRST_BOOK, getNtBook, nextNtBook } from '../books.ts'
import type { NtAudioBook, NtAudioUnit } from './index.ts'

/** Flag 1: a session may end after this unit. */
export const UNIT_STOP = 1
/** Flag 2: no clean pause before this unit, so a session cannot start on it. */
export const UNIT_NO_CUT = 2

/** A session is never shorter than this, unless the New Testament ends first. */
export const SESSION_MIN_S = 300
/** …and it goes on to the end of the chapter when that comes no later than this. */
export const SESSION_CHAPTER_MAX_S = 420
/**
 * A session that stops inside a file stops this long before the next verse's start.
 * That start lies ~0.12 s ahead of the voice in a pause of at least 1.15 s, so this is
 * well inside the silence on both sides.
 */
export const END_BEFORE_NEXT_S = 0.4
/**
 * A session that starts inside a file, after a verse that ends a sentence, starts this
 * long before the verse's own start. The list's start lies only ~0.12 s ahead of the
 * voice, and a car's Bluetooth swallows the first fraction of a second. The pause after a
 * sentence is long enough to hold it; after any other verse it may not be, and the end of
 * that verse would be heard.
 */
export const LEAD_IN_S = 0.5

export interface NtRef {
  book: string
  chapter: number
  /** 0 = the chapter's spoken "Capítulo N.". */
  verse: number
}

export interface PlanSegment {
  f: string
  /** Second in the file at which it starts playing. */
  from: number
  /** Second at which it stops; null = play the file to its end. */
  to: number | null
  /** What it really plays: (to ?? length) − from. */
  seconds: number
  book: string
}

export interface PlanUnit {
  book: string
  chapter: number
  /** 0 = "Capítulo N.". */
  verse: number
  /** Index into `segments`. A segment with no units is a spoken book title. */
  seg: number
  /** Second in the file at which it starts; for the session's first unit, where that starts. */
  at: number
  /** Second in the session at which it starts. */
  offset: number
}

export interface SessionPlan {
  segments: PlanSegment[]
  units: PlanUnit[]
  seconds: number
  /** The unit it really starts on: verse 0 when that is the chapter's heading. */
  start: NtRef
  /** The last verse read. */
  last: NtRef
  /** The first verse not read; null at the end of the New Testament. */
  next: NtRef | null
}

export interface PlanOptions {
  minSeconds?: number
  chapterMaxSeconds?: number
}

export type LoadAudioBook = (key: string) => Promise<NtAudioBook | undefined>

/** A place where the session could end: right after `book.chunks[chunk].u[unit]`. */
interface End {
  book: NtAudioBook
  chunk: number
  unit: number
  to: number | null
  /** Seconds played when it ends here. */
  seconds: number
  /** How many units and segments the session then has. */
  units: number
  segments: number
}

// Sums of two-decimal numbers pick up float noise; nobody needs more than milliseconds.
const ms = (seconds: number) => Math.round(seconds * 1000) / 1000

async function mustLoad(loadBook: LoadAudioBook, key: string): Promise<NtAudioBook> {
  const book = await loadBook(key)
  if (!book || book.chunks.length === 0) throw new Error(`No audio list for ${key}`)
  return book
}

/** The candidate closest to `wanted`; the earlier one on a tie. */
function nearest(values: number[], wanted: number): number {
  return values.reduce((best, v) => (Math.abs(v - wanted) < Math.abs(best - wanted) ? v : best))
}

/** Where a session asked to start on this verse really starts. */
function locate(book: NtAudioBook, chapter: number, verse: number): { chunk: number; unit: number } {
  // A stale bookmark may name a chapter or verse that is not there.
  const c = nearest(book.chunks.map((chunk) => chunk.c), chapter)
  const verses = book.chunks
    .filter((chunk) => chunk.c === c)
    .flatMap((chunk) => chunk.u.map((u) => u[0]))
    .filter((v) => v > 0)
  const v = nearest(verses, verse)
  const chunk = book.chunks.findIndex((x) => x.c === c && x.u.some((u) => u[0] === v))
  const units = book.chunks[chunk].u
  let unit = units.findIndex((u) => u[0] === v)
  // No clean pause to start in: go back to the nearest one. The start of the file is one.
  while (unit > 0 && units[unit][2] & UNIT_NO_CUT) unit--
  // A chapter's first verse starts on the "Capítulo N." before it.
  if (unit > 0 && units[unit - 1][0] === 0) unit--
  return { chunk, unit }
}

/** The second at which a session that starts on this unit begins in its file. */
function startSecond(units: NtAudioUnit[], unit: number): number {
  if (unit === 0) return 0
  const at = units[unit][1]
  return units[unit - 1][2] & UNIT_STOP ? ms(Math.max(0, at - LEAD_IN_S)) : at
}

/** The first verse after an end, skipping "Capítulo N."; null after the last one. */
async function verseAfter(loadBook: LoadAudioBook, end: End): Promise<NtRef | null> {
  let { book, chunk } = end
  let unit = end.unit + 1
  for (;;) {
    const file = book.chunks[chunk]
    for (; unit < file.u.length; unit++) {
      if (file.u[unit][0] > 0) return { book: book.key, chapter: file.c, verse: file.u[unit][0] }
    }
    unit = 0
    chunk++
    if (chunk === book.chunks.length) {
      const following = nextNtBook(book.key)
      if (!following) return null
      book = await mustLoad(loadBook, following.key)
      chunk = 0
    }
  }
}

/**
 * Plan the session that starts on a verse: about five minutes, never less, ending with
 * a sentence — or with the chapter, when the chapter ends soon enough.
 *
 * Rejects only when a list cannot be loaded.
 */
export async function planSession(
  loadBook: LoadAudioBook,
  start: NtRef,
  options: PlanOptions = {}
): Promise<SessionPlan> {
  const minSeconds = options.minSeconds ?? SESSION_MIN_S
  const chapterMax = options.chapterMaxSeconds ?? SESSION_CHAPTER_MAX_S

  // An unknown book opens at the start of the New Testament, as the reader does.
  const from = getNtBook(start.book) ? start : { book: NT_FIRST_BOOK.key, chapter: 1, verse: 1 }
  let book = await mustLoad(loadBook, from.book)
  let { chunk, unit: firstUnit } = locate(book, from.chapter, from.verse)

  const segments: PlanSegment[] = []
  const units: PlanUnit[] = []
  let elapsed = 0

  const addTitle = () => {
    const { f, d } = book.title
    segments.push({ f, from: 0, to: null, seconds: d, book: book.key })
    elapsed += d
  }
  if (chunk === 0 && firstUnit === 0) addTitle()

  // The first place where the session may end. It is taken unless its chapter turns out
  // to end by `chapterMax`, so the walk goes on until one of the two is known.
  let candidate: End | null = null
  let end: End | null = null

  while (!end) {
    const file = book.chunks[chunk]
    const fileFrom = startSecond(file.u, firstUnit)
    const closesChapter = book.chunks[chunk + 1]?.c !== file.c
    segments.push({ f: file.f, from: fileFrom, to: null, seconds: ms(file.d - fileFrom), book: book.key })

    let here: End | null = null
    for (let i = firstUnit; i < file.u.length && !end; i++) {
      const [verse, listed, flags] = file.u[i]
      // The lead-in belongs to the first unit, so that the player names it from the start.
      const at = i === firstUnit ? fileFrom : listed
      const isLast = i === file.u.length - 1
      const to = isLast ? null : ms(file.u[i + 1][1] - END_BEFORE_NEXT_S)
      units.push({
        book: book.key,
        chapter: file.c,
        verse,
        seg: segments.length - 1,
        at,
        offset: ms(elapsed + at - fileFrom),
      })
      here = {
        book,
        chunk,
        unit: i,
        to,
        seconds: ms(elapsed + (to ?? file.d) - fileFrom),
        units: units.length,
        segments: segments.length,
      }
      if (!candidate && flags & UNIT_STOP && here.seconds >= minSeconds) candidate = here
      if (!candidate) continue
      if (here.seconds > chapterMax) end = candidate
      else if (isLast && closesChapter) end = here
    }
    if (end) break

    elapsed += file.d - fileFrom
    firstUnit = 0
    chunk++
    if (chunk === book.chunks.length) {
      const following = nextNtBook(book.key)
      if (!following) {
        end = here // the last verse of the Apocalypse
        break
      }
      book = await mustLoad(loadBook, following.key)
      chunk = 0
      addTitle()
    }
  }
  if (!end) throw new Error('The audio list holds an empty file')

  units.length = end.units
  segments.length = end.segments
  const lastSegment = segments[segments.length - 1]
  lastSegment.to = end.to
  if (end.to !== null) lastSegment.seconds = ms(end.to - lastSegment.from)

  const ref = (u: PlanUnit): NtRef => ({ book: u.book, chapter: u.chapter, verse: u.verse })
  return {
    segments,
    units,
    seconds: end.seconds,
    start: ref(units[0]),
    last: ref(units[units.length - 1]),
    next: await verseAfter(loadBook, end),
  }
}
