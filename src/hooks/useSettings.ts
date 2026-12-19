import { useState, useEffect } from 'react'
import { onSettingsChanged, setSyncedSetting } from '../sync/settingsBus'
import type { NovenaIntention } from '../data/novena'

const INDIVIDUAL_REASONS_KEY = 'settings-individual-reasons'

export function useIndividualReasons(): [boolean, (value: boolean) => void] {
  const [enabled, setEnabledState] = useState(() => {
    return localStorage.getItem(INDIVIDUAL_REASONS_KEY) === 'true'
  })

  useEffect(
    () => onSettingsChanged(() => setEnabledState(localStorage.getItem(INDIVIDUAL_REASONS_KEY) === 'true')),
    []
  )

  const setEnabled = (value: boolean) => {
    setSyncedSetting(INDIVIDUAL_REASONS_KEY, String(value))
    setEnabledState(value)
  }

  return [enabled, setEnabled]
}

const HIDE_COMPLETED_KEY = 'settings-hide-completed'

export function useHideCompleted(): [boolean, (value: boolean) => void] {
  const [enabled, setEnabledState] = useState(() => {
    return localStorage.getItem(HIDE_COMPLETED_KEY) === 'true'
  })

  useEffect(
    () => onSettingsChanged(() => setEnabledState(localStorage.getItem(HIDE_COMPLETED_KEY) === 'true')),
    []
  )

  const setEnabled = (value: boolean) => {
    setSyncedSetting(HIDE_COMPLETED_KEY, String(value))
    setEnabledState(value)
  }

  return [enabled, setEnabled]
}

const DAILY_VIEW_MODE_KEY = 'settings-daily-view-mode'

// The FAB-cycled daily checklist filter: the plan-of-life core (+ any required
// practice), only the extras, or everything. See DailyView/ViewModeFab.
export type DailyViewMode = 'plano' | 'extras' | 'all'

export const DAILY_VIEW_MODES: DailyViewMode[] = ['plano', 'extras', 'all']

function readDailyViewMode(): DailyViewMode {
  const stored = localStorage.getItem(DAILY_VIEW_MODE_KEY)
  return DAILY_VIEW_MODES.includes(stored as DailyViewMode) ? (stored as DailyViewMode) : 'plano'
}

export function useDailyViewMode(): [DailyViewMode, (value: DailyViewMode) => void] {
  const [mode, setModeState] = useState<DailyViewMode>(readDailyViewMode)

  useEffect(() => onSettingsChanged(() => setModeState(readDailyViewMode())), [])

  const setMode = (value: DailyViewMode) => {
    setSyncedSetting(DAILY_VIEW_MODE_KEY, value)
    setModeState(value)
  }

  return [mode, setMode]
}

const COLLAPSED_CATEGORIES_KEY = 'settings-collapsed-categories'

function readCollapsedCategories(): Set<string> {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(COLLAPSED_CATEGORIES_KEY) ?? '[]')
    return new Set(Array.isArray(parsed) ? parsed.filter((id) => typeof id === 'string') : [])
  } catch {
    return new Set()
  }
}

/**
 * Which categories are folded shut in the daily checklist. Stored as the ids of
 * the COLLAPSED ones, so a category added later (here or on the other device)
 * shows up open, which is the default the list has always had.
 *
 * The id of a deleted category simply stops matching anything — not worth
 * pruning, and keeping it means an undo of that deletion comes back folded the
 * way it was left.
 */
export function useCollapsedCategories(): {
  isCollapsed: (categoryId: string) => boolean
  toggleCategory: (categoryId: string) => void
} {
  const [collapsed, setCollapsed] = useState<Set<string>>(readCollapsedCategories)

  useEffect(() => onSettingsChanged(() => setCollapsed(readCollapsedCategories())), [])

  const toggleCategory = (categoryId: string) => {
    const next = new Set(collapsed)
    if (!next.delete(categoryId)) next.add(categoryId)
    setSyncedSetting(COLLAPSED_CATEGORIES_KEY, JSON.stringify([...next]))
    setCollapsed(next)
  }

  return { isCollapsed: (categoryId: string) => collapsed.has(categoryId), toggleCategory }
}

const NOVENA_START_KEY = 'settings-novena-start'
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/

/**
 * The stored manual-start date (YYYY-MM-DD) of the São Josemaría novena, or null
 * when no manual run is set. A run started here shows the novena in the daily
 * list for nine days regardless of the calendar (see manualNovenaDayIndex). Pure
 * reader for non-reactive callers (the PDF export, the morning-review query);
 * reactive UI uses useNovenaStart below.
 */
export function readNovenaStart(): string | null {
  const v = localStorage.getItem(NOVENA_START_KEY)
  return v && ISO_DATE_RE.test(v) ? v : null
}

export function useNovenaStart(): {
  start: string | null
  setStart: (dateStr: string | null) => void
} {
  const [start, setStartState] = useState<string | null>(readNovenaStart)

  useEffect(() => onSettingsChanged(() => setStartState(readNovenaStart())), [])

  const setStart = (dateStr: string | null) => {
    // Empty string (not removal) so a "stop" syncs to other devices — collect/
    // apply key off `!= null`, so '' propagates and clears the run everywhere.
    setSyncedSetting(NOVENA_START_KEY, dateStr ?? '')
    setStartState(dateStr)
  }

  return { start, setStart }
}

const NOVENA_INTENTION_KEY = 'settings-novena-intention'

function readNovenaIntention(): NovenaIntention | null {
  const v = localStorage.getItem(NOVENA_INTENTION_KEY)
  return v === 'A' || v === 'B' ? v : null
}

/**
 * Which of each novena day's two intentions to show (A — to find work, B — to
 * work well), or null for both. Synced, so the choice follows the run onto the
 * other device; '' (not removal) is how "both" propagates, as with the start.
 */
export function useNovenaIntention(): [
  NovenaIntention | null,
  (value: NovenaIntention | null) => void,
] {
  const [intention, setIntentionState] = useState<NovenaIntention | null>(readNovenaIntention)

  useEffect(() => onSettingsChanged(() => setIntentionState(readNovenaIntention())), [])

  const setIntention = (value: NovenaIntention | null) => {
    setSyncedSetting(NOVENA_INTENTION_KEY, value ?? '')
    setIntentionState(value)
  }

  return [intention, setIntention]
}

const CONFESSION_ACCUSATION_KEY = 'settings-confession-accusation'

function readConfessionAccusation(): string {
  return localStorage.getItem(CONFESSION_ACCUSATION_KEY) ?? ''
}

/**
 * The user's own words for closing the accusation in confession (said before the
 * act of contrition). Synced; '' means "use the default formula", and is how a
 * reset propagates, as with the novena settings. Personal text lives only in the
 * user's synced data, never in the (public) repo.
 */
export function useConfessionAccusation(): [string, (value: string) => void] {
  const [text, setTextState] = useState(readConfessionAccusation)

  useEffect(() => onSettingsChanged(() => setTextState(readConfessionAccusation())), [])

  const setText = (value: string) => {
    setSyncedSetting(CONFESSION_ACCUSATION_KEY, value)
    setTextState(value)
  }

  return [text, setText]
}

const PRACTICE_FONT_SIZE_KEY = 'settings-practice-font-size'
const UI_FONT_SIZE_KEY = 'settings-ui-font-size'

export type FontSizeLevel = 'small' | 'medium' | 'large'

const practiceFontScales: Record<FontSizeLevel, number> = {
  small: 1,
  medium: 1.15,
  large: 1.35,
}

const uiFontScales: Record<FontSizeLevel, number> = {
  small: 0.9,
  medium: 1,
  large: 1.1,
}

function applyFontSize(key: string, scale: number) {
  document.documentElement.style.setProperty(key, String(scale))
}

export function usePracticeFontSize(): [FontSizeLevel, (level: FontSizeLevel) => void] {
  const [level, setLevelState] = useState<FontSizeLevel>(() => {
    return (localStorage.getItem(PRACTICE_FONT_SIZE_KEY) as FontSizeLevel) || 'medium'
  })

  useEffect(() => {
    applyFontSize('--font-scale-practice', practiceFontScales[level])
  }, [level])

  useEffect(
    () => onSettingsChanged(() => setLevelState((localStorage.getItem(PRACTICE_FONT_SIZE_KEY) as FontSizeLevel) || 'medium')),
    []
  )

  const setLevel = (value: FontSizeLevel) => {
    setSyncedSetting(PRACTICE_FONT_SIZE_KEY, value)
    setLevelState(value)
  }

  return [level, setLevel]
}

export function useUIFontSize(): [FontSizeLevel, (level: FontSizeLevel) => void] {
  const [level, setLevelState] = useState<FontSizeLevel>(() => {
    return (localStorage.getItem(UI_FONT_SIZE_KEY) as FontSizeLevel) || 'medium'
  })

  useEffect(() => {
    applyFontSize('--font-scale-ui', uiFontScales[level])
  }, [level])

  useEffect(
    () => onSettingsChanged(() => setLevelState((localStorage.getItem(UI_FONT_SIZE_KEY) as FontSizeLevel) || 'medium')),
    []
  )

  const setLevel = (value: FontSizeLevel) => {
    setSyncedSetting(UI_FONT_SIZE_KEY, value)
    setLevelState(value)
  }

  return [level, setLevel]
}
