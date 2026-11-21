import { useRef, useState } from 'react'
import { motion, AnimatePresence } from 'motion/react'
import { CalendarDays, Check, ChevronDown, ChevronLeft, Plus } from 'lucide-react'
import { useDirecaoTopics } from '../../hooks/useDirecaoTopics'
import { useGoBack } from '../../hooks/useBackNavigation'
import {
  formatDate,
  formatDateShort,
  getToday,
  getTodayStr,
  parseDate,
  relativeDayLabel,
  subDay,
} from '../../utils/dates'
import { Spinner } from '../shared/Spinner'
import { ConfirmDialog } from '../shared/ConfirmDialog'
import { ShowMoreButton } from '../devocionario/ShowMoreButton'
import { DirecaoTopicSheet } from './DirecaoTopicSheet'
import type { DirecaoTopic } from '../../types'

// "Já falados" opens on the last few directions; the rest come a handful at a time.
const FIRST_DAYS = 3
const MORE_DAYS = 5

// The day a tick stamps. Hoje and Ontem are kept as words, not as dates, and
// resolved at the tap: a page left open past midnight still stamps the right day.
type MarkDay = { kind: 'today' } | { kind: 'yesterday' } | { kind: 'date'; date: string }

function resolveMarkDay(mark: MarkDay): string {
  if (mark.kind === 'date') return mark.date
  return formatDate(mark.kind === 'today' ? getToday() : subDay(getToday(), 1))
}

/** "7 de novembro", with the year once it isn't this one. */
function formatDay(dateStr: string): string {
  const date = parseDate(dateStr)
  const short = formatDateShort(date)
  return date.getFullYear() === getToday().getFullYear() ? short : `${short} de ${date.getFullYear()}`
}

function markDayLabel(mark: MarkDay): string {
  if (mark.kind === 'today') return 'Hoje'
  if (mark.kind === 'yesterday') return 'Ontem'
  return formatDay(mark.date)
}

/** A date group's heading: "Hoje · 21 de novembro", "7 de novembro". */
function dayHeading(dateStr: string): string {
  const relative = relativeDayLabel(parseDate(dateStr))
  return relative ? `${relative} · ${formatDay(dateStr)}` : formatDay(dateStr)
}

const rowMotion = {
  initial: { opacity: 0, height: 0 },
  animate: { opacity: 1, height: 'auto' },
  exit: { opacity: 0, height: 0 },
  transition: { duration: 0.18, ease: 'easeOut' },
} as const

function TopicRow({
  topic,
  checked,
  onToggle,
  onOpen,
}: {
  topic: DirecaoTopic
  checked: boolean
  onToggle: () => void
  onOpen: () => void
}) {
  return (
    <motion.li {...rowMotion} className="overflow-hidden">
      <div className="flex items-start">
        {/* The padding is the tap target; the circle itself stays the size of the
            daily list's. */}
        <motion.button
          onClick={onToggle}
          whileTap={{ scale: 1.15 }}
          transition={{ type: 'spring', stiffness: 400, damping: 15 }}
          className="shrink-0 p-3 -ml-3"
          aria-label={checked ? 'Reabrir assunto' : 'Marcar como falado'}
          aria-pressed={checked}
        >
          <span
            className={`w-5 h-5 rounded-full flex items-center justify-center transition-all duration-200 ${
              checked
                ? 'bg-btn border-[1.5px] border-btn dark:bg-btn-dark dark:border-btn-dark'
                : 'border-[1.5px] border-border dark:border-border-dark'
            }`}
          >
            {checked && (
              <Check className="w-3 h-3 text-btn-text dark:text-btn-dark-text" strokeWidth={3} />
            )}
          </span>
        </motion.button>
        <button
          onClick={onOpen}
          className={`flex-1 min-w-0 py-3 text-sm text-left whitespace-pre-wrap break-words rounded transition-colors hover:bg-surface-secondary dark:hover:bg-surface-secondary-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary dark:focus-visible:ring-primary-light ${
            checked
              ? 'text-text-secondary dark:text-text-secondary-dark'
              : 'text-text-primary dark:text-text-primary-dark'
          }`}
        >
          {topic.text}
        </button>
      </div>
    </motion.li>
  )
}

/**
 * Topics to bring to spiritual direction: a to-do list that remembers when each
 * topic was talked about. Whatever wasn't reached stays under "Para a próxima",
 * oldest first, so it carries over by itself; the topics ticked on one day are the
 * record of that direction. What the director said is deliberately not kept here.
 */
export function DirecaoView() {
  const goBack = useGoBack('/examen')
  const {
    open,
    discussed,
    isLoading,
    addTopic,
    updateTopic,
    markDiscussed,
    reopenTopic,
    deleteTopic,
  } = useDirecaoTopics()

  const [draft, setDraft] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  // Plain component state on purpose: remembered while the page is open (ticking
  // five topics for yesterday is one choice, not five), back to Hoje on the next visit.
  const [markDay, setMarkDay] = useState<MarkDay>({ kind: 'today' })
  const [pickingDay, setPickingDay] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null)
  const [shownDays, setShownDays] = useState(FIRST_DAYS)

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault()
    const text = draft.trim()
    if (!text) return
    // Cleared before the write, so a second Enter can't add the same topic twice.
    setDraft('')
    await addTopic(text)
    // The field keeps the focus (and, on a phone, the keyboard) for the next topic,
    // also when the + button took it.
    inputRef.current?.focus()
  }

  const pickMarkDay = (mark: MarkDay) => {
    setMarkDay(mark)
    setPickingDay(false)
  }

  const pickDate = (value: string) => {
    const today = getTodayStr()
    if (!value || value === today) pickMarkDay({ kind: 'today' })
    else if (value === formatDate(subDay(getToday(), 1))) pickMarkDay({ kind: 'yesterday' })
    else pickMarkDay({ kind: 'date', date: value })
  }

  const handleDelete = async () => {
    if (!deleteTarget) return
    await deleteTopic(deleteTarget)
    setDeleteTarget(null)
    setEditingId(null)
  }

  if (isLoading) {
    return <Spinner className="h-64" />
  }

  const editing =
    editingId === null
      ? null
      : (open.find((t) => t.id === editingId) ??
        discussed.flatMap((d) => d.topics).find((t) => t.id === editingId) ??
        null)

  const visibleDays = discussed.slice(0, shownDays)
  const hiddenTopics = discussed.slice(shownDays).reduce((n, day) => n + day.topics.length, 0)
  const isEmpty = open.length === 0 && discussed.length === 0
  const chipClasses = (active: boolean) =>
    `px-3 py-1.5 text-xs rounded-full transition-colors ${
      active
        ? 'bg-btn text-btn-text dark:bg-btn-dark dark:text-btn-dark-text'
        : 'bg-surface-secondary dark:bg-surface-secondary-dark text-text-secondary dark:text-text-secondary-dark'
    }`

  return (
    <div className="min-h-full">
      <header className="sticky top-0 bg-surface-card dark:bg-surface-card-dark border-b border-border dark:border-border-dark z-10">
        <div className="flex items-center px-4 h-16 mx-auto w-full max-w-2xl">
          <button
            onClick={goBack}
            className="p-2 -ml-2 text-text-secondary dark:text-text-secondary-dark hover:bg-surface-secondary dark:hover:bg-surface-secondary-dark rounded-full transition-colors"
            aria-label="Voltar"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          <h1 className="flex-1 text-center font-heading text-lg font-semibold text-text-primary dark:text-text-primary-dark">
            Direção espiritual
          </h1>
          <div className="w-10" />
        </div>
      </header>

      <div className="p-4 space-y-8 mx-auto w-full max-w-2xl">
        <form onSubmit={handleAdd} className="relative">
          <button
            type="submit"
            disabled={!draft.trim()}
            className="absolute left-1 top-1/2 -translate-y-1/2 p-2 text-text-muted dark:text-text-muted-dark enabled:text-primary dark:enabled:text-primary-light rounded-full transition-colors"
            aria-label="Adicionar assunto"
          >
            <Plus className="w-4 h-4" />
          </button>
          <input
            ref={inputRef}
            type="text"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            className="w-full pl-10 pr-4 py-3 text-sm bg-surface-secondary dark:bg-surface-secondary-dark border border-border dark:border-border-dark rounded-lg text-text-primary dark:text-text-primary-dark placeholder:text-text-muted dark:placeholder:text-text-muted-dark focus:outline-none focus:ring-2 focus:ring-primary/50 dark:focus:ring-ring-dark/30"
            placeholder="Novo assunto…"
            aria-label="Novo assunto"
            enterKeyHint="done"
            autoComplete="off"
          />
        </form>

        {isEmpty && (
          <p className="px-2 text-sm text-center text-text-muted dark:text-text-muted-dark">
            Anote aqui, quando lembrar, o que quer levar à direção espiritual.
          </p>
        )}

        {open.length > 0 && (
          <section>
            <div className="flex items-center justify-between gap-3 mb-1 pb-2 border-b border-border/40 dark:border-border-dark/40">
              <h2 className="font-heading text-sm font-semibold uppercase tracking-wide text-text-secondary dark:text-text-secondary-dark">
                Para a próxima · {open.length}
              </h2>
              {/* The day a tick stamps. Off Hoje it takes the app's amber, so a tick
                  that will land on another day is never a surprise. */}
              <button
                onClick={() => setPickingDay((v) => !v)}
                className={`flex items-center gap-1.5 px-2.5 py-1 text-xs rounded-full transition-colors ${
                  markDay.kind === 'today'
                    ? 'text-text-muted dark:text-text-muted-dark hover:bg-surface-secondary dark:hover:bg-surface-secondary-dark'
                    : 'bg-[#A89548]/15 text-[#A89548]'
                }`}
                aria-expanded={pickingDay}
                aria-label={`Falado em: ${markDayLabel(markDay)}. Mudar a data`}
              >
                <CalendarDays className="w-3.5 h-3.5 shrink-0" />
                {markDayLabel(markDay)}
                <ChevronDown
                  className={`w-3.5 h-3.5 shrink-0 transition-transform ${pickingDay ? 'rotate-180' : ''}`}
                />
              </button>
            </div>

            <AnimatePresence initial={false}>
              {pickingDay && (
                <motion.div
                  key="mark-day"
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={{ duration: 0.18, ease: 'easeOut' }}
                  className="overflow-hidden"
                >
                  <div className="flex flex-wrap items-center gap-2 py-3">
                    <span className="text-xs text-text-muted dark:text-text-muted-dark">
                      Marcar como falado em
                    </span>
                    <button
                      onClick={() => pickMarkDay({ kind: 'today' })}
                      className={chipClasses(markDay.kind === 'today')}
                    >
                      Hoje
                    </button>
                    <button
                      onClick={() => pickMarkDay({ kind: 'yesterday' })}
                      className={chipClasses(markDay.kind === 'yesterday')}
                    >
                      Ontem
                    </button>
                    {/* A third chip with the native date field laid invisibly over it:
                        an empty date field draws as a blank box on iOS and as
                        "mm/dd/yyyy" elsewhere, neither of which reads as a choice.
                        The tap still lands on the field, so the system picker opens. */}
                    <label className={`relative ${chipClasses(markDay.kind === 'date')}`}>
                      {markDay.kind === 'date' ? formatDay(markDay.date) : 'Outra…'}
                      <input
                        type="date"
                        value={markDay.kind === 'date' ? markDay.date : ''}
                        max={getTodayStr()}
                        onChange={(e) => pickDate(e.target.value)}
                        onClick={(e) => {
                          // Desktop browsers open the picker only from the field's
                          // own calendar icon, which is invisible here.
                          try {
                            e.currentTarget.showPicker?.()
                          } catch {
                            // Not allowed or not supported: the field still takes typing.
                          }
                        }}
                        className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                        aria-label="Outra data"
                      />
                    </label>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            <ul>
              <AnimatePresence initial={false}>
                {open.map((topic) => (
                  <TopicRow
                    key={topic.id}
                    topic={topic}
                    checked={false}
                    onToggle={() => markDiscussed(topic.id, resolveMarkDay(markDay))}
                    onOpen={() => setEditingId(topic.id)}
                  />
                ))}
              </AnimatePresence>
            </ul>
          </section>
        )}

        {discussed.length > 0 && (
          <section>
            <h2 className="pb-2 border-b border-border/40 dark:border-border-dark/40 font-heading text-sm font-semibold uppercase tracking-wide text-text-secondary dark:text-text-secondary-dark">
              Já falados
            </h2>
            {visibleDays.map((day) => (
              <div key={day.date} className="mt-4">
                <h3 className="flex items-center gap-3 font-heading text-xs font-medium text-text-muted dark:text-text-muted-dark uppercase tracking-widest">
                  {dayHeading(day.date)}
                  <span className="flex-1 border-t border-border/40 dark:border-border-dark/40" />
                </h3>
                <ul>
                  <AnimatePresence initial={false}>
                    {day.topics.map((topic) => (
                      <TopicRow
                        key={topic.id}
                        topic={topic}
                        checked
                        onToggle={() => reopenTopic(topic.id)}
                        onOpen={() => setEditingId(topic.id)}
                      />
                    ))}
                  </AnimatePresence>
                </ul>
              </div>
            ))}
            {hiddenTopics > 0 && (
              <div className="mt-2 -mx-4">
                <ShowMoreButton
                  remaining={hiddenTopics}
                  onClick={() => setShownDays((n) => n + MORE_DAYS)}
                />
              </div>
            )}
          </section>
        )}
      </div>

      <AnimatePresence>
        {editing && (
          <DirecaoTopicSheet
            key={editing.id}
            topic={editing}
            onSave={(changes) => updateTopic(editing.id, changes)}
            onReopen={() => reopenTopic(editing.id)}
            onDelete={() => setDeleteTarget(editing.id)}
            onClose={() => setEditingId(null)}
          />
        )}
      </AnimatePresence>

      <ConfirmDialog
        isOpen={deleteTarget !== null}
        title="Excluir assunto"
        message="Tem certeza que deseja excluir este assunto?"
        confirmLabel="Excluir"
        variant="danger"
        onConfirm={handleDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  )
}
