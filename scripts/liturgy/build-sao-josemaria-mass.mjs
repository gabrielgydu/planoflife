#!/usr/bin/env node
// Builds src/data/liturgy/saoJosemariaMass.ts — the proper Mass of São Josemaria Escrivá
// (26 June) — from the texts the Prelature publishes in pt-BR:
//
//   https://opusdei.org/pt-br/article/textos-proprios-da-missa-de-sao-josemaria/
//
// BUILD-TIME ONLY: the app imports the committed module, never this script.
//
//   node scripts/liturgy/build-sao-josemaria-mass.mjs [--force]     (--force re-downloads)
//
// Why a script of its own: build-propers.mjs builds the store from the harvested liturgy API,
// which follows the general calendar and has no São Josemaria. This Mass comes from another
// source, so it is extracted here and kept out of the keyed store (src/data/liturgy/propers/),
// which build-propers.mjs wipes and rewrites.
//
// SOURCING RULES (see the project memory "opus-dei-text-sourcing"):
//  - Every Portuguese word comes from the page, by extraction — nothing typed, nothing recalled.
//  - opusdei.org answers Node's fetch with 403 (its bot filter keys off the client fingerprint),
//    so this shells out to curl with a browser UA, like scripts/fetch-devocionario.mjs.
//  - The page's layout is not the text: whitespace runs and U+00A0 collapse to one space, the
//    "* * *" separators go, and the responses the page prints around a reading ("T. Louvai…"
//    after each strophe, "- Palavra da Salvação." after the Gospel) are structure, not Scripture.
//  - The page is checked against a fixed list of headings. If opusdei.org changes it, the build
//    FAILS instead of shipping something nobody read.
//  - CORRECTIONS holds the one place where the page's text is not the Mass's text. Each must be
//    found exactly once, so a page that got fixed (or broke differently) has to be looked at.
//
// Latin: readings and psalm get the Clementine Vulgate through the same resolver the store uses
// (lib/resolve-latin.mjs, needs scripts/liturgy/.cache/vulgate — see fetch-vulgate.mjs). The
// antiphons and prayers stay Portuguese-only, as everywhere else in the app.

import { execFile } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { promisify } from 'node:util'
import { fileURLToPath } from 'node:url'
import { marked } from 'marked'
import { resolveLatin } from './lib/resolve-latin.mjs'

const execFileAsync = promisify(execFile)
const __dirname = path.dirname(fileURLToPath(import.meta.url))

const SOURCE_URL = 'https://opusdei.org/pt-br/article/textos-proprios-da-missa-de-sao-josemaria/'
const CACHE_FILE = path.join(__dirname, '.cache', 'opusdei', 'textos-proprios-da-missa-de-sao-josemaria.html')
const OUT_FILE = path.join(__dirname, '..', '..', 'src', 'data', 'liturgy', 'saoJosemariaMass.ts')
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36'

/** The line the page closes the Mass with; quoted in the generated module's header. */
const APPROVAL_NOTE = 'Com a aprovação da Congregação para o Culto Divino e a Disciplina dos Sacramentos'

/** The page's `<h3>` headings, in order, exactly as it prints them (whitespace collapsed). */
const HEADINGS = {
  entrada: 'ANTÍFONA DE ENTRADA (Jer 3, 15)',
  coleta: 'COLETA',
  leitura1: 'PRIMEIRA LEITURA (Gen 2, 4b-9.15)',
  salmo: 'Salmo (Sl 2, 7-12 (R: Sl 117, 1))',
  leitura2: 'SEGUNDA LEITURA (Rm 8, 14-17)',
  aclamacao: 'Aclamação ao Evangelho (Mt 4,19)',
  // The page prints no book here; the title line under it does ("…segundo Lucas").
  evangelho: 'EVANGELHO (5, 1-11)',
  oferendas: 'ORAÇÃO SOBRE AS OFERENDAS',
  comunhao: 'ANTÍFONA DA COMUNHÃO (Mt 20, 28)',
  posComunhao: 'ORAÇÃO DEPOIS DA COMUNHÃO',
}

// The `referencia` each reading carries in the app, in the notation the rest of the store uses
// (book abbreviations of the Brazilian lectionary), plus the citation the Latin is resolved from.
// These are citations, not liturgical text; the verses are the ones in the page's own headings.
//  - Psalm 2 has 12 verses in the modern numbering and 13 in the Clementine Vulgate, which
//    splits the last one ("…pereatis de via justa." / "Cum exarserit in brevi ira ejus, beati
//    omnes qui confidunt in eo."), so 2,7-12 is Vulgate 2,7-13.
const REFERENCES = {
  leitura1: { referencia: 'Gn 2, 4b-9. 15', latin: 'Gn 2, 4b-9. 15' },
  salmo: { referencia: 'Sl 2, 7-12', latin: 'Sl 2, 7-13' },
  leitura2: { referencia: 'Rm 8, 14-17', latin: 'Rm 8, 14-17' },
  evangelho: { referencia: 'Lc 5, 1-11', latin: 'Lc 5, 1-11' },
}

// Where the page's text is not the Mass's text. Keyed by heading; each `from` must occur exactly
// once in that section or the build fails.
const CORRECTIONS = {
  // A stray page number. The page was pasted from the booklet PDF it links
  // (https://multimedia.opusdei.org/doc/pdf/Missa%20Sa%CC%83o%20Josemaria%20202420240625140043157317.pdf),
  // where a page break falls between "…do bem e" and "do mal." and the folio sits between the
  // two lines; the booklet's own text reads "a árvore do conhecimento do bem e do mal."
  leitura1: [['do conhecimento do bem e 8 do mal.', 'do conhecimento do bem e do mal.']],
}

// --- fetching ---------------------------------------------------------------------------------

async function fetchPage(force) {
  if (!force && fs.existsSync(CACHE_FILE)) return fs.readFileSync(CACHE_FILE, 'utf8')
  const { stdout } = await execFileAsync(
    'curl',
    ['-sS', '--fail', '-L', '--max-time', '60', '-A', UA, '-H', 'Accept-Language: pt-BR,pt;q=0.9', SOURCE_URL],
    { maxBuffer: 32 * 1024 * 1024 },
  )
  fs.mkdirSync(path.dirname(CACHE_FILE), { recursive: true })
  fs.writeFileSync(CACHE_FILE, stdout)
  return stdout
}

// --- HTML → text ------------------------------------------------------------------------------

const NAMED_ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }

function decodeEntities(s) {
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&([a-z]+);/gi, (whole, name) => {
      const hit = NAMED_ENTITIES[name.toLowerCase()]
      if (hit === undefined) throw new Error(`unknown HTML entity ${whole}`)
      return hit
    })
}

/** Plain text of an HTML fragment on one line: tags out, entities decoded, whitespace collapsed. */
function plain(html) {
  return decodeEntities(html.replace(/<[^>]*>/g, ''))
    .replace(/[ ﻿]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** The lines of every `<p>` in a fragment — a `<br>` ends a line — minus empty ones. */
function paragraphLines(html) {
  const paragraphs = []
  for (const m of html.matchAll(/<p\b[^>]*>(.*?)<\/p>/gs)) {
    const lines = m[1]
      .split(/<br\s*\/?>/i)
      .map(plain)
      .filter((line) => line !== '')
    if (lines.length) paragraphs.push(lines)
  }
  return paragraphs
}

/**
 * The article body, cut into `{ heading, paragraphs }` sections at each `<h3>`. A section runs
 * to the next `<h3>` or `<hr>` (the page rules off the Liturgy of the Word and the closing
 * approval note with `<hr>`).
 */
function parsePage(html) {
  // The Mass sits between the start of the article body and the approval note that closes it;
  // anything after that (related articles, the site footer) has headings of its own.
  const bodyAt = html.indexOf('itemprop="articleBody"')
  const endAt = html.indexOf(APPROVAL_NOTE, bodyAt)
  if (bodyAt === -1 || endAt === -1) throw new Error('article body not found — the page changed shape')
  const body = html.slice(bodyAt, endAt)

  const title = body.match(/<p\b[^>]*><strong>([^<]+)<\/strong><\/p>\s*<h3/)
  if (!title) throw new Error('title line (the <strong> paragraph above the first heading) not found')

  const sections = []
  const headingRe = /<h3\b[^>]*>(.*?)<\/h3>/gs
  const marks = [...body.matchAll(headingRe)]
  for (let i = 0; i < marks.length; i++) {
    const start = marks[i].index + marks[i][0].length
    let end = i + 1 < marks.length ? marks[i + 1].index : body.length
    const rule = body.indexOf('<hr', start)
    if (rule !== -1 && rule < end) end = rule
    const paragraphs = paragraphLines(body.slice(start, end)).filter((lines) => lines.join(' ') !== '* * *')
    sections.push({ heading: plain(marks[i][1]), paragraphs })
  }
  return { title: plain(title[1]), sections }
}

// --- sections → content -----------------------------------------------------------------------

function fail(message) {
  throw new Error(`${message}\n  (source: ${SOURCE_URL})`)
}

/** A section that is one paragraph of running text (antiphon, prayer). */
function singleParagraph(section) {
  if (section.paragraphs.length !== 1 || section.paragraphs[0].length !== 1) {
    fail(`"${section.heading}": expected one paragraph of one line, got ${JSON.stringify(section.paragraphs)}`)
  }
  return section.paragraphs[0][0]
}

/** The citation an antiphon's heading ends with — "(Jer 3, 15)" — printed after its text. */
function withCitation(section) {
  const cite = section.heading.match(/\(([^()]+)\)$/)
  if (!cite) fail(`"${section.heading}": no citation in the heading`)
  return `${singleParagraph(section)} (${cite[1]})`
}

/** A reading: the title line ("Leitura do Livro do Gênesis"), then one paragraph of text. */
function reading(section, key, trailingResponse) {
  const paragraphs = [...section.paragraphs]
  if (trailingResponse) {
    const last = paragraphs.pop()
    if (JSON.stringify(last) !== JSON.stringify(trailingResponse)) {
      fail(`"${section.heading}": expected the closing response ${JSON.stringify(trailingResponse)}, got ${JSON.stringify(last)}`)
    }
  }
  if (paragraphs.length !== 2 || paragraphs.some((lines) => lines.length !== 1)) {
    fail(`"${section.heading}": expected a title line and one paragraph, got ${paragraphs.length} paragraphs`)
  }
  let texto = paragraphs[1][0]
  for (const [from, to] of CORRECTIONS[key] ?? []) {
    const count = texto.split(from).length - 1
    if (count !== 1) fail(`"${section.heading}": correction ${JSON.stringify(from)} found ${count} times`)
    texto = texto.replace(from, to)
  }
  return { referencia: REFERENCES[key].referencia, titulo: paragraphs[0][0], texto }
}

/**
 * The psalm. The page prints "R. <refrain>", then numbered strophes, each closed by the people's
 * "T. <refrain>". The refrain is kept once (the reader shows it in its own box, as on every
 * other day); the strophes keep the page's line breaks and lose their "1." "2." numbering.
 */
function psalm(section) {
  const lines = section.paragraphs.flat()
  const first = lines.shift()
  if (!first?.startsWith('R. ')) fail(`"${section.heading}": expected the refrain line "R. …" first, got ${JSON.stringify(first)}`)
  const refrao = first.slice(3)
  const response = `T. ${refrao}`

  const strophes = []
  let responses = 0
  for (const line of lines) {
    if (line === response) {
      responses++
      continue
    }
    const numbered = line.match(/^(\d+)\. (.+)$/)
    if (numbered) {
      if (Number(numbered[1]) !== strophes.length + 1) fail(`"${section.heading}": strophe ${numbered[1]} out of order`)
      strophes.push([numbered[2]])
    } else {
      if (strophes.length === 0) fail(`"${section.heading}": text before the first strophe: ${JSON.stringify(line)}`)
      strophes[strophes.length - 1].push(line)
    }
  }
  // One response after the refrain is announced, one after each strophe.
  if (responses !== strophes.length + 1) fail(`"${section.heading}": ${strophes.length} strophes but ${responses} responses`)
  return {
    referencia: REFERENCES.salmo.referencia,
    refrao,
    texto: strophes.map((strophe) => strophe.join('\n')).join('\n\n'),
  }
}

// --- verification -----------------------------------------------------------------------------

/** What the app will show: the text through `marked` with the reader's own options. */
function renderedText(markdown) {
  const html = marked.parse(markdown, { async: false, breaks: true })
  return plain(html.replace(/<br\s*\/?>/gi, ' ').replace(/<\/p>/gi, ' '))
}

function verifyText(label, text) {
  // The reader runs every text through markdown; it must come out as the same words.
  const expected = text.replace(/\s+/g, ' ').trim()
  const got = renderedText(text)
  if (got !== expected) fail(`${label}: markdown changes the text\n  expected: ${expected}\n  rendered: ${got}`)
  // None of these texts has a number in it (the page prints no verse numbers), so a digit is a
  // stray folio or footnote mark like the one CORRECTIONS removes.
  const digit = text.match(/.{0,30}\d.{0,30}/)
  if (digit) fail(`${label}: unexpected digit in "…${digit[0]}…"`)
}

async function latinFor(key) {
  const { latin, warnings } = await resolveLatin(REFERENCES[key].latin)
  if (!latin) fail(`no Latin resolved for ${REFERENCES[key].latin}`)
  if (warnings?.length) fail(`Latin for ${REFERENCES[key].latin} resolved with warnings: ${warnings.join('; ')}`)
  return latin
}

// --- main -------------------------------------------------------------------------------------

const html = await fetchPage(process.argv.includes('--force'))
const { title, sections } = parsePage(html)

const expected = Object.values(HEADINGS)
const found = sections.map((s) => s.heading)
if (JSON.stringify(found) !== JSON.stringify(expected)) {
  fail(`the page's headings changed.\n  expected: ${JSON.stringify(expected)}\n  found:    ${JSON.stringify(found)}`)
}
const section = Object.fromEntries(Object.keys(HEADINGS).map((key, i) => [key, sections[i]]))

const leitura1 = reading(section.leitura1, 'leitura1')
const salmo = psalm(section.salmo)
const leitura2 = reading(section.leitura2, 'leitura2')
const evangelho = reading(section.evangelho, 'evangelho', ['- Palavra da Salvação.', 'T. Glória a vós, Senhor.'])
if (!evangelho.titulo.endsWith('segundo Lucas')) fail(`the Gospel's title no longer names Luke: "${evangelho.titulo}"`)

const mass = {
  liturgia: title,
  antifonas: { entrada: withCitation(section.entrada), comunhao: withCitation(section.comunhao) },
  oracoes: {
    coleta: singleParagraph(section.coleta),
    oferendas: singleParagraph(section.oferendas),
    comunhao: singleParagraph(section.posComunhao),
  },
  leituras: {
    primeiraLeitura: [{ ...leitura1, textoLatim: await latinFor('leitura1') }],
    salmo: [{ ...salmo, textoLatim: await latinFor('salmo') }],
    segundaLeitura: [{ ...leitura2, textoLatim: await latinFor('leitura2') }],
    evangelho: [{ ...evangelho, textoLatim: await latinFor('evangelho') }],
  },
}

verifyText('antífona de entrada', singleParagraph(section.entrada))
verifyText('antífona da comunhão', singleParagraph(section.comunhao))
for (const [name, text] of Object.entries(mass.oracoes)) verifyText(`oração (${name})`, text)
verifyText('1ª leitura', leitura1.texto)
verifyText('salmo', salmo.texto)
verifyText('refrão', salmo.refrao)
verifyText('2ª leitura', leitura2.texto)
verifyText('evangelho', evangelho.texto)

const source = [
  '// generated by scripts/liturgy/build-sao-josemaria-mass.mjs — do not edit by hand.',
  '//',
  '// The proper Mass of São Josemaria Escrivá (26 June), verbatim from',
  `// ${SOURCE_URL}`,
  `// ("${APPROVAL_NOTE}").`,
  '// Latin: Clementine Vulgate, readings and psalm only. The script header lists the one',
  '// correction applied to the page and why.',
  '//',
  '// A .ts module rather than .json so liturgy.ts can import() it with no import attribute under',
  '// both Vite and Node — see propers/chunks.ts.',
  `export const SAO_JOSEMARIA_MASS = ${JSON.stringify(mass, null, 2)}`,
  '',
].join('\n')
fs.writeFileSync(OUT_FILE, source)

console.log(`Wrote ${path.relative(process.cwd(), OUT_FILE)} (${source.length} chars).`)
console.log(`  ${mass.liturgia}`)
console.log(`  entrada:  ${mass.antifonas.entrada}`)
for (const [name, items] of Object.entries(mass.leituras)) {
  const item = items[0]
  console.log(`  ${name}: ${item.referencia} — pt ${item.texto.length} chars, la ${item.textoLatim.length} chars`)
}
console.log(`  corrections applied: ${Object.values(CORRECTIONS).flat().length}`)
