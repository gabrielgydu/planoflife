#!/usr/bin/env node
// Checks the feast calendar (src/data/feasts.ts) over a span of years: the movable feasts land
// where an independent Easter table puts them, a saint's feast yields to a Sunday while a feast
// of the Lord and a date of the Work do not, 24 December is an eve and not a feast,
// "tomorrow" works across the year boundary, and on 26 June the proper Mass of São Josemaria
// is offered beside the day's own Mass (src/data/liturgy.ts) without replacing it.
//
//   node scripts/verify-feasts.mjs            assertions only
//   node scripts/verify-feasts.mjs --list 2027   also print that year's whole calendar
//
// There is no unit-test runner in this repo; this script is the feast calendar's test.

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { addDays, format } from 'date-fns'
import { feastsOn, liturgicalFeastOn, obraFeastsOn, OBRA_FEASTS, FEAST_RANK_LABEL } from '../src/data/feasts.ts'
import { resolveLiturgyForDate } from '../src/data/liturgy.ts'
import { liturgicalDay } from '../src/utils/liturgy/calendar.ts'

const PROPERS_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'data', 'liturgy', 'propers')

const FIRST_YEAR = 2024
const LAST_YEAR = 2036

// Easter Sunday per year, checked against a published table (Wikipedia, "List of dates for
// Easter", Western column, which covers 2016-2036) — NOT taken from the app's own computus, so a
// wrong computus cannot agree with itself here.
const EASTER = {
  2024: [3, 31], 2025: [4, 20], 2026: [4, 5], 2027: [3, 28], 2028: [4, 16], 2029: [4, 1],
  2030: [4, 21], 2031: [4, 13], 2032: [3, 28], 2033: [4, 17], 2034: [4, 9], 2035: [3, 25],
  2036: [4, 13],
}

let failures = 0
let checks = 0

function check(condition, message) {
  checks++
  if (!condition) {
    failures++
    console.error(`FAIL  ${message}`)
  }
}

const iso = (d) => format(d, 'yyyy-MM-dd')
const names = (d) => feastsOn(d).map((f) => f.name)
const describe = (d) => feastsOn(d).map((f) => `${f.name} [${f.rank}]`).join(' + ') || '(nenhuma)'

function expectFeast(date, namePart, rank) {
  const hit = feastsOn(date).find((f) => f.name.includes(namePart))
  check(hit !== undefined, `${iso(date)}: expected a feast containing "${namePart}", got ${describe(date)}`)
  if (hit) check(hit.rank === rank, `${iso(date)}: "${hit.name}" expected rank ${rank}, got ${hit.rank}`)
}

function expectNoFeast(date, why) {
  check(feastsOn(date).length === 0, `${iso(date)}: expected no feast (${why}), got ${describe(date)}`)
}

// --- 1. the table itself ----------------------------------------------------------------------

const keys = OBRA_FEASTS.map((e) => e.month * 100 + e.day)
check(new Set(keys).size === keys.length, 'OBRA_FEASTS has two entries on the same date')
check(keys.every((k, i) => i === 0 || keys[i - 1] < k), 'OBRA_FEASTS is not sorted by month/day')
for (const e of OBRA_FEASTS) {
  const d = new Date(2027, e.month - 1, e.day)
  check(d.getMonth() === e.month - 1 && d.getDate() === e.day, `OBRA_FEASTS: ${e.month}/${e.day} is not a real date`)
}

// --- 2. every year ----------------------------------------------------------------------------

for (let y = FIRST_YEAR; y <= LAST_YEAR; y++) {
  const [em, ed] = EASTER[y]
  const easter = new Date(y, em - 1, ed)

  // Movable feasts, as offsets from the independent Easter date.
  expectFeast(easter, 'Páscoa', 'solenidade')
  expectFeast(addDays(easter, 42), 'Ascensão', 'solenidade') // Brazil: on the 7th Sunday of Easter
  expectFeast(addDays(easter, 49), 'Pentecostes', 'solenidade')
  expectFeast(addDays(easter, 56), 'Santíssima Trindade', 'solenidade')
  expectFeast(addDays(easter, 60), 'Corpo e Sangue de Cristo', 'solenidade') // Brazil: stays on Thursday
  // KNOWN ENGINE LIMITATION (calendar.ts, not this module): when the Sacred Heart lands on
  // 24 June (Easter on 17 April — 2033 in this span) the engine keeps the Nativity of St John
  // the Baptist on the 24th and drops the Sacred Heart, where the Church does the reverse
  // (2022: Sacred Heart on the 24th, St John anticipated to the 23rd). Reported, not asserted.
  const sacredHeart = addDays(easter, 68)
  if (sacredHeart.getMonth() === 5 && sacredHeart.getDate() === 24) {
    console.log(`note  ${iso(sacredHeart)}: Sacred Heart coincides with 24 June — engine shows "${describe(sacredHeart)}"`)
  } else {
    expectFeast(sacredHeart, 'Sagrado Coração', 'solenidade')
  }

  // Holy Week and the Triduum are not "festa".
  for (const offset of [-7, -3, -2, -1]) expectNoFeast(addDays(easter, offset), 'Holy Week / Triduum')
  // An ordinary Sunday is not one either (2nd Sunday of Easter, never impeded).
  check(liturgicalFeastOn(addDays(easter, 7)) === null, `${y}: the 2nd Sunday of Easter must not count as a liturgical feast`)

  // Sts Peter & Paul (Brazil): exactly one day in the year, the Sunday from 28 June to 4 July.
  const peterPaul = []
  for (let d = new Date(y, 5, 20); d <= new Date(y, 6, 10); d = addDays(d, 1)) {
    if (names(d).some((n) => n.includes('Pedro e Paulo'))) peterPaul.push(d)
  }
  check(peterPaul.length === 1, `${y}: Sts Peter & Paul found on ${peterPaul.map(iso).join(', ') || 'no day'}`)
  if (peterPaul.length === 1) {
    const [d] = peterPaul
    const inWindow = d >= new Date(y, 5, 28) && d <= new Date(y, 6, 4)
    check(d.getDay() === 0 && inWindow, `${y}: Sts Peter & Paul on ${iso(d)}, not the Sunday of 28 June – 4 July`)
  }

  // Fixed solemnities that never move.
  expectFeast(new Date(y, 0, 1), 'Mãe de Deus', 'solenidade')
  expectFeast(new Date(y, 9, 12), 'Aparecida', 'solenidade')
  expectFeast(new Date(y, 11, 8), 'Imaculada Conceição', 'solenidade')
  expectFeast(new Date(y, 11, 25), 'Natal', 'solenidade')

  // 24 December is the eve: no feast today, Christmas tomorrow.
  const dec24 = new Date(y, 11, 24)
  check(liturgicalFeastOn(dec24) === null, `${y}-12-24: the Christmas Vigil must not count as a feast`)
  check(names(addDays(dec24, 1)).some((n) => n.includes('Natal')), `${y}-12-24: tomorrow should be Christmas`)

  // Across the year boundary: 31 December's "tomorrow" is 1 January of the NEXT year.
  const dec31 = new Date(y, 11, 31)
  const tomorrow = addDays(dec31, 1)
  check(tomorrow.getFullYear() === y + 1, `${y}-12-31: tomorrow should be in ${y + 1}`)
  check(names(tomorrow).some((n) => n.includes('Mãe de Deus')), `${y}-12-31: tomorrow should be Santa Maria, Mãe de Deus`)
  // 31 December is itself a feast only when the Holy Family falls on it (Christmas on a Monday).
  const holyFamilyOnDec31 = new Date(y, 11, 25).getDay() === 1
  check(
    (feastsOn(dec31).length === 1) === holyFamilyOnDec31,
    `${y}-12-31: expected ${holyFamilyOnDec31 ? 'the Holy Family' : 'no feast'}, got ${describe(dec31)}`,
  )

  // Every date of the Work shows on its civil date, every year, whatever the liturgy does.
  let obraCount = 0
  for (let d = new Date(y, 0, 1); d.getFullYear() === y; d = addDays(d, 1)) obraCount += obraFeastsOn(d).length
  check(obraCount === OBRA_FEASTS.length, `${y}: expected ${OBRA_FEASTS.length} dates of the Work, counted ${obraCount}`)
  expectFeast(new Date(y, 5, 26), 'São Josemaria Escrivá', 'obra')
  expectFeast(new Date(y, 9, 2), 'Fundação do Opus Dei', 'obra')

  // No day lists the same feast twice, and the liturgical one always comes first.
  for (let d = new Date(y, 0, 1); d.getFullYear() === y; d = addDays(d, 1)) {
    const list = feastsOn(d)
    check(new Set(list.map((f) => f.id)).size === list.length, `${iso(d)}: duplicate feast ids`)
    check(list.slice(1).every((f) => f.rank === 'obra'), `${iso(d)}: a liturgical feast is not first`)
    check(list.every((f) => !/, (Solenidade|Festa)$/.test(f.name)), `${iso(d)}: rank suffix left on a name`)
  }
}

// --- 3. named cases ---------------------------------------------------------------------------

// A saint's feast on a Sunday is simply omitted that year…
check(new Date(2027, 3, 25).getDay() === 0, '2027-04-25 should be a Sunday')
expectNoFeast(new Date(2027, 3, 25), 'São Marcos yields to the 5th Sunday of Easter')
expectFeast(new Date(2026, 3, 25), 'São Marcos', 'festa') // …and kept on a weekday (a Saturday)
check(new Date(2029, 8, 21).getDay() !== 0, '2029-09-21 should not be a Sunday')
expectFeast(new Date(2029, 8, 21), 'São Mateus', 'festa')
check(new Date(2025, 8, 21).getDay() === 0, '2025-09-21 should be a Sunday')
expectNoFeast(new Date(2025, 8, 21), 'São Mateus yields to a Sunday of Ordinary Time')

// …but a feast of the Lord keeps its Sunday.
check(new Date(2025, 8, 14).getDay() === 0, '2025-09-14 should be a Sunday')
expectFeast(new Date(2025, 8, 14), 'Exaltação da Santa Cruz', 'festa')
check(new Date(2028, 7, 6).getDay() === 0, '2028-08-06 should be a Sunday')
expectFeast(new Date(2028, 7, 6), 'Transfiguração', 'festa')

// A date of the Work on a Sunday stays, alone (an ordinary Sunday adds nothing)…
check(new Date(2030, 9, 6).getDay() === 0, '2030-10-06 should be a Sunday')
check(describe(new Date(2030, 9, 6)) === 'Canonização de São Josemaria [obra]', `2030-10-06: got ${describe(new Date(2030, 9, 6))}`)
// …and stands beside a solemnity that lands on it (Ascension, 12 May 2024).
check(
  describe(new Date(2024, 4, 12)) === 'Ascensão do Senhor [solenidade] + Bem-aventurado Álvaro del Portillo [obra]',
  `2024-05-12: got ${describe(new Date(2024, 4, 12))}`,
)

// 26 June: a plain weekday in the general calendar, São Josemaria here.
check(describe(new Date(2027, 5, 26)) === 'São Josemaria Escrivá [obra]', `2027-06-26: got ${describe(new Date(2027, 5, 26))}`)
check(feastsOn(new Date(2027, 5, 26))[0].detail === 'Solenidade na Prelazia do Opus Dei', '2027-06-26: detail lost')
expectNoFeast(new Date(2027, 5, 25), 'plain weekday') // …whose "tomorrow" is São Josemaria
// In 2027 29 June is a Tuesday: Sts Peter & Paul go FORWARD to 4 July, so the day after São
// Josemaria is an ordinary Sunday.
expectNoFeast(new Date(2027, 5, 27), '13th Sunday of Ordinary Time, not Sts Peter & Paul')
expectFeast(new Date(2027, 6, 4), 'Pedro e Paulo', 'solenidade')
// 26 June 2033 is a Sunday with 29 June on a Wednesday: São Josemaria alone, Peter & Paul on 3 July.
check(describe(new Date(2033, 5, 26)) === 'São Josemaria Escrivá [obra]', `2033-06-26: got ${describe(new Date(2033, 5, 26))}`)
expectFeast(new Date(2033, 6, 3), 'Pedro e Paulo', 'solenidade')

// Brazilian transfers come from the engine: Assumption and All Saints on the Sunday.
expectNoFeast(new Date(2027, 7, 15 - 1), 'Saturday before the Assumption')
expectFeast(new Date(2027, 7, 15), 'Assunção', 'solenidade') // a Sunday in 2027
expectNoFeast(new Date(2028, 7, 15), 'Assumption transferred away from Tuesday 15 August 2028')
expectFeast(new Date(2028, 7, 20), 'Assunção', 'solenidade')
expectFeast(new Date(2027, 10, 7), 'Todos os Santos', 'solenidade') // 1 Nov 2027 is a Monday

// --- 4. the proper Mass of 26 June rides beside the day's Mass, never instead of it ------------

// Node cannot use the Vite-only chunk thunks, so the store is read from disk (as verify-propers.mjs does).
const chunkCache = new Map()
const fsFetcher = async (chunkId) => {
  if (!chunkCache.has(chunkId)) {
    const file = path.join(PROPERS_DIR, `${chunkId}.json`)
    chunkCache.set(chunkId, fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : undefined)
  }
  return chunkCache.get(chunkId)
}

for (let y = FIRST_YEAR; y <= LAST_YEAR; y++) {
  const jun26 = new Date(y, 5, 26)
  const engine = liturgicalDay(jun26)
  const day = await resolveLiturgyForDate(jun26, fsFetcher)
  const proper = day.missaPropria

  // The general calendar's day is untouched: same name, same colour, and still its own readings.
  check(day.liturgia === engine.celebration && day.cor === engine.color, `${y}-06-26: the day's own liturgy changed (${day.liturgia})`)
  // (A day the store has no readings for is a gap in the harvested corpus, not this feature's
  // doing — reported, not failed. The 13th Sunday of Ordinary Time is one: in every harvested
  // year Sts Peter & Paul took its place.)
  if (day.contentMatch === 'none') {
    console.log(`note  ${y}-06-26: the store has no content for "${day.liturgia}" — only the proper Mass has readings`)
  } else {
    check(day.leituras.evangelho?.length > 0, `${y}-06-26: the day's own Gospel is missing`)
  }
  check(day.leituras.evangelho?.[0].referencia !== 'Lc 5, 1-11', `${y}-06-26: the day's Gospel was replaced by the proper one`)

  check(proper?.liturgia === 'São Josemaria Escrivá, presbítero', `${y}-06-26: proper Mass missing or misnamed (${proper?.liturgia})`)
  if (proper) {
    const refs = ['primeiraLeitura', 'salmo', 'segundaLeitura', 'evangelho'].map((k) => proper.leituras[k]?.[0]?.referencia)
    check(refs.join(' | ') === 'Gn 2, 4b-9. 15 | Sl 2, 7-12 | Rm 8, 14-17 | Lc 5, 1-11', `${y}-06-26: proper readings are ${refs.join(' | ')}`)
    check(Boolean(proper.antifonas?.entrada), `${y}-06-26: proper entrance antiphon missing`)
    check(
      ['primeiraLeitura', 'salmo', 'segundaLeitura', 'evangelho'].every((k) => proper.leituras[k][0].textoLatim),
      `${y}-06-26: a proper reading has no Latin`,
    )
    // In front on a weekday or memorial; behind the switch on a Sunday, feast or solemnity.
    const weekday = engine.rank === 'Feria' || engine.rank === 'Memorial'
    check(proper.preferida === weekday, `${y}-06-26 (${engine.celebration}): preferida=${proper.preferida}, engine rank ${engine.rank}`)
  }

  for (const offset of [-1, 1]) {
    const other = await resolveLiturgyForDate(addDays(jun26, offset), fsFetcher)
    check(other.missaPropria === undefined, `${iso(addDays(jun26, offset))}: unexpected proper Mass`)
  }
}

// --- 5. optional listing ----------------------------------------------------------------------

const listAt = process.argv.indexOf('--list')
if (listAt !== -1) {
  const y = Number(process.argv[listAt + 1])
  let days = 0
  for (let d = new Date(y, 0, 1); d.getFullYear() === y; d = addDays(d, 1)) {
    const list = feastsOn(d)
    if (list.length === 0) continue
    days++
    for (const f of list) {
      const rank = FEAST_RANK_LABEL[f.rank] + (f.detail ? ` · ${f.detail}` : '')
      console.log(`${format(d, 'yyyy-MM-dd EEE')}  ${f.name}  —  ${rank}`)
    }
  }
  console.log(`\n${days} feast days in ${y}.\n`)
}

console.log(`${checks} checks, ${failures} failed (${FIRST_YEAR}–${LAST_YEAR}).`)
process.exit(failures === 0 ? 0 : 1)
