import { useCallback, useMemo } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db'
import { generateId } from '../utils/id'
import type { DirecaoTopic } from '../types'

// A topic is synced data: a row without usable text would render as an empty
// line, so it is skipped, not shown.
function isLive(row: DirecaoTopic): boolean {
  return !row.isDeleted && typeof row.text === 'string' && row.text.trim() !== ''
}

// discussedOn is a calendar day, never a timestamp. Anything else (a value written
// by a build this one doesn't know) counts as open rather than vanishing into a
// date group that can't be sorted or shown.
const DAY = /^\d{4}-\d{2}-\d{2}$/
function discussedDay(row: DirecaoTopic): string | null {
  return typeof row.discussedOn === 'string' && DAY.test(row.discussedOn) ? row.discussedOn : null
}

const byCreation = (a: DirecaoTopic, b: DirecaoTopic) =>
  (a.createdAt ?? '').localeCompare(b.createdAt ?? '')

export interface DirecaoDay {
  date: string // YYYY-MM-DD
  topics: DirecaoTopic[]
}

/**
 * The topics to bring to spiritual direction. Backed by db.direcaoTopics, so they
 * sync like any other row.
 *
 * `open` are the topics not talked about yet, oldest first: a topic that wasn't
 * reached is simply still there, on top, which is the whole carry-over. `discussed`
 * groups the rest by the day they were marked, newest day first: the topics of one
 * day are the record of that direction.
 */
export function useDirecaoTopics() {
  const rows = useLiveQuery(() => db.direcaoTopics.toArray())

  const { open, discussed } = useMemo(() => {
    const open: DirecaoTopic[] = []
    const byDay = new Map<string, DirecaoTopic[]>()
    for (const row of rows ?? []) {
      if (!isLive(row)) continue
      const day = discussedDay(row)
      if (day === null) {
        open.push(row)
        continue
      }
      const list = byDay.get(day)
      if (list) list.push(row)
      else byDay.set(day, [row])
    }
    open.sort(byCreation)
    const discussed: DirecaoDay[] = [...byDay.entries()]
      .sort(([a], [b]) => b.localeCompare(a))
      .map(([date, topics]) => ({ date, topics: topics.sort(byCreation) }))
    return { open, discussed }
  }, [rows])

  const addTopic = useCallback(async (text: string) => {
    const now = new Date().toISOString()
    await db.direcaoTopics.add({
      id: generateId(),
      text,
      discussedOn: null,
      isDeleted: false,
      createdAt: now,
      updatedAt: now,
    })
  }, [])

  // Text and day in one write, so the edit sheet's Salvar is a single row version
  // for the conflict merge to compare.
  const updateTopic = useCallback(
    async (id: string, changes: Partial<Pick<DirecaoTopic, 'text' | 'discussedOn'>>) => {
      await db.direcaoTopics.update(id, { ...changes, updatedAt: new Date().toISOString() })
    },
    []
  )

  /** Talked about on `date` (YYYY-MM-DD). */
  const markDiscussed = useCallback(
    (id: string, date: string) => updateTopic(id, { discussedOn: date }),
    [updateTopic]
  )

  /** Back to "Para a próxima". */
  const reopenTopic = useCallback(
    (id: string) => updateTopic(id, { discussedOn: null }),
    [updateTopic]
  )

  // Kept as a row with isDeleted: the push-conflict merge has no tombstones, so a
  // really deleted row would come back from the other device's snapshot.
  const deleteTopic = useCallback(async (id: string) => {
    await db.direcaoTopics.update(id, { isDeleted: true, updatedAt: new Date().toISOString() })
  }, [])

  return {
    open,
    discussed,
    isLoading: rows === undefined,
    addTopic,
    updateTopic,
    markDiscussed,
    reopenTopic,
    deleteTopic,
  }
}

/** How many topics are waiting for the next direction (the Examen tab's link). */
export function useOpenDirecaoCount(): number {
  return (
    useLiveQuery(async () => {
      const rows = await db.direcaoTopics.toArray()
      return rows.filter((row) => isLive(row) && discussedDay(row) === null).length
    }) ?? 0
  )
}
