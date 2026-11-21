import type {
  Category,
  Practice,
  DailyRecord,
  MissedReason,
  ExamenEntry,
  GuidingQuestion,
  Proposito,
  MeditationDay,
  ReadingPosition,
  Prayer,
  ExameTema,
  PointFavorite,
  Jaculatoria,
  VerseHighlight,
  VerseNote,
  IntentionGroup,
  Intention,
  DirecaoTopic,
} from '../types'

// Bump whenever SyncState gains or drops tables. v2 = career tables (Dexie v7).
// v3 = meditationDays (Dexie v10). v4 = readingPositions (Dexie v19).
// v5 = prayers (Dexie v22). v6 = exameTemas (Dexie v24). v7 = career tables
// dropped (Dexie v25) — the bump makes not-yet-reloaded schema-6 clients refuse
// the new snapshot instead of pushing their career rows back into the cloud.
// v8 = pointFavorites (Dexie v26). v9 = jaculatorias (Dexie v27).
// v10 = verseHighlights + verseNotes (Dexie v28).
// v11 = intentionGroups + intentions + direcaoTopics (Dexie v29).
export const SYNC_SCHEMA = 11

/** The decrypted payload that travels to/from the Worker (mirrors scripts/sync-core.mjs). */
export interface SyncState {
  schema: number
  data: {
    categories: Category[]
    practices: Practice[]
    dailyRecords: DailyRecord[]
    missedReasons: MissedReason[]
    examenEntries: ExamenEntry[]
    guidingQuestions: GuidingQuestion[]
    propositos: Proposito[]
    // Meditação (schema 3). A snapshot pushed by a schema-≤2 client lacks this
    // key entirely — consumers must treat a MISSING array as "older client, no
    // opinion" (preserve local rows), never as an empty table. See applyState.ts
    // and merge.ts (`?? []`).
    meditationDays: MeditationDay[]
    // Where each continuous read-through stopped (schema 4). Same "missing key
    // means older client, no opinion" rule as the tables above.
    readingPositions: ReadingPosition[]
    // The Devocionário: the bundled prayer book plus the user's own prayers, their
    // favorites and their order (schema 5). Same "missing key means older client,
    // no opinion" rule again — a schema-≤4 snapshot must PRESERVE the local prayers,
    // never clear them.
    prayers: Prayer[]
    // The exame-particular temas — the active tema and the concluded history
    // (schema 6). Same "missing key means older client, no opinion" rule again —
    // a schema-≤5 snapshot must PRESERVE the local temas, never clear them.
    exameTemas: ExameTema[]
    // Favorite points of Caminho, Sulco and Forja (schema 8). Same "missing key
    // means older client, no opinion" rule again — a schema-≤7 snapshot must
    // PRESERVE the local favorites, never clear them.
    pointFavorites: PointFavorite[]
    // The user's jaculatórias for the rosary mysteries (schema 9). Same "missing
    // key means older client, no opinion" rule again — a schema-≤8 snapshot must
    // PRESERVE the local jaculatórias, never clear them.
    jaculatorias: Jaculatoria[]
    // Verse highlights and notes in the NT reader (schema 10). Same "missing key
    // means older client, no opinion" rule again — a schema-≤9 snapshot must
    // PRESERVE the local highlights and notes, never clear them.
    verseHighlights: VerseHighlight[]
    verseNotes: VerseNote[]
    // The prayer-intentions list and the topics for spiritual direction (schema
    // 11). Same "missing key means older client, no opinion" rule again — a
    // schema-≤10 snapshot must PRESERVE the local rows, never clear them.
    intentionGroups: IntentionGroup[]
    intentions: Intention[]
    direcaoTopics: DirecaoTopic[]
  }
  settings: Record<string, string>
}

/** What GET /state returns. */
export interface RemoteState {
  version: number
  blob: string | null
  salt: string | null
}

export type SyncStatus =
  | 'unconfigured' // no worker URL set
  | 'locked' // configured but no key in this device
  | 'idle' // unlocked, in sync
  | 'syncing'
  | 'offline' // network error on last attempt
  | 'error'

export const SYNC_TABLES = [
  'categories',
  'practices',
  'dailyRecords',
  'missedReasons',
  'examenEntries',
  'guidingQuestions',
  'propositos',
  'meditationDays',
  'readingPositions',
  'prayers',
  'exameTemas',
  'pointFavorites',
  'jaculatorias',
  'verseHighlights',
  'verseNotes',
  'intentionGroups',
  'intentions',
  'direcaoTopics',
] as const

/** Cloud snapshot was produced by a NEWER app than this one. */
export class SyncSchemaError extends Error {
  constructor(remoteSchema: number) {
    super(`Snapshot schema v${remoteSchema} is newer than this app (v${SYNC_SCHEMA}).`)
    this.name = 'SyncSchemaError'
  }
}

/**
 * Guard every decrypted remote snapshot before it is applied or merged. A client
 * older than the snapshot would silently strip the tables it doesn't know on its
 * next push (snapshotLocal only reads its own table list) — refusing to sync
 * until the app updates is the only safe answer. Pre-guard clients (≤ schema 1)
 * can't be protected retroactively; see the deploy runbook.
 */
export function assertKnownSchema(state: SyncState): SyncState {
  if (typeof state.schema === 'number' && state.schema > SYNC_SCHEMA) {
    throw new SyncSchemaError(state.schema)
  }
  return state
}
