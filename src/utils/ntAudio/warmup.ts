// Fetching the next session ahead, so that "Ouvir" answers at once and works offline.
//
// All of it is best effort: nothing here throws or rejects, and prefetchAudio itself does
// nothing when the device is offline or asks to save data.

import { db } from '../../db'
import { NT_READING_ID } from '../../data/novoTestamento'
import { loadNtAudioBook } from '../../data/nt/audio'
import { planSession, type NtRef } from '../../data/nt/audio/plan'
import { mayPrefetchAudio, prefetchAudio } from './cache'
import { ntAudioPlayer } from './player'

// Long enough after the app opens for the first screen and the first sync to be done.
const FIRST_DELAY_MS = 4000
const MIN_INTERVAL_MS = 5 * 60 * 1000

/** Fetch the files of the session that would start on this verse. */
export async function warmUpFrom(ref: NtRef): Promise<void> {
  try {
    const plan = await planSession(loadNtAudioBook, ref)
    await prefetchAudio(plan.segments.map((s) => s.f))
  } catch {
    // The player fetches what it needs when it needs it.
  }
}

/**
 * The same from the New Testament bookmark. Without one it does nothing: someone who has
 * never opened the reader should not pay for two megabytes of São Mateus.
 */
export async function warmUpFromBookmark(): Promise<void> {
  try {
    const position = await db.readingPositions.get(NT_READING_ID)
    if (position) await warmUpFrom(position)
  } catch {
    // No database, no bookmark.
  }
}

// Module level, so that a remount of App (StrictMode does one) does not start over.
let lastRun: number | null = null

/**
 * Keep the session from the bookmark on the device: 4 s after the app has opened, and
 * whenever it comes back to the foreground, at most once in five minutes. Returns the
 * clean-up.
 */
export function scheduleNtAudioWarmUp(): () => void {
  const run = () => {
    if (lastRun !== null && Date.now() - lastRun < MIN_INTERVAL_MS) return
    // Not counted as a run: the next return to the foreground may find a connection. And
    // while audio plays, the player is already fetching what comes next.
    if (!mayPrefetchAudio() || ntAudioPlayer.isActive()) return
    lastRun = Date.now()
    void warmUpFromBookmark()
  }
  const timer = setTimeout(run, FIRST_DELAY_MS)
  const onVisibility = () => {
    if (document.visibilityState === 'visible') run()
  }
  document.addEventListener('visibilitychange', onVisibility)
  return () => {
    clearTimeout(timer)
    document.removeEventListener('visibilitychange', onVisibility)
  }
}
