import { Link } from 'react-router'
import { ChevronRight } from 'lucide-react'
import { SectionHeading } from '../devocionario/SectionHeading'
import { useBackState } from '../../hooks/useBackNavigation'
import { useIntentions } from '../../hooks/useIntentions'

/**
 * The Devocionário's way into the intentions list. Counts only: the intentions
 * themselves are names of people, and stay one tap away rather than on a screen
 * that gets opened next to someone else.
 */
export function IntencoesRow() {
  const state = useBackState()
  const { sections, isLoading } = useIntentions()
  const active = sections.flatMap((s) => s.intentions)
  const pinned = active.filter((i) => i.isPinned).length

  const subtitle = isLoading
    ? ''
    : active.length === 0
      ? 'Pessoas e intenções por quem rezar'
      : `${active.length} ${active.length === 1 ? 'intenção' : 'intenções'}` +
        (pinned ? ` · ${pinned} ${pinned === 1 ? 'fixada' : 'fixadas'}` : '')

  return (
    <div>
      <SectionHeading>Intenções</SectionHeading>
      <Link
        to="/devocionario/intencoes"
        state={state}
        className="flex items-center gap-2 px-4 py-3 hover:bg-surface-secondary dark:hover:bg-surface-secondary-dark transition-colors"
      >
        <span className="flex-1 min-w-0">
          <span className="block text-sm text-text-primary dark:text-text-primary-dark truncate">
            Minhas intenções
          </span>
          <span className="block text-xs text-text-muted dark:text-text-muted-dark truncate mt-0.5 min-h-4">
            {subtitle}
          </span>
        </span>
        <ChevronRight className="w-5 h-5 shrink-0 text-text-muted" />
      </Link>
    </div>
  )
}
