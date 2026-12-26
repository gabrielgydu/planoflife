// Tests of planSession (src/data/nt/audio/plan.ts) on the real lists of the recorded
// New Testament, plus a small made-up book for the rules that need exact numbers.
//
//   node scripts/nt/test-audio-plan.mjs
//
// Reads src/data/nt/audio/books/*.json from disk; no network, no app data.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { NT_BOOKS } from '../../src/data/nt/books.ts'
import { LEAD_IN_S, planSession, UNIT_NO_CUT as NO_CUT, UNIT_STOP as STOP } from '../../src/data/nt/audio/plan.ts'

const BOOKS_DIR = new URL('../../src/data/nt/audio/books/', import.meta.url)
const EPS = 0.002

const missing = NT_BOOKS.filter((b) => !existsSync(new URL(`${b.key}.json`, BOOKS_DIR)))
if (missing.length > 0) {
  console.error(`Missing audio lists: ${missing.map((b) => b.key).join(', ')}`)
  process.exit(1)
}

const LISTS = new Map(
  NT_BOOKS.map((b) => [b.key, JSON.parse(readFileSync(new URL(`${b.key}.json`, BOOKS_DIR), 'utf8'))])
)
const load = async (key) => LISTS.get(key)
const at = (book, chapter, verse) => ({ book, chapter, verse })
const plan = (book, chapter, verse) => planSession(load, at(book, chapter, verse))
const near = (a, b, message) => assert.ok(Math.abs(a - b) <= EPS, `${message ?? ''} ${a} != ${b}`)

/** Every verse of the New Testament in reading order, with the file it lies in. */
const VERSES = NT_BOOKS.flatMap(({ key }) =>
  LISTS.get(key).chunks.flatMap((chunk) =>
    chunk.u.flatMap(([verse, start, flags], i) =>
      verse > 0 ? [{ book: key, chapter: chunk.c, verse, start, flags, chunk, i }] : []
    )
  )
)
const refKey = (r) => `${r.book} ${r.chapter},${r.verse}`
const ORDER = new Map(VERSES.map((v, i) => [refKey(v), i]))

/** Seconds from the start of a verse to the end of its chapter. */
function toChapterEnd({ book, chapter, chunk, start }) {
  const files = LISTS.get(book).chunks.filter((x) => x.c === chapter)
  return files.slice(files.indexOf(chunk)).reduce((sum, x) => sum + x.d, 0) - start
}

/** Where a session that starts on this verse should begin in its file. */
const beginsAt = ({ chunk, i, start }) =>
  chunk.u[i - 1][2] & STOP ? Math.max(0, start - LEAD_IN_S) : start

/** What must hold for every plan, whatever its start. */
function check(p, asked) {
  const where = `from ${refKey(asked)}`
  assert.ok(p.segments.length > 0 && p.units.length > 0, where)
  near(p.seconds, p.segments.reduce((s, x) => s + x.seconds, 0), `${where}: sum of the segments`)

  const segStart = []
  let elapsed = 0
  p.segments.forEach((seg, i) => {
    segStart.push(elapsed)
    elapsed += seg.seconds
    assert.ok(seg.seconds > 0, `${where}: empty segment`)
    if (i > 0) assert.equal(seg.from, 0, `${where}: later segments start at 0`)
    if (i < p.segments.length - 1) assert.equal(seg.to, null, `${where}: only the last may stop early`)
    const book = LISTS.get(seg.book)
    const d = seg.f === book.title.f ? book.title.d : book.chunks.find((x) => x.f === seg.f).d
    near(seg.seconds, (seg.to ?? d) - seg.from, `${where}: seconds of ${seg.f}`)
    if (seg.f === book.title.f) assert.ok(!p.units.some((u) => u.seg === i), `${where}: units in a title`)
  })

  // The first unit is named from the first moment, and the lead-in only follows a stop.
  const [first] = p.units
  const { from, f } = p.segments[first.seg]
  assert.equal(first.at, from, `${where}: at of the first unit`)
  const { u } = LISTS.get(first.book).chunks.find((x) => x.f === f)
  const i = u.findIndex(([verse]) => verse === first.verse)
  near(from, i === 0 ? 0 : beginsAt({ chunk: { u }, i, start: u[i][1] }), `${where}: from`)
  if (i > 0) assert.ok(from > u[i - 1][1], `${where}: starts inside the verse before`)

  // Strictly increasing reading order: no verse skipped, none twice.
  let previous = null
  for (const u of p.units) {
    near(u.offset, segStart[u.seg] + u.at - p.segments[u.seg].from, `${where}: offset of ${refKey(u)}`)
    if (u.verse === 0) continue
    const i = ORDER.get(refKey(u))
    if (previous !== null) assert.equal(i, previous + 1, `${where}: order at ${refKey(u)}`)
    previous = i
  }

  assert.equal(refKey(p.start), refKey(p.units[0]), where)
  assert.equal(refKey(p.last), refKey(p.units.at(-1)), where)
  const next = VERSES[ORDER.get(refKey(p.last)) + 1]
  assert.equal(p.next && refKey(p.next), next ? refKey(next) : null, `${where}: next`)
  if (p.next) assert.ok(p.seconds >= 300, `${where}: only ${p.seconds} s`)

  // It ends where a session may end, inside the silence.
  const last = VERSES[ORDER.get(refKey(p.last))]
  assert.ok(last.flags & STOP, `${where}: ends on ${refKey(last)}, which is no stop`)
  const after = last.chunk.u[last.i + 1]
  const { to } = p.segments.at(-1)
  if (!after) assert.equal(to, null, `${where}: plays the file to its end`)
  else {
    near(to, after[1] - 0.4, `${where}: to`)
    assert.ok(to > last.start, `${where}: stops before its last verse`)
    assert.ok(!(after[2] & NO_CUT), `${where}: no clean pause after ${refKey(last)}`)
  }
}

// --- a made-up book, for the exact numbers ---------------------------------------------

const verses = (n, step, flags = {}) =>
  Array.from({ length: n }, (_, i) => [i + 1, 3 + i * step, flags[i + 1] ?? 1])
const madeUp = (chunks) => async (key) =>
  key === 'Rev' ? { key, title: { f: 't', d: 3 }, chunks } : undefined

test('fixture: a chapter that ends at 420 s is read to its end, one that ends later is not', async () => {
  // Title 3 s, then a file of verses every 10 s: verse n ends at 3 + 3 + 10n − 0.4.
  const chapter = (d) => madeUp([{ f: 'a', c: 1, d, u: [[0, 0, 0], ...verses(41, 10)] }])
  const whole = await planSession(chapter(417), at('Rev', 1, 1))
  assert.equal(whole.seconds, 420)
  assert.equal(whole.segments.at(-1).to, null)
  const cut = await planSession(chapter(417.01), at('Rev', 1, 1))
  // Verse 29 ends at 295.6 and verse 30 at 305.6.
  assert.equal(cut.last.verse, 30)
  assert.equal(cut.segments.at(-1).to, 302.6)
  assert.equal(cut.seconds, 305.6)
  assert.equal(cut.next.verse, 31)
})

test('fixture: five minutes are what is really played, not the start of the next verse', async () => {
  // From verse 2 (at 13, less the lead-in) verse 31 ends at 312.6, which is 300.1 s away.
  const p = await planSession(
    madeUp([{ f: 'a', c: 1, d: 900, u: [[0, 0, 0], ...verses(80, 10)] }]),
    at('Rev', 1, 2)
  )
  assert.equal(p.segments[0].from, 12.5)
  assert.equal(p.last.verse, 31)
  assert.equal(p.seconds, 300.1)
  // Without the lead-in it is 299.6 s away: not enough, although the next start is at 300.
  const short = await planSession(
    madeUp([{ f: 'a', c: 1, d: 900, u: [[0, 0, 0], ...verses(80, 10, { 1: 0 })] }]),
    at('Rev', 1, 2)
  )
  assert.equal(short.last.verse, 32)
  assert.equal(short.seconds, 309.6)
})

test('fixture: a lead-in after a verse that ends a sentence, and only there', async () => {
  const load = madeUp([{ f: 'a', c: 1, d: 900, u: [[0, 0, 0], ...verses(80, 10, { 7: 0 })] }])
  const after = await planSession(load, at('Rev', 1, 7)) // verse 6 ends a sentence
  assert.equal(after.segments[0].from, 62.5)
  assert.deepEqual([after.units[0].verse, after.units[0].at, after.units[0].offset], [7, 62.5, 0])
  assert.deepEqual([after.units[1].at, after.units[1].offset], [73, 10.5])
  const without = await planSession(load, at('Rev', 1, 8)) // verse 7 does not
  assert.equal(without.segments[0].from, 73)
  assert.deepEqual([without.units[0].at, without.units[0].offset], [73, 0])
})

test('fixture: verses without the stop flag are not an end; a no-cut start goes back', async () => {
  const p = await planSession(
    madeUp([{ f: 'a', c: 1, d: 900, u: [[0, 0, 0], ...verses(80, 10, { 5: 3, 6: 2, 33: 0, 34: 0, 35: 0, 36: 0 })] }]),
    at('Rev', 1, 6)
  )
  assert.equal(p.start.verse, 4)
  assert.equal(p.segments[0].from, 32.5)
  assert.equal(p.last.verse, 37)
})

test('a list that cannot be loaded rejects', async () => {
  await assert.rejects(planSession(async () => undefined, at('Matt', 1, 1)))
})

// --- the real lists -----------------------------------------------------------------------

test('the lists hold every book, 7953 verses', () => {
  assert.equal(LISTS.size, 27)
  assert.equal(VERSES.length, 7953)
  assert.equal(ORDER.size, 7953)
})

test('middle of a long chapter: ends on a stop, 0.4 s before the next verse', async () => {
  // More than 420 s from the end of the chapter, so the session cannot go to its end.
  const starts = VERSES.filter(
    (v) => v.i > 1 && !(v.flags & NO_CUT) && v.chunk.u[v.i - 1][0] > 0 && toChapterEnd(v) > 421
  )
  assert.ok(starts.length > 100)
  let insideAFile = 0
  for (const start of starts) {
    const p = await plan(start.book, start.chapter, start.verse)
    assert.equal(refKey(p.start), refKey(start))
    near(p.segments[0].from, beginsAt(start))
    assert.ok(p.seconds >= 300)
    assert.equal(p.last.chapter, start.chapter)
    const { chunk, i, flags } = VERSES[ORDER.get(refKey(p.last))]
    assert.ok(flags & STOP)
    const { to } = p.segments.at(-1)
    if (i === chunk.u.length - 1) {
      assert.equal(to, null) // the session happens to end with a file
    } else {
      near(to, chunk.u[i + 1][1] - 0.4)
      insideAFile++
    }
  }
  assert.ok(insideAFile > 100, `only ${insideAFile} sessions stop inside a file`)
})

test('chapter that ends between 300 and 420 s: ends with it', async () => {
  const starts = VERSES.filter((v) => {
    if (v.flags & NO_CUT || v.i === 0 || v.chunk.u[v.i - 1][0] === 0) return false
    const left = toChapterEnd(v)
    return left > 301 && left < 419
  })
  assert.ok(starts.length > 100)
  for (const start of starts) {
    const p = await plan(start.book, start.chapter, start.verse)
    near(p.seconds, toChapterEnd(start) + start.start - beginsAt(start), refKey(start))
    assert.equal(p.segments.at(-1).to, null)
    assert.equal(p.last.chapter, start.chapter)
    assert.ok(!p.next || p.next.chapter !== start.chapter || p.next.book !== start.book)
  }
})

test("a chapter's first verse starts on its Capítulo N.", async () => {
  const p = await plan('John', 18, 1)
  assert.equal(refKey(p.start), 'John 18,0')
  assert.equal(p.segments[0].from, 0)
  assert.equal(p.units[0].offset, 0)
  assert.equal(p.units[1].verse, 1)
})

test('Matt 1,1: the title comes first, as a segment without units', async () => {
  const p = await plan('Matt', 1, 1)
  const { title } = LISTS.get('Matt')
  assert.deepEqual(p.segments[0], { f: title.f, from: 0, to: null, seconds: title.d, book: 'Matt' })
  assert.equal(p.units[0].seg, 1)
  near(p.units[0].offset, title.d)
  const second = await plan('Matt', 1, 2)
  assert.notEqual(second.segments[0].f, title.f)
})

test('end of 1 John: on through 2 and 3 John into Jude, each with its title', async () => {
  const p = await plan('1John', 5, 20)
  check(p, at('1John', 5, 20))
  const titles = p.segments.filter((s) => s.f === LISTS.get(s.book).title.f).map((s) => s.book)
  assert.deepEqual(titles, ['2John', '3John', 'Jude'])
  assert.equal(p.last.book, 'Jude')
  for (const [i, s] of p.segments.entries()) {
    if (i > 0 && s.book !== p.segments[i - 1].book) assert.equal(s.f, LISTS.get(s.book).title.f)
  }
})

test('last verses of the Apocalypse: a short session with nothing after it', async () => {
  const p = await plan('Rev', 22, 20)
  assert.ok(p.seconds < 60)
  assert.equal(p.next, null)
  assert.equal(p.segments.at(-1).to, null)
  assert.equal(refKey(p.last), refKey(VERSES.at(-1)))
})

test('verses with no clean pause before them start on an earlier unit of the same file', async () => {
  const noCut = VERSES.filter((v) => v.flags & NO_CUT)
  assert.ok(noCut.length > 0)
  for (const v of noCut) {
    const p = await plan(v.book, v.chapter, v.verse)
    assert.notEqual(refKey(p.start), refKey(v))
    assert.equal(p.segments.find((s) => s.f !== LISTS.get(s.book).title.f).f, v.chunk.f)
    const unit = v.chunk.u.find((u) => u[0] === p.start.verse)
    assert.ok(!(unit[2] & NO_CUT))
    assert.ok(unit[1] < v.start)
    assert.ok(p.units.some((u) => u.verse === v.verse), 'the asked verse is read')
  }
})

test('a verse, chapter or book that does not exist is clamped', async () => {
  const lastOfJohn3 = VERSES.filter((v) => v.book === 'John' && v.chapter === 3).at(-1)
  assert.deepEqual(await plan('John', 3, 999), await plan('John', 3, lastOfJohn3.verse))
  assert.equal(refKey((await plan('John', 99, 1)).start), 'John 21,0')
  assert.equal(refKey((await plan('John', 0, 1)).start), 'John 1,0')
  assert.equal(refKey((await plan('John', 3, 0)).start), 'John 3,0')
  assert.equal(refKey((await plan('Tobit', 4, 5)).start), 'Matt 1,0')
})

test('every verse of the New Testament as a start', async () => {
  let longest = null
  let shortest = null
  let mostFiles = 0
  let toTheEnd = 0
  let total = 0
  for (const v of VERSES) {
    const p = await plan(v.book, v.chapter, v.verse)
    check(p, v)
    total += p.seconds
    mostFiles = Math.max(mostFiles, p.segments.length)
    if (!longest || p.seconds > longest.seconds) longest = { from: refKey(v), seconds: p.seconds, last: refKey(p.last) }
    if (!p.next) toTheEnd++
    else if (!shortest || p.seconds < shortest.seconds)
      shortest = { from: refKey(v), seconds: p.seconds, last: refKey(p.last) }
  }
  const show = (x) => `${x.seconds.toFixed(1)} s, from ${x.from} to ${x.last}`
  console.log(`  starts: ${VERSES.length}; average ${(total / VERSES.length).toFixed(1)} s; most files ${mostFiles}`)
  console.log(`  longest: ${show(longest)}`)
  console.log(`  shortest (not reaching the end of the NT): ${show(shortest)}`)
  console.log(`  sessions that reach the end of the NT: ${toTheEnd}`)
  assert.ok(longest.seconds < 480, `longest session: ${show(longest)}`)
})
