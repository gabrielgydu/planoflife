import { useMemo } from 'react'
import { CalendarHeart } from 'lucide-react'
import { feastsOn, FEAST_RANK_LABEL, type Feast } from '../../data/feasts'
import { addDay, isToday } from '../../utils/dates'

interface FeastCardProps {
  /** The day being viewed in DailyView — the card follows it, not the real today. */
  date: Date
}

function FeastLine({ feast }: { feast: Feast }) {
  return (
    <li>
      <p className="text-sm text-text-primary dark:text-text-primary-dark">{feast.name}</p>
      <p className="text-xs text-text-secondary dark:text-text-secondary-dark">
        {FEAST_RANK_LABEL[feast.rank]}
        {feast.detail && ` · ${feast.detail}`}
      </p>
    </li>
  )
}

/**
 * "Hoje é festa" / "Amanhã é dia de festa": the feasts of the viewed day and of the day after
 * it, from the feast calendar (data/feasts.ts). Renders nothing on an ordinary day whose
 * tomorrow is ordinary too.
 *
 * The card belongs to the VIEWED day. "Hoje" and "Amanhã" are only true when that day is the
 * real today, so on any other day the two headings turn neutral — the header above already says
 * which day is on screen.
 */
export function FeastCard({ date }: FeastCardProps) {
  const today = useMemo(() => feastsOn(date), [date])
  const tomorrow = useMemo(() => feastsOn(addDay(date, 1)), [date])

  if (today.length === 0 && tomorrow.length === 0) return null

  const viewingToday = isToday(date)
  const sections = [
    { key: 'today', label: viewingToday ? 'Hoje é festa' : 'Dia de festa', feasts: today },
    { key: 'tomorrow', label: viewingToday ? 'Amanhã é dia de festa' : 'No dia seguinte', feasts: tomorrow },
  ].filter((section) => section.feasts.length > 0)

  return (
    <div className="px-4 py-3 bg-surface-secondary dark:bg-surface-secondary-dark border border-border dark:border-border-dark rounded-lg">
      <div className="flex items-start gap-3">
        <CalendarHeart className="w-5 h-5 text-primary dark:text-primary-light mt-0.5 shrink-0" />
        <div className="flex-1 min-w-0 space-y-2.5">
          {sections.map((section) => (
            <section key={section.key}>
              <h2 className="text-xs font-heading font-medium text-text-secondary dark:text-text-secondary-dark uppercase tracking-wide mb-1">
                {section.label}
              </h2>
              <ul className="space-y-1.5">
                {section.feasts.map((feast) => (
                  <FeastLine key={feast.id} feast={feast} />
                ))}
              </ul>
            </section>
          ))}
        </div>
      </div>
    </div>
  )
}
