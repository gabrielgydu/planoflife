import { differenceInCalendarDays } from 'date-fns'
import type { Intention, IntentionGroup } from '../types'

// The prayer-intentions list: which intentions come up on a given day. Pure
// functions over the synced rows (db.intentionGroups, db.intentions) — no cursor
// is stored anywhere, so two devices holding the same rows show the same set on
// the same day.

/** Synced setting (see SYNCED_SETTING_KEYS): how many rotating intentions a day. */
export const INTENTIONS_PER_DAY_KEY = 'settings-intentions-per-day'
export const DEFAULT_INTENTIONS_PER_DAY = 5
export const MIN_INTENTIONS_PER_DAY = 1
export const MAX_INTENTIONS_PER_DAY = 30

/** A stored or synced per-day value, made safe: an integer within the range. */
export function clampPerDay(value: unknown): number {
  const n = typeof value === 'number' ? value : Number.parseInt(String(value ?? ''), 10)
  if (!Number.isFinite(n)) return DEFAULT_INTENTIONS_PER_DAY
  return Math.min(MAX_INTENTIONS_PER_DAY, Math.max(MIN_INTENTIONS_PER_DAY, Math.trunc(n)))
}

// Day 0 of the rotation. Any fixed date works; what matters is that every device
// counts from the same one.
const ROTATION_EPOCH = new Date(2026, 0, 1)

// sortOrder decides; createdAt and id only break ties. Ties are real: after a
// push-conflict merge two rows appended on different devices can share a
// sortOrder, and both devices must still agree on which comes first.
function byOrder<T extends { sortOrder: number; createdAt: string; id: string }>(a: T, b: T) {
  return (
    a.sortOrder - b.sortOrder ||
    a.createdAt.localeCompare(b.createdAt) ||
    a.id.localeCompare(b.id)
  )
}

// Rows are synced data: one without usable text would render as an empty line, so
// it is skipped, not shown.
const hasText = (value: unknown): boolean => typeof value === 'string' && value.trim() !== ''

/** The groups to show, in list order: deleted and nameless rows left out. */
export function orderedGroups(groups: IntentionGroup[]): IntentionGroup[] {
  return groups.filter((g) => !g.isDeleted && hasText(g.name)).sort(byOrder)
}

/** An intention that still exists (not deleted) and can be shown. */
const isLive = (i: Intention): boolean => !i.isDeleted && hasText(i.text)

export interface IntentionSection {
  group: IntentionGroup
  /** The group's active intentions (not archived), in list order. */
  intentions: Intention[]
}

/**
 * The list page's sections: every group in order, each with its active
 * intentions in order. An intention whose group is deleted or unknown belongs to
 * no section — deleting a group takes its intentions with it, including one the
 * other device added to that group in the meantime.
 */
export function intentionSections(
  groups: IntentionGroup[],
  intentions: Intention[]
): IntentionSection[] {
  const byGroup = new Map<string, Intention[]>()
  for (const i of intentions) {
    if (!isLive(i) || i.isArchived) continue
    const list = byGroup.get(i.groupId)
    if (list) list.push(i)
    else byGroup.set(i.groupId, [i])
  }
  return orderedGroups(groups).map((group) => ({
    group,
    intentions: (byGroup.get(group.id) ?? []).sort(byOrder),
  }))
}

/** The archived intentions of the groups that still exist, most recently archived first. */
export function archivedIntentions(groups: IntentionGroup[], intentions: Intention[]): Intention[] {
  const live = new Set(orderedGroups(groups).map((g) => g.id))
  return intentions
    .filter((i) => isLive(i) && i.isArchived && live.has(i.groupId))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id))
}

export interface DayIntentions {
  /** Every pinned intention, in list order — these come up every day. */
  pinned: Intention[]
  /** The day's window of the rotation over the intentions that are not pinned. */
  rotating: Intention[]
}

/**
 * The intentions for one day: the pinned ones, plus `perDay` of the rest. The
 * rest rotate down the list order (groups by sortOrder, then intentions by
 * sortOrder inside each group) and wrap around: day d shows positions d·n … d·n+n-1
 * of the pool, modulo its length, so consecutive days tile the list without gaps.
 * With a pool no longer than `perDay`, everything shows every day, once.
 *
 * Known trade-off: adding, archiving or reordering changes the pool, so the
 * window shifts and one cycle may skip or repeat an intention.
 */
export function intentionsForDay(
  groups: IntentionGroup[],
  intentions: Intention[],
  date: Date,
  perDay: number
): DayIntentions {
  const ordered = intentionSections(groups, intentions).flatMap((s) => s.intentions)
  const pinned = ordered.filter((i) => i.isPinned)
  const pool = ordered.filter((i) => !i.isPinned)
  if (pool.length === 0) return { pinned, rotating: [] }

  const n = clampPerDay(perDay)
  // Nothing to rotate: the whole pool, in its own order, rather than the same
  // few lines starting from a different one each day.
  if (pool.length <= n) return { pinned, rotating: pool }

  const dayIndex = differenceInCalendarDays(date, ROTATION_EPOCH)
  // A double modulo, so a day before the epoch (a negative index) still lands in range.
  const start = (((dayIndex * n) % pool.length) + pool.length) % pool.length
  const rotating: Intention[] = []
  for (let k = 0; k < n; k++) rotating.push(pool[(start + k) % pool.length])
  return { pinned, rotating }
}
