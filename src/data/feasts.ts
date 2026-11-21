// Feast calendar: which days the daily view announces as a feast ("Hoje é festa",
// "Amanhã é dia de festa"). Computed from the date alone — nothing is stored, nothing syncs.
//
// Two sources are combined:
//
//  1. THE LITURGY. Every day the perpetual calendar engine (utils/liturgy/calendar.ts — General
//     Roman Calendar as celebrated in Brazil) ranks as a Solemnity or a Feast, plus Easter Sunday,
//     which the engine ranks as a Sunday. Movable feasts, the Brazilian transfers to Sunday and
//     the years a saint's feast yields to a Sunday are therefore the engine's, not re-derived here.
//
//  2. THE WORK. The dates proper to Opus Dei (OBRA_FEASTS below). The engine knows none of them:
//     its sanctoral is the general calendar, so 26 June is a plain weekday there. They are fixed
//     civil dates and never move.
//
// RANKS. `solenidade` and `festa` are the liturgical ranks, straight from the engine. Everything
// proper to the Work carries the single neutral rank `obra` ("Data da Obra"). The grading used
// inside the Work (festas A, B, C) is deliberately NOT reproduced: no public source assigns it,
// and a guessed grade would be worse than none. Where opusdei.org itself states a liturgical rank
// for the Prelature (26 June), the entry quotes it in `detail`.
//
// SOURCING RULE. Every OBRA_FEASTS entry cites the opusdei.org pt-br page that states the date,
// next to the entry. Do not add one from memory. (opusdei.org answers 403 to plain fetchers; read
// the pages with `curl -sL -A "<a browser user agent>"`.)

import { liturgicalDay } from '../utils/liturgy/calendar.ts'

export type FeastRank = 'solenidade' | 'festa' | 'obra'

export interface Feast {
  /** The engine's liturgical key (`T:…` / `S:…`), or `obra:MM-DD` for a date of the Work. */
  id: string
  name: string
  rank: FeastRank
  /** A short qualifier shown after the rank: the year(s) of an anniversary, "Intercessor da Obra"… */
  detail?: string
}

export const FEAST_RANK_LABEL: Record<FeastRank, string> = {
  solenidade: 'Solenidade',
  festa: 'Festa',
  obra: 'Data da Obra',
}

interface ObraFeastEntry {
  month: number // 1-12
  day: number
  name: string
  detail?: string
}

/** Dates proper to Opus Dei, sorted by month/day. One source URL per entry — see the header. */
export const OBRA_FEASTS: readonly ObraFeastEntry[] = [
  // "Meditações: Fundação da seção feminina e da Sociedade Sacerdotal da Santa Cruz" (14 Feb):
  // https://opusdei.org/pt-br/meditation/meditacoes-fundacao-da-secao-feminina-e-da-sociedade-sacerdotal-da-santa-cruz/
  // Both years — "14 de Fevereiro de 1930, mulheres no Opus Dei" and "14 de Fevereiro de 1943,
  // Sacerdotes no Opus Dei": https://opusdei.org/pt-br/article/datas-historicas-do-opus-dei/
  { month: 2, day: 14, name: 'Fundação da seção feminina e da Sociedade Sacerdotal da Santa Cruz', detail: '1930 e 1943' },

  // "29 de abril é a festa de Santa Catarina de Sena. A história de como São Josemaria decidiu
  // nomeá-la intercessora do Opus Dei":
  // https://opusdei.org/pt-br/article/santa-catarina-de-sena-intercessora-do-opus-dei/
  { month: 4, day: 29, name: 'Santa Catarina de Sena', detail: 'Intercessora da Obra' },

  // "2 de Maio: Dedicação da Igreja Prelatícia de Santa Maria da Paz" — "A cerimônia de dedicação
  // foi oficiada pelo bem-aventurado Álvaro del Portillo, no dia 2 de maio de 1986":
  // https://opusdei.org/pt-br/meditation/2-de-maio-dedicacao-da-igreja-prelaticia-de-santa-maria-da-paz/
  { month: 5, day: 2, name: 'Dedicação da igreja prelatícia de Santa Maria da Paz', detail: '1986' },

  // "Todos os anos, no dia 12 de maio, celebra-se a festividade do Bem-aventurado Álvaro del
  // Portillo": https://opusdei.org/pt-br/article/12-de-maio-festa-do-bem-aventurado-alvaro-del-portillo/
  { month: 5, day: 12, name: 'Bem-aventurado Álvaro del Portillo' },

  // "Meditações: 18 de maio, Bem-aventurada Guadalupe Ortiz de Landázuri" — "Reflexão para meditar
  // na festa da Bem-aventurada Guadalupe Ortiz de Landázuri":
  // https://opusdei.org/pt-br/meditation/18-de-maio-bem-aventurada-guadalupe/
  { month: 5, day: 18, name: 'Bem-aventurada Guadalupe Ortiz de Landázuri' },

  // "22 de junho é dia de São Tomás More. […] intercessor do Opus Dei para as relações com as
  // autoridades e entidades civis ou seculares":
  // https://opusdei.org/pt-br/article/sao-tomas-more-intercessor-do-opus-dei/
  { month: 6, day: 22, name: 'São Tomás More', detail: 'Intercessor da Obra' },

  // "A festa de São Josemaria é celebrada em 26 de junho":
  // https://opusdei.org/pt-br/article/textos-proprios-da-missa-de-sao-josemaria/
  // The rank quoted in `detail` — "Reflexão para meditar no dia 26 de junho, Solenidade de São
  // Josemaria, na Prelazia do Opus Dei":
  // https://opusdei.org/pt-br/meditation/meditacoes-26-de-junho-sao-josemaria/
  { month: 6, day: 26, name: 'São Josemaria Escrivá', detail: 'Solenidade na Prelazia do Opus Dei' },

  // "Meditações: 4 de agosto, São João Maria Vianney" — "São Josemaria o nomeou intercessor nas
  // relações do Opus Dei com os bispos diocesanos. No dia da sua festa, animava os seus filhos…":
  // https://opusdei.org/pt-br/meditation/meditacoes-4-de-agosto-sao-joao-maria-vianney/
  { month: 8, day: 4, name: 'São João Maria Vianney', detail: 'Intercessor da Obra' },

  // "O Dia de São Pio X celebra-se anualmente 21 de agosto. São Josemaria nomeou-o intercessor do
  // Opus Dei para tudo aquilo que se refere às relações deste com a Santa Sé":
  // https://opusdei.org/pt-br/article/a-devocao-de-sao-josemaria-a-sao-pio-x/
  { month: 8, day: 21, name: 'São Pio X', detail: 'Intercessor da Obra' },

  // "1928. 2 de outubro: Durante um retiro que fazia em Madri, são Josemaria Escrivá, por
  // inspiração divina, funda o Opus Dei": https://opusdei.org/pt-br/article/historia-2/
  // Kept as a day of its own — "Meditações: 2 de outubro, Fundação do Opus Dei":
  // https://opusdei.org/pt-br/meditation/meditacoes-2-de-outubro-fundacao-do-opus-dei/
  { month: 10, day: 2, name: 'Fundação do Opus Dei', detail: '1928' },

  // "2002, 6 de outubro. Josemaria Escrivá é canonizado por João Paulo II em uma cerimônia na
  // Praça de São Pedro, em Roma": https://opusdei.org/pt-br/article/historia-2/
  { month: 10, day: 6, name: 'Canonização de São Josemaria', detail: '2002' },

  // "1982, 28 de novembro. São João Paulo II erige o Opus Dei em prelazia pessoal e nomeia Álvaro
  // del Portillo como prelado": https://opusdei.org/pt-br/article/historia-2/
  { month: 11, day: 28, name: 'Ereção do Opus Dei em prelazia pessoal', detail: '1982' },

  // "No dia 6 de dezembro de 1934, São Josemaria Escrivá nomeou são Nicolau de Bari intercessor
  // do Opus Dei" — the same page gives 6 December as the saint's day ("celebra seu onomástico 'no
  // dia 6 de dezembro'"): https://opusdei.org/pt-br/article/sao-nicolau-de-bari-intercessor-nas-necessidades-e/
  { month: 12, day: 6, name: 'São Nicolau de Bari', detail: 'Intercessor da Obra' },
]

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

/** Stable id of a date of the Work: `obra:MM-DD`. */
export function obraFeastId(month: number, day: number): string {
  return `obra:${pad2(month)}-${pad2(day)}`
}

/** The dates of the Work falling on `date` (at most one today; a list keeps callers uniform). */
export function obraFeastsOn(date: Date): Feast[] {
  const month = date.getMonth() + 1
  const day = date.getDate()
  return OBRA_FEASTS.filter((e) => e.month === month && e.day === day).map((e) => ({
    id: obraFeastId(e.month, e.day),
    name: e.name,
    rank: 'obra',
    detail: e.detail,
  }))
}

// The engine's display names end in their rank ("…, Solenidade" / "…, Festa"), reproducing the
// harvested liturgy API. The card shows the rank on its own line, so the suffix comes off.
const RANK_SUFFIX_RE = /, (Solenidade|Festa)$/

/**
 * The liturgical feast on `date`, or null on any other day: an ordinary Sunday, a memorial, a
 * weekday, the Triduum. Two days need a rule of their own:
 *  - Easter Sunday is the greatest solemnity of the year, but the engine ranks it 'Sunday'.
 *  - 24 December carries the Vigil Mass of Christmas as an always-win overlay ranked 'Solemnity';
 *    the feast is the 25th, so the 24th is the eve ("Amanhã é dia de festa"), not a feast.
 */
export function liturgicalFeastOn(date: Date): Feast | null {
  const day = liturgicalDay(date)
  if (day.key === 'T:Christmas-12-24') return null
  if (day.key === 'T:Easter-1-Sun') return { id: day.key, name: day.celebration, rank: 'solenidade' }
  if (day.rank !== 'Solemnity' && day.rank !== 'Feast') return null
  return {
    id: day.key,
    name: day.celebration.replace(RANK_SUFFIX_RE, ''),
    rank: day.rank === 'Solemnity' ? 'solenidade' : 'festa',
  }
}

/** Every feast on `date`, the liturgical one first; empty on an ordinary day. */
export function feastsOn(date: Date): Feast[] {
  const liturgical = liturgicalFeastOn(date)
  const obra = obraFeastsOn(date)
  return liturgical ? [liturgical, ...obra] : obra
}
