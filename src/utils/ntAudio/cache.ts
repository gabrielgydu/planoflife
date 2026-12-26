// The recorded files kept on this device: Cache Storage, least recently used out.
//
// Device-local like the reading timer, and in a cache of its own: the service worker
// neither precaches the audio nor has a route for it, so nothing else touches these
// files. Their names carry a content hash, so a cached copy is never stale.
//
// Nothing here throws except getAudioBlob, when the file cannot be had: a full disk or
// a private window must cost the caching, never the reading.

import { NT_AUDIO_BASE, ntAudioUrl } from '../../data/nt/audio/index.ts'

const CACHE_NAME = 'nt-audio-v1'
// localStorage: map of file → when it was last used (epoch ms).
const LAST_USED_KEY = 'ntAudioCache'
/** About 25 MB; a session is three to six files. */
export const MAX_CACHED_FILES = 30
// A request that hangs on a dying connection would otherwise leave the button spinning
// for as long as the browser cares to wait. A file is under 1 MB.
const FETCH_TIMEOUT_MS = 60_000

export interface GetAudioOptions {
  /** Files that must survive the clean-up this download may cause, besides `f` itself. */
  inUse?: readonly string[]
  /** Fetching ahead, with no tap behind it: a download the user's settings forbid rejects. */
  ahead?: boolean
}

// Without Cache Storage (an insecure origin) or without room in it. Also in order of use:
// a Map iterates by insertion, and every use re-inserts.
const memory = new Map<string, Blob>()
const pending = new Map<string, Promise<Blob>>()

// --- when each file was last used ------------------------------------------------------

function readLastUsed(): Record<string, number> {
  const result: Record<string, number> = {}
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(LAST_USED_KEY) ?? '{}')
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return result
    for (const [f, at] of Object.entries(parsed)) {
      if (typeof at === 'number' && Number.isFinite(at)) result[f] = at
    }
  } catch {
    // Corrupt or unavailable: every file counts as never used, and the map is rebuilt.
  }
  return result
}

function writeLastUsed(lastUsed: Record<string, number>) {
  try {
    localStorage.setItem(LAST_USED_KEY, JSON.stringify(lastUsed))
  } catch {
    // Only the order of eviction suffers.
  }
}

function touch(f: string) {
  const lastUsed = readLastUsed()
  lastUsed[f] = Date.now()
  writeLastUsed(lastUsed)
}

// --- Cache Storage -----------------------------------------------------------------------

async function openCache(): Promise<Cache | null> {
  try {
    return typeof caches === 'undefined' ? null : await caches.open(CACHE_NAME)
  } catch {
    return null
  }
}

async function isStored(f: string): Promise<boolean> {
  if (memory.has(f)) return true
  try {
    return !!(await (await openCache())?.match(ntAudioUrl(f)))
  } catch {
    return false
  }
}

async function readStored(f: string): Promise<Blob | null> {
  const inMemory = memory.get(f)
  if (inMemory) {
    memory.delete(f)
    memory.set(f, inMemory)
    return inMemory
  }
  try {
    const response = await (await openCache())?.match(ntAudioUrl(f))
    if (!response) return null
    const blob = await toAudioBlob(response)
    return blob.size > 0 ? blob : null
  } catch {
    return null
  }
}

async function store(f: string, blob: Blob) {
  try {
    const cache = await openCache()
    if (cache) {
      await cache.put(ntAudioUrl(f), new Response(blob, { headers: { 'Content-Type': blob.type } }))
      return
    }
  } catch {
    // No room, most likely. This visit can still keep it in memory.
  }
  memory.set(f, blob)
}

/** Delete the least recently used files over the limit, never one that is in use. */
async function evict(inUse: readonly string[]) {
  const keep = new Set(inUse)
  for (const f of [...memory.keys()]) {
    if (memory.size <= MAX_CACHED_FILES) break
    if (!keep.has(f)) memory.delete(f)
  }
  try {
    const cache = await openCache()
    if (!cache) return
    // The cache itself says what is there; the map only says in which order it was used.
    const requests = await cache.keys()
    const lastUsed = readLastUsed()
    const files = requests.map((request) => {
      const f = request.url.startsWith(NT_AUDIO_BASE) ? request.url.slice(NT_AUDIO_BASE.length) : request.url
      return { f, request, at: lastUsed[f] ?? 0 }
    })
    const doomed = files
      .filter(({ f }) => !keep.has(f))
      .sort((a, b) => a.at - b.at)
      .slice(0, Math.max(0, files.length - MAX_CACHED_FILES))
    await Promise.all(doomed.map(({ request }) => cache.delete(request)))

    const left = new Set(files.map(({ f }) => f))
    for (const { f } of doomed) left.delete(f)
    // Read again, and keep what is brand new: a file may have been used, or be on its way
    // into the cache, while the deletes ran.
    const recent = Date.now() - FETCH_TIMEOUT_MS
    const entries = Object.entries(readLastUsed())
    writeLastUsed(Object.fromEntries(entries.filter(([f, at]) => left.has(f) || at > recent)))
  } catch {
    // The next download tries again.
  }
}

// --- download ------------------------------------------------------------------------------

/**
 * The body as a Blob that lives in memory and says it is audio. Safari refuses an object
 * URL whose blob has no audio type, and a blob backed by the cache's own file would have
 * to be read from disk while the phone is locked — or after its entry was evicted.
 */
async function toAudioBlob(response: Response): Promise<Blob> {
  return new Blob([await response.arrayBuffer()], { type: 'audio/mpeg' })
}

async function download(f: string): Promise<Blob> {
  const abort = new AbortController()
  const timer = setTimeout(() => abort.abort(), FETCH_TIMEOUT_MS)
  try {
    const response = await fetch(ntAudioUrl(f), { signal: abort.signal })
    if (!response.ok) throw new Error(`${f}: HTTP ${response.status}`)
    // A captive portal, or a dev server's fallback page, answers 200 with a web page.
    if (response.headers.get('Content-Type')?.includes('text/html')) throw new Error(`${f}: not audio`)
    const blob = await toAudioBlob(response)
    if (blob.size === 0) throw new Error(`${f}: empty`)
    return blob
  } finally {
    clearTimeout(timer)
  }
}

/** False when offline, or when the browser asks to save data: then nothing is fetched ahead. */
export function mayPrefetchAudio(): boolean {
  if (typeof navigator === 'undefined') return false
  const { connection } = navigator as Navigator & { connection?: { saveData?: boolean } }
  return navigator.onLine !== false && !connection?.saveData
}

async function load(f: string, { inUse = [], ahead = false }: GetAudioOptions): Promise<Blob> {
  const stored = await readStored(f)
  if (stored) {
    touch(f)
    return stored
  }
  if (ahead && !mayPrefetchAudio()) throw new Error(`${f}: not fetched ahead`)
  const blob = await download(f)
  // Marked before it is stored: another file's clean-up may run in between, and a file
  // it finds with no date is the first to go.
  touch(f)
  await store(f, blob)
  await evict([f, ...inUse])
  return blob
}

/**
 * One recorded file, from the device or from the network (and then kept). Rejects when
 * it cannot be had. Two calls for the same file share one request.
 */
export function getAudioBlob(f: string, options: GetAudioOptions = {}): Promise<Blob> {
  const running = pending.get(f)
  if (running) {
    // The shared request may be one that was only allowed to look on the device. A tap
    // is allowed the network, so it does not take that refusal for an answer.
    return options.ahead ? running : running.catch(() => getAudioBlob(f, options))
  }
  const started = load(f, options).finally(() => pending.delete(f))
  pending.set(f, started)
  return started
}

/** Forget a file that turned out not to play, so that the next try downloads it again. */
export async function dropAudio(f: string): Promise<void> {
  memory.delete(f)
  try {
    await (await openCache())?.delete(ntAudioUrl(f))
  } catch {
    // Nothing else to do.
  }
}

// --- fetch ahead -----------------------------------------------------------------------------

let latestPrefetch = 0
let prefetchQueue: Promise<void> = Promise.resolve()

/**
 * Fetch what is missing of these files, one at a time. Never rejects.
 *
 * A newer call replaces an older one, which stops after the file it is on: scrolling
 * from verse to verse should fetch the audio of the last resting place, not of every one
 * on the way.
 */
export function prefetchAudio(files: readonly string[]): Promise<void> {
  if (!mayPrefetchAudio()) return Promise.resolve()
  const mine = ++latestPrefetch
  prefetchQueue = prefetchQueue.then(async () => {
    for (const f of files) {
      if (mine !== latestPrefetch || !mayPrefetchAudio()) return
      try {
        if (await isStored(f)) touch(f)
        else await getAudioBlob(f, { inUse: files, ahead: true })
      } catch {
        // The player asks for it again when it is needed.
      }
    }
  })
  return prefetchQueue
}
