export interface Category {
  id: string
  name: string
  sortOrder: number
  emoji: string
  createdAt: string
  updatedAt: string
}

export type PracticeDomain = 'spiritual' | 'lifestyle'

export interface Practice {
  id: string
  name: string
  categoryId: string
  content: string // HTML string
  imageData: string | null // base64 string
  bundledTextId?: string
  // Set when the practice was created from a Devocionário prayer ("Adicionar às
  // práticas"): the id of the db.prayers row whose text the reader shows. Absent on
  // every ordinary practice. A prayer-linked practice has no bundledTextId — the
  // two are alternative text sources, resolved in that order by the reader.
  prayerId?: string
  // Spiritual devotion vs. non-religious lifestyle habit. Optional: legacy rows
  // (and whole-DB snapshots imported before the v6 migration) are treated as
  // 'spiritual' — read via getPracticeDomain(), never `.domain` directly.
  domain?: PracticeDomain
  // Weekdays this practice is scheduled (0=Sun … 6=Sat, date-fns getDay
  // convention). Absent/empty = every day (all legacy rows). Off-schedule days
  // are hidden from the daily checklist and NEUTRAL in stats/streaks — never a
  // break (e.g. the Saturday-only plan-of-life practices). Read via
  // isScheduledOn() in utils/schedule.ts.
  scheduleDays?: number[]
  // Completion cadence. Absent/'daily' = one check per calendar day. 'weekly' =
  // shown every day but satisfied by ANY completed record within the Monday-start
  // week of the viewed date (e.g. Confissão sacramental); neutral in per-day
  // stats. Read via isWeekly() in utils/schedule.ts.
  cadence?: 'daily' | 'weekly'
  // Calendar window during which the practice is shown at all. Absent = every
  // day (all ordinary practices). Compares month/day only, so it recurs yearly
  // (e.g. a novena that runs 17–25 June). Outside the window the practice is
  // hidden from the daily list and counts as NEUTRAL in stats — never a miss.
  // Read via isInActiveWindow() in utils/season.ts.
  activeWindow?: { startMonth: number; startDay: number; endMonth: number; endDay: number }
  // Monthly recurrence: the practice is scheduled only on the Nth occurrence of a
  // weekday each month (e.g. the Athanasian Creed on the third Sunday). `week` is
  // 1-based (1 = first); `weekday` follows date-fns getDay (0 = Sunday). Absent =
  // not a monthly practice (every ordinary row). Like scheduleDays, off-days are
  // hidden from the daily list and NEUTRAL in stats — never a miss. Read via
  // isOnMonthlySchedule() in utils/schedule.ts.
  monthlySchedule?: { week: number; weekday: number }
  isRequired: boolean
  sortOrder: number
  isArchived: boolean
  createdAt: string
  updatedAt: string
}

export interface DailyRecord {
  id: string // `${date}|${practiceId}`
  date: string // YYYY-MM-DD
  practiceId: string
  isCompleted: boolean
  completedAt: string | null
  updatedAt: string // bumped on every check/uncheck — used by sync merge
}

export interface MissedReason {
  id: string
  date: string // YYYY-MM-DD
  practiceId: string
  reasonText: string
  createdAt: string
}

export type ExamenCategory = 'gracias' | 'perdon' | 'ayudame'

export interface ExamenEntry {
  id: string
  date: string // YYYY-MM-DD
  text: string
  category: ExamenCategory
  isForConfession: boolean
  confessionDate: string | null
  createdAt: string
  updatedAt: string
}

export interface GuidingQuestion {
  id: string
  text: string
  sortOrder: number
  isArchived: boolean
  createdAt: string
  // Optional heading the question is listed under on the Perguntas page, for a
  // set that comes from one source (e.g. a círculo's exame). Absent = the user's
  // own questions, listed first. Not indexed, so no Dexie version bump.
  section?: string
}

export interface Proposito {
  id: string
  date: string // YYYY-MM-DD
  text: string
  sourceExamenEntryId: string | null
  createdAt: string
}

// --- Exame particular -----------------------------------------------------------
//
// One tema of the particular examen: a small concrete front of interior struggle
// (e.g. "Tratar mais o Anjo da Guarda"), lived for a few weeks through a handful
// of pontos concretos, then concluded and replaced by the next tema. At most one
// row is active (endedAt === null); concluded temas are kept as history — what the
// fight was, when, and what was said about it. `guidance` accumulates advice
// received about this tema (spiritual direction, confession). Synced (schema 6),
// merged last-write-wins on updatedAt. The day's completion is NOT here: it is the
// "Exame particular" practice's own dailyRecord (see src/data/exame.ts).
export interface ExameTema {
  id: string
  title: string
  pontos: string[] // the concrete pontos de luta, shown as a plain list
  guidance: string // advice received while living this tema; '' when none
  startDate: string // YYYY-MM-DD
  endedAt: string | null // YYYY-MM-DD when concluded; null = the active tema
  createdAt: string
  updatedAt: string
}

// --- Meditação ----------------------------------------------------------------
//
// One drawn Escrivá point per day PER SLOT — there are two daily meditations
// (morning "Meditação" and afternoon "Meditação da Tarde"), each drawing its own
// point (see src/data/meditation.ts). The `id` is meditationDayKey(date, slot):
// the BARE date (YYYY-MM-DD) for the morning slot (backward-compatible with rows
// drawn before the afternoon slot existed) and `date:tarde` for the afternoon —
// so up to two rows per day. Never parse the id back into a Date; it's an opaque
// key. Merges by id like every other synced table. The drawn number is shown
// across all three books (Caminho/Sulco/Forja). Synced (schema 3).
export interface MeditationDay {
  id: string // meditationDayKey(date, slot): bare 'YYYY-MM-DD' (morning) or 'YYYY-MM-DD:tarde'
  pointNumber: number // 1–1055, the drawn Escrivá point number
  source: 'random.org' | 'crypto' // where the number came from
  updatedAt: string // bumped on draw + reroll; drives the sync conflict merge
}

// --- Reading position ---------------------------------------------------------
//
// Where a continuous read-through stopped, so it resumes there on any device.
// Two kinds of row per reading track, both keyed by a FIXED id (currently only the
// New Testament — see NT_READING_ID in src/data/novoTestamento.ts): the track
// pointer 'nt' (where reading stopped, whichever book) and one bookmark per book,
// 'nt:<book>' (where THAT book was left, so stepping away to look something up
// elsewhere and coming back resumes in place). The fixed ids are what make both
// devices converge on the same rows instead of the no-tombstone union merge
// resurrecting two of each (same reasoning as the fixed-id practice specs).
//
// The anchor is a VERSE, never a pixel offset: font size is a synced preference
// and screens differ, so a scroll offset would land somewhere else on the other
// device. Synced (schema 4) and merged last-write-wins on updatedAt — per row, which
// is why the per-book bookmarks are rows and not a map inside the pointer.
export interface ReadingPosition {
  id: string // 'nt' (track pointer) or 'nt:<book>' (that book's bookmark)
  book: string // NT book key, e.g. 'Matt' (see src/data/nt/books.ts)
  chapter: number
  verse: number // the verse that was at the top of the viewport
  updatedAt: string
}

// --- Devocionário -------------------------------------------------------------
//
// One prayer in the prayer book. The defaults are seeded from
// src/data/devocionario.json (the pt-BR Livro de Orações on opusdei.org) and carry
// its FIXED slug ids — the same reasoning as the fixed-id practice specs: the seed
// runs independently on each device, and the no-tombstone union merge would keep
// both copies if the ids differed (see src/sync/merge.ts). User-written prayers get
// a generateId() UUID, which can never collide with a slug.
//
// Both `title` and `texts` are keyed by language and BOTH keys are optional, but at
// least one is always present: the source really does carry Latin-only prayers (the
// hymns "Ave maris stella", "Adeste, fideles", the two responsories for the dead …),
// so a prayer with no Portuguese at all is normal, not a defect. Read them through
// prayerTitle()/prayerLangs() in src/data/devocionario.ts rather than reaching for
// `.pt` directly. Synced (schema 5).
export interface Prayer {
  id: string // fixed slug for the defaults, generateId() for user-written ones
  section: string // section slug; 'minhas' for user-written prayers
  title: { pt?: string; la?: string }
  texts: { pt?: string; la?: string } // markdown, rendered by MarkdownRenderer
  source: 'default' | 'user'
  isFavorite: boolean
  sortOrder: number // position within its section
  createdAt: string
  updatedAt: string
}

// A point of Caminho, Sulco or Forja marked as a favorite, listed under the
// Devocionário's "Favoritos" after the favorite prayers. The id is the point
// itself ('caminho:238'), so marking the same point on two devices yields the
// same row. Un-marking keeps the row with isFavorite false instead of deleting
// it: the push-conflict merge has no tombstones, so a deleted row would come
// back from the other device's snapshot, while a newer `false` wins on
// updatedAt (see src/sync/merge.ts). Synced (schema 8).
export interface PointFavorite {
  id: string // `${book}:${n}`, see pointFavoriteId in src/data/escriva.ts
  book: string // BookKey — 'caminho' | 'sulco' | 'forja'; validated on read
  n: number
  isFavorite: boolean
  updatedAt: string
}

// --- Contemplação do Rosário ----------------------------------------------------
//
// A jaculatória the user wrote for one rosary mystery. The contemplation reader
// shows it above the mystery's passage (one at random when the mystery has
// several), as an alternative meditation. Personal content: it lives only in the
// user's own synced data, never in the public bundle. The id is a generateId()
// UUID. Deleting keeps the row with isDeleted true, for the same no-tombstone
// reason as PointFavorite: a newer deletion wins on updatedAt instead of the
// other device's snapshot bringing the row back. Synced (schema 9).
export interface Jaculatoria {
  id: string
  mystery: string // `${SetKey}:${n}`, n 1-based — see mysteryKey in src/data/rosary.ts
  text: string // plain text; "\n" separates lines
  isDeleted: boolean
  createdAt: string
  updatedAt: string
}

// --- Leitura do Novo Testamento: highlights and notes ---------------------------
//
// Marks the user makes on the NT reader's verses. Both are whole-verse: the pt and
// the Vulgate share their versification (see src/data/nt/index.ts), so a mark made
// in one language mode shows in all four. Personal content: it lives only in the
// user's own synced data and backups, never in the public bundle. Rows are synced
// data, so a book key or chapter this build doesn't know is skipped on read, not
// rendered.

// Stored as a semantic key, never as a color value, so the palette can be retuned
// per theme without a migration. A key this build doesn't know (written by a newer
// build) renders as 'amarelo' rather than disappearing.
export type HighlightColor = 'amarelo' | 'verde' | 'azul' | 'rosa' | 'roxo'

// One highlighted verse. The id is the verse itself ('Matt:5:3'), so the same verse
// highlighted on two devices yields one row, like PointFavorite, and "a verse has
// at most one color" holds by construction. Clearing keeps the row with color null
// instead of deleting it, for the no-tombstone reason: a newer null wins on
// updatedAt instead of the other device's snapshot bringing the color back.
// Synced (schema 10).
export interface VerseHighlight {
  id: string // `${book}:${chapter}:${verse}`, e.g. 'Matt:5:3'
  book: string // NT book key (src/data/nt/books.ts); validated on read
  chapter: number
  verse: number
  color: HighlightColor | null // null = cleared; the row is kept
  updatedAt: string
}

// A note on a passage of the NT: one verse, or a range that may cross a chapter
// boundary (start and end inclusive; equal for a one-verse note). The id is a
// generateId() UUID, since two notes on the same passage are legitimate. Deleting
// keeps the row with isDeleted true, the same no-tombstone rule as Jaculatoria.
// Synced (schema 10).
export interface VerseNote {
  id: string
  book: string // NT book key; validated on read
  chapter: number // first verse of the passage
  verse: number
  endChapter: number // last verse of the passage, inclusive
  endVerse: number
  text: string // plain text; "\n" separates lines
  isDeleted: boolean
  createdAt: string
  updatedAt: string
}

// --- Intenções -------------------------------------------------------------------
//
// The user's list of people and intentions to pray for, in groups he creates.
// Personal content: it lives only in the user's own synced data and backups, never
// in the public bundle. Nothing is seeded.

// A group of intentions ("Vocações", "Pedidos"). Deleting keeps the row with
// isDeleted true, the same no-tombstone rule as Jaculatoria. Synced (schema 11).
export interface IntentionGroup {
  id: string // generateId() UUID
  name: string
  sortOrder: number // group order on the list page
  isDeleted: boolean
  createdAt: string
  updatedAt: string
}

// One intention: free text inside a group. One row per intention (not a group row
// with a nested array) so edits made on two devices merge per intention. Pinned
// intentions come up every day; the rest rotate (see src/data/intentions.ts).
// Synced (schema 11).
export interface Intention {
  id: string // generateId() UUID
  groupId: string
  text: string
  isPinned: boolean // comes up every day
  isArchived: boolean
  sortOrder: number // order within its group
  isDeleted: boolean
  createdAt: string
  updatedAt: string
}

// --- Direção espiritual ----------------------------------------------------------
//
// Topics to bring to spiritual direction. One row per topic: a topic stays open
// (discussedOn null) until it is marked as talked about, so what wasn't reached
// carries over by itself, and "the topics marked on one date" is the record of
// that direction. The counsel received is deliberately not kept in the app.
// Personal content: synced data and backups only. Deleting keeps the row with
// isDeleted true (no-tombstone rule). Synced (schema 11).
export interface DirecaoTopic {
  id: string // generateId() UUID
  text: string // the topic as written; plain text
  discussedOn: string | null // YYYY-MM-DD of the direction it was discussed in; null = open
  isDeleted: boolean
  createdAt: string
  updatedAt: string
}
