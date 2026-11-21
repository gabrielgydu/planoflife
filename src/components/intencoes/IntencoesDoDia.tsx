import { useMemo } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { HeartHandshake, X } from 'lucide-react'
import { IntencoesScreen } from './IntencoesScreen'
import { useIntentions, useIntentionsPerDay } from '../../hooks/useIntentions'
import { intentionsForDay } from '../../data/intentions'
import { formatDateLong, isToday } from '../../utils/dates'
import type { Intention } from '../../types'

/** Nothing open, the day's set in a bottom sheet, or the whole list over the reader. */
export type IntencoesDoDiaView = 'closed' | 'sheet' | 'all'

function IntentionItems({
  title,
  items,
  groupName,
}: {
  title: string
  items: Intention[]
  groupName: (groupId: string) => string
}) {
  if (!items.length) return null
  return (
    <section aria-label={title}>
      <h3 className="px-4 pt-4 pb-1 font-heading text-xs font-medium text-text-muted dark:text-text-muted-dark uppercase tracking-widest">
        {title}
      </h3>
      <ul>
        {items.map((intention) => (
          <li key={intention.id} className="px-4 py-2">
            <p className="text-base text-text-primary dark:text-text-primary-dark whitespace-pre-line break-words">
              {intention.text}
            </p>
            <p className="mt-0.5 text-xs text-text-muted dark:text-text-muted-dark truncate">
              {groupName(intention.groupId)}
            </p>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** The bottom sheet: the pinned intentions and the day's window of the rotation. */
function DaySheet({
  viewDate,
  onOpenAll,
  onClose,
}: {
  viewDate: Date
  onOpenAll: () => void
  onClose: () => void
}) {
  const { groups, intentions, isLoading } = useIntentions()
  const [perDay] = useIntentionsPerDay()
  const { pinned, rotating } = useMemo(
    () => intentionsForDay(groups, intentions, viewDate, perDay),
    [groups, intentions, viewDate, perDay]
  )
  const groupName = (groupId: string) => groups.find((g) => g.id === groupId)?.name ?? ''
  const today = isToday(viewDate)
  const empty = !isLoading && pinned.length === 0 && rotating.length === 0

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center sm:items-center">
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.15 }}
        className="absolute inset-0 bg-black/40"
        onClick={onClose}
      />
      <motion.div
        initial={{ y: '100%' }}
        animate={{ y: 0 }}
        exit={{ y: '100%' }}
        transition={{ type: 'spring', damping: 30, stiffness: 300 }}
        role="dialog"
        aria-label="Intenções do dia"
        className="relative w-full max-w-lg max-h-[85dvh] flex flex-col bg-surface-card dark:bg-surface-card-dark rounded-t-2xl sm:rounded-2xl shadow-lg"
      >
        <div className="shrink-0 flex items-start gap-2 p-4 border-b border-border dark:border-border-dark">
          <div className="flex-1 min-w-0">
            <h2 className="font-heading text-lg font-semibold text-text-primary dark:text-text-primary-dark">
              {today ? 'Intenções de hoje' : 'Intenções do dia'}
            </h2>
            {!today && (
              <p className="text-sm text-text-muted dark:text-text-muted-dark truncate">
                {formatDateLong(viewDate)}
              </p>
            )}
          </div>
          <button
            onClick={onClose}
            className="p-2 -mr-2 -mt-1 text-text-secondary dark:text-text-secondary-dark hover:bg-surface-secondary dark:hover:bg-surface-secondary-dark rounded-full transition-colors"
            aria-label="Fechar"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto">
          {empty ? (
            <div className="flex flex-col items-center px-8 pt-10 pb-4 text-center">
              <HeartHandshake className="w-10 h-10 text-text-muted/50 dark:text-text-muted-dark/50 mb-4" />
              <p className="text-text-secondary dark:text-text-secondary-dark">
                Nenhuma intenção ainda
              </p>
            </div>
          ) : (
            <>
              <IntentionItems title="Sempre" items={pinned} groupName={groupName} />
              <IntentionItems
                title={today ? 'Hoje' : 'Neste dia'}
                items={rotating}
                groupName={groupName}
              />
            </>
          )}
        </div>

        <div className="shrink-0 p-4 pb-[calc(1rem+var(--safe-area-bottom))]">
          <button
            onClick={onOpenAll}
            className={
              empty
                ? 'w-full py-3 text-sm font-medium text-btn-text dark:text-btn-dark-text bg-btn dark:bg-btn-dark rounded-lg'
                : 'w-full py-3 text-sm font-medium text-text-secondary dark:text-text-secondary-dark bg-surface-secondary dark:bg-surface-secondary-dark rounded-lg'
            }
          >
            {empty ? 'Escrever intenções' : 'Ver todas'}
          </button>
        </div>
      </motion.div>
    </div>
  )
}

interface IntencoesDoDiaProps {
  /** The day the reader is showing: another day shows that day's set. */
  viewDate: Date
  view: IntencoesDoDiaView
  onChange: (view: IntencoesDoDiaView) => void
}

/**
 * The intentions inside the Santa Missa reader: a bottom sheet with the day's set
 * (pinned + rotation) and, from its "Ver todas", the whole list.
 *
 * The list opens OVER the reader instead of navigating to its Devocionário page:
 * the reader is an overlay held in DailyView's state, so leaving the route would
 * close it (and reset the day being viewed) — losing the Missa screen in the
 * middle of Mass. Closing the list goes back to the sheet, which by then shows
 * whatever was just changed.
 *
 * Render it inside the reader's root, which is its stacking context. It needs no
 * liturgy data, so it works while the readings are loading or unavailable.
 */
export function IntencoesDoDia({ viewDate, view, onChange }: IntencoesDoDiaProps) {
  return (
    <AnimatePresence>
      {view !== 'closed' && (
        <DaySheet
          key="sheet"
          viewDate={viewDate}
          onOpenAll={() => onChange('all')}
          onClose={() => onChange('closed')}
        />
      )}
      {view === 'all' && (
        // Opacity only: a transform here would make this box the containing block
        // of the list's own fixed sheets and dialogs.
        <motion.div
          key="all"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.15 }}
          className="fixed inset-0 z-40 flex flex-col bg-surface dark:bg-surface-dark pt-[var(--safe-area-top)]"
        >
          <div className="flex-1 min-h-0 overflow-y-auto pb-[var(--safe-area-bottom)]">
            <IntencoesScreen onBack={() => onChange('sheet')} />
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
