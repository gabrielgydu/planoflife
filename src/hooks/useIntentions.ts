import { useCallback, useEffect, useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db'
import { generateId } from '../utils/id'
import { onSettingsChanged, setSyncedSetting } from '../sync/settingsBus'
import {
  INTENTIONS_PER_DAY_KEY,
  archivedIntentions,
  clampPerDay,
  intentionSections,
} from '../data/intentions'
import type { Intention, IntentionGroup } from '../types'

// Every write here bumps updatedAt, and nothing is ever really deleted (isDeleted
// instead): the push-conflict merge has no tombstones and resolves each row by
// updatedAt, so a row removed for real would come back from the other device's
// snapshot, and an edit that kept its old stamp could lose to a stale copy.

/** The next free position at the end of a group (deleted rows don't count). */
async function endOfGroup(groupId: string): Promise<number> {
  const rows = await db.intentions.where('groupId').equals(groupId).toArray()
  return rows.reduce((max, r) => (r.isDeleted ? max : Math.max(max, r.sortOrder + 1)), 0)
}

// Reordering renumbers 0..n-1 but touches only the rows whose position changed —
// a drag that moves one row past another must not restamp the whole list, or the
// untouched rows would beat a newer edit of theirs on the other device.

async function renumberIntentions(orderedIds: string[]): Promise<void> {
  const now = new Date().toISOString()
  await db.transaction('rw', db.intentions, async () => {
    for (const [index, id] of orderedIds.entries()) {
      const row = await db.intentions.get(id)
      if (row && row.sortOrder !== index) {
        await db.intentions.update(id, { sortOrder: index, updatedAt: now })
      }
    }
  })
}

async function renumberGroups(orderedIds: string[]): Promise<void> {
  const now = new Date().toISOString()
  await db.transaction('rw', db.intentionGroups, async () => {
    for (const [index, id] of orderedIds.entries()) {
      const row = await db.intentionGroups.get(id)
      if (row && row.sortOrder !== index) {
        await db.intentionGroups.update(id, { sortOrder: index, updatedAt: now })
      }
    }
  })
}

/**
 * The prayer-intentions list, backed by db.intentionGroups and db.intentions (so
 * it syncs like any other row). `sections` is what the list page shows; the raw
 * rows are exposed for intentionsForDay (src/data/intentions.ts).
 */
export function useIntentions() {
  const groupRows = useLiveQuery(() => db.intentionGroups.toArray())
  const intentionRows = useLiveQuery(() => db.intentions.toArray())

  const groups = useMemo(() => groupRows ?? [], [groupRows])
  const intentions = useMemo(() => intentionRows ?? [], [intentionRows])
  const sections = useMemo(() => intentionSections(groups, intentions), [groups, intentions])
  const archived = useMemo(() => archivedIntentions(groups, intentions), [groups, intentions])

  const addGroup = useCallback(async (name: string): Promise<string> => {
    const now = new Date().toISOString()
    const id = generateId()
    const existing = await db.intentionGroups.toArray()
    const sortOrder = existing.reduce(
      (max, g) => (g.isDeleted ? max : Math.max(max, g.sortOrder + 1)),
      0
    )
    await db.intentionGroups.add({
      id,
      name,
      sortOrder,
      isDeleted: false,
      createdAt: now,
      updatedAt: now,
    } satisfies IntentionGroup)
    return id
  }, [])

  const renameGroup = useCallback(async (id: string, name: string) => {
    await db.intentionGroups.update(id, { name, updatedAt: new Date().toISOString() })
  }, [])

  // A group goes with its intentions, active and archived alike.
  const deleteGroup = useCallback(async (id: string) => {
    const now = new Date().toISOString()
    await db.transaction('rw', db.intentionGroups, db.intentions, async () => {
      await db.intentionGroups.update(id, { isDeleted: true, updatedAt: now })
      const rows = await db.intentions.where('groupId').equals(id).toArray()
      for (const row of rows) {
        if (!row.isDeleted) await db.intentions.update(row.id, { isDeleted: true, updatedAt: now })
      }
    })
  }, [])

  const reorderGroups = useCallback((orderedIds: string[]) => renumberGroups(orderedIds), [])

  const addIntention = useCallback(async (groupId: string, text: string) => {
    const now = new Date().toISOString()
    await db.transaction('rw', db.intentions, async () => {
      await db.intentions.add({
        id: generateId(),
        groupId,
        text,
        isPinned: false,
        isArchived: false,
        sortOrder: await endOfGroup(groupId),
        isDeleted: false,
        createdAt: now,
        updatedAt: now,
      } satisfies Intention)
    })
  }, [])

  /** Edit the text and, optionally, move the intention to the end of another group. */
  const updateIntention = useCallback(async (id: string, text: string, groupId: string) => {
    await db.transaction('rw', db.intentions, async () => {
      const row = await db.intentions.get(id)
      if (!row) return
      const changes: Partial<Intention> = { text, updatedAt: new Date().toISOString() }
      if (groupId !== row.groupId) {
        changes.groupId = groupId
        changes.sortOrder = await endOfGroup(groupId)
      }
      await db.intentions.update(id, changes)
    })
  }, [])

  const setPinned = useCallback(async (id: string, isPinned: boolean) => {
    await db.intentions.update(id, { isPinned, updatedAt: new Date().toISOString() })
  }, [])

  const archiveIntention = useCallback(async (id: string) => {
    await db.intentions.update(id, { isArchived: true, updatedAt: new Date().toISOString() })
  }, [])

  // Back to the end of its group: the position it left has been renumbered away.
  const restoreIntention = useCallback(async (id: string) => {
    await db.transaction('rw', db.intentions, async () => {
      const row = await db.intentions.get(id)
      if (!row) return
      await db.intentions.update(id, {
        isArchived: false,
        sortOrder: await endOfGroup(row.groupId),
        updatedAt: new Date().toISOString(),
      })
    })
  }, [])

  const deleteIntention = useCallback(async (id: string) => {
    await db.intentions.update(id, { isDeleted: true, updatedAt: new Date().toISOString() })
  }, [])

  /** `orderedIds`: the active intentions of ONE group, in their new order. */
  const reorderIntentions = useCallback(
    (orderedIds: string[]) => renumberIntentions(orderedIds),
    []
  )

  return {
    groups,
    intentions,
    sections,
    archived,
    isLoading: groupRows === undefined || intentionRows === undefined,
    addGroup,
    renameGroup,
    deleteGroup,
    reorderGroups,
    addIntention,
    updateIntention,
    setPinned,
    archiveIntention,
    restoreIntention,
    deleteIntention,
    reorderIntentions,
  }
}

function readPerDay(): number {
  return clampPerDay(localStorage.getItem(INTENTIONS_PER_DAY_KEY))
}

// Fired when the number is changed on THIS device, so every mounted reader of it
// follows (the Missa sheet stays mounted under the list that changes it).
// onSettingsChanged only covers a change arriving from the other device.
const PER_DAY_EVENT = 'planoflife:intentions-per-day'

/**
 * How many rotating intentions come up per day. A synced setting: both devices
 * must use the same number to show the same set on the same day.
 */
export function useIntentionsPerDay(): [number, (value: number) => void] {
  const [perDay, setPerDayState] = useState(readPerDay)

  useEffect(() => {
    const refresh = () => setPerDayState(readPerDay())
    const offRemote = onSettingsChanged(refresh)
    window.addEventListener(PER_DAY_EVENT, refresh)
    return () => {
      offRemote()
      window.removeEventListener(PER_DAY_EVENT, refresh)
    }
  }, [])

  const setPerDay = (value: number) => {
    setSyncedSetting(INTENTIONS_PER_DAY_KEY, String(clampPerDay(value)))
    window.dispatchEvent(new Event(PER_DAY_EVENT))
  }

  return [perDay, setPerDay]
}
