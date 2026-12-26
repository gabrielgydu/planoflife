// New Testament audio — the lists of what the recorded files hold.
//
// One lazily-imported list per book (written by nt_export.py in ~/development/
// audiobook-tts into ./books/<key>.json): which MP3 holds which verses, and the second
// at which each one starts. The MP3s themselves live in a repository of their own and
// are fetched at run time (see src/utils/ntAudio/cache.ts); only the lists ship with
// the app. A chunk recorded again gets a new file name, so a file never changes under
// its name and everything here can be cached forever.
//
// `.ts` extensions on the imports, and `env?.` below: this module is loaded both by
// Vite and by plain Node (type stripping), where import.meta.env does not exist.

import { NT_AUDIO_CHUNK_LOADERS } from './chunks.ts'

/**
 * [verse, start second in the file, flags]. Verse 0 is the spoken "Capítulo N.".
 * The flags are UNIT_STOP and UNIT_NO_CUT in ./plan.ts, the only place that reads them.
 */
export type NtAudioUnit = [verse: number, start: number, flags: number]

export interface NtAudioChunk {
  /** Path under NT_AUDIO_BASE. */
  f: string
  /** The chapter; a file never crosses one. */
  c: number
  /** Length in seconds, the 0.4 s of silence at each end included. */
  d: number
  u: NtAudioUnit[]
}

export interface NtAudioBook {
  key: string
  /** The spoken title of the book. */
  title: { f: string; d: number }
  /** In reading order. */
  chunks: NtAudioChunk[]
}

const DEFAULT_BASE = 'https://gabrielschutz.de/planoflife-nt-audio/v1/'
const configuredBase = (import.meta.env?.VITE_NT_AUDIO_BASE as string | undefined) || DEFAULT_BASE

/** Where the files answer; always ends in a slash. */
export const NT_AUDIO_BASE = configuredBase.endsWith('/') ? configuredBase : `${configuredBase}/`

export function ntAudioUrl(f: string): string {
  return NT_AUDIO_BASE + f
}

const cache = new Map<string, Promise<NtAudioBook | undefined>>()

/** Load one book's list. Resolves to undefined for an unknown key, like loadNtBook. */
export function loadNtAudioBook(key: string): Promise<NtAudioBook | undefined> {
  let pending = cache.get(key)
  if (!pending) {
    const loader = NT_AUDIO_CHUNK_LOADERS[key]
    pending = loader
      ? loader().then((m) => (m as { default: NtAudioBook }).default)
      : Promise.resolve(undefined)
    cache.set(key, pending)
    // A failed import must not be remembered: the next tap should be able to try again.
    pending.catch(() => cache.delete(key))
  }
  return pending
}
