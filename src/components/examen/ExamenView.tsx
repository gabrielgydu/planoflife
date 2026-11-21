import { useState } from 'react'
import { motion } from 'motion/react'
import { Link, useParams } from 'react-router'
import { Plus, BookOpen, CalendarDays, HelpCircle, Compass, Eye, EyeOff } from 'lucide-react'
import { Header } from '../layout/Header'
import { ExamenEntryCard } from './ExamenEntryCard'
import { ExamenEntryForm } from './ExamenEntryForm'
import { MarkdownRenderer } from '../shared/MarkdownRenderer'
import { Spinner } from '../shared/Spinner'
import { prayerText, prayerTitle } from '../../data/devocionario'
import { useExamenEntries } from '../../hooks/useExamen'
import { usePrayer } from '../../hooks/usePrayers'
import { usePropositoTarget, setPropositoForDate } from '../../hooks/usePropositos'
import { useOpenDirecaoCount } from '../../hooks/useDirecaoTopics'
import { useBackState } from '../../hooks/useBackNavigation'
import { formatDate, getToday, parseDate, addDay, subDay } from '../../utils/dates'
import { EXAMEN_COLORS, EXAMEN_LABELS } from '../../utils/constants'
import type { ExamenCategory, ExamenEntry } from '../../types'

// The examen's sibling pages. They used to be split across two
// presentations — Histórico and Confissão as bare icons in the day header,
// Perguntas as a labelled link at the foot of the page — which left the header
// too crowded to show a long date: "quarta-feira, 30 de setembro" truncated on
// a phone once the header also had to carry both day chevrons. One labelled row
// above the content keeps them all a single tap away, gives the date the whole
// header, and names what the two icons never did.
//
// Direção (the topics to bring to spiritual direction) sits here because it is
// Confissão's twin: things noted as they come up, then the day they were brought.
const DIRECAO_LINK = '/examen/direcao'
const EXAMEN_LINKS = [
  { to: '/examen/history', label: 'Histórico', icon: CalendarDays },
  { to: '/examen/confession', label: 'Confissão', icon: BookOpen },
  { to: '/examen/questions', label: 'Perguntas', icon: HelpCircle },
  { to: DIRECAO_LINK, label: 'Direção', icon: Compass },
]

// "Acaba sempre o teu exame com um ato de Amor" (Caminho 246): the Devocionário's
// act of love closes the page. It is the live prayer row, as in PracticeReader, so
// an edit in the Devocionário shows here too.
const CLOSING_PRAYER_ID = 'ato-de-caridade'

export function ExamenView() {
  const { date: dateParam } = useParams<{ date: string }>()
  const [currentDate, setCurrentDate] = useState(() =>
    dateParam ? parseDate(dateParam) : getToday()
  )
  const [showEntryForm, setShowEntryForm] = useState(false)
  const [formCategory, setFormCategory] = useState<ExamenCategory>('gracias')
  const [editingEntry, setEditingEntry] = useState<ExamenEntry | null>(null)
  // The Perdón entries are the page's faults: hidden until asked for, so the
  // page can be open on a phone others can see. Deliberately plain component
  // state, not a persisted preference — every visit starts hidden again.
  const [showFaults, setShowFaults] = useState(false)

  const dateStr = formatDate(currentDate)
  // Keyed off the clock, not the viewed day: a propósito is for the day you can
  // still live it out on, even when promoted from an older examen.
  const propositoTarget = usePropositoTarget()
  const { entriesByCategory, addEntry, updateEntry, deleteEntry, toggleConfession, isLoading } =
    useExamenEntries(dateStr)
  const closingPrayer = usePrayer(CLOSING_PRAYER_ID)
  const openDirecaoCount = useOpenDirecaoCount()
  const backState = useBackState()

  const handlePrevDay = () => setCurrentDate((d) => subDay(d, 1))
  const handleNextDay = () => setCurrentDate((d) => addDay(d, 1))
  const handleToday = () => setCurrentDate(getToday())

  const handleAddEntry = (category: ExamenCategory) => {
    setFormCategory(category)
    setEditingEntry(null)
    setShowEntryForm(true)
  }

  const handleEditEntry = (entry: ExamenEntry) => {
    setFormCategory(entry.category)
    setEditingEntry(entry)
    setShowEntryForm(true)
  }

  const handleSaveEntry = async (text: string, isForConfession: boolean) => {
    if (editingEntry) {
      await updateEntry(editingEntry.id, { text, isForConfession })
    } else {
      await addEntry(formCategory, text, isForConfession)
    }
    setShowEntryForm(false)
    setEditingEntry(null)
  }

  const handleMakeProposito = async (entry: ExamenEntry) => {
    await setPropositoForDate(propositoTarget.date, entry.text, entry.id)
  }

  if (isLoading) {
    return <Spinner className="h-64" />
  }

  return (
    <div className="flex flex-col min-h-full">
      <Header
        date={currentDate}
        onPrevDay={handlePrevDay}
        onNextDay={handleNextDay}
        onToday={handleToday}
      />

      <nav className="flex mx-auto w-full max-w-2xl border-b border-border dark:border-border-dark">
        {EXAMEN_LINKS.map((link) => (
          <Link
            key={link.to}
            to={link.to}
            state={backState}
            className="flex-1 min-w-0 flex items-center justify-center gap-1.5 py-3 text-xs whitespace-nowrap text-text-secondary dark:text-text-secondary-dark hover:text-text-primary dark:hover:text-text-primary-dark hover:bg-surface-secondary dark:hover:bg-surface-secondary-dark transition-colors"
          >
            <link.icon className="w-4 h-4 shrink-0" />
            {link.label}
            {link.to === DIRECAO_LINK && openDirecaoCount > 0 && (
              <span
                className="-ml-0.5 min-w-4 px-0.5 rounded-full bg-surface-secondary dark:bg-surface-secondary-dark text-[10px] leading-4 text-center text-text-secondary dark:text-text-secondary-dark"
                aria-label={
                  openDirecaoCount === 1 ? '1 assunto em aberto' : `${openDirecaoCount} assuntos em aberto`
                }
              >
                {openDirecaoCount}
              </span>
            )}
          </Link>
        ))}
      </nav>

      <motion.div
        className="flex-1 p-4 space-y-8 mx-auto w-full max-w-2xl"
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.2 }}
        key={dateStr}
      >
        {(['gracias', 'perdon', 'ayudame'] as ExamenCategory[]).map((category) => {
          const entries = entriesByCategory[category]
          const canHide = category === 'perdon' && entries.length > 0
          const isHidden = canHide && !showFaults
          return (
            <section key={category}>
              <div
                className="flex items-center justify-between mb-3 pb-2 border-b-2"
                style={{ borderColor: EXAMEN_COLORS[category] }}
              >
                <h2
                  className="font-heading text-sm font-semibold uppercase tracking-widest"
                  style={{ color: EXAMEN_COLORS[category] }}
                >
                  {EXAMEN_LABELS[category]}
                </h2>
                <div className="flex items-center gap-1">
                  {canHide && (
                    <button
                      onClick={() => setShowFaults((v) => !v)}
                      className="p-1 hover:bg-surface-secondary dark:hover:bg-surface-secondary-dark rounded transition-colors"
                      style={{ color: EXAMEN_COLORS[category] }}
                      aria-label={showFaults ? 'Ocultar' : 'Mostrar'}
                      aria-pressed={showFaults}
                    >
                      {showFaults ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                    </button>
                  )}
                  <button
                    onClick={() => handleAddEntry(category)}
                    className="p-1 hover:bg-surface-secondary dark:hover:bg-surface-secondary-dark rounded transition-colors"
                    style={{ color: EXAMEN_COLORS[category] }}
                  >
                    <Plus className="w-5 h-5" />
                  </button>
                </div>
              </div>

              {entries.length === 0 ? (
                <button
                  onClick={() => handleAddEntry(category)}
                  className="w-full py-4 text-sm text-text-muted dark:text-text-muted-dark border border-dashed border-border dark:border-border-dark rounded-lg hover:border-text-muted dark:hover:border-text-muted-dark transition-colors"
                >
                  Toque para adicionar
                </button>
              ) : isHidden ? (
                <button
                  onClick={() => setShowFaults(true)}
                  className="w-full py-4 flex items-center justify-center gap-2 text-sm text-text-muted dark:text-text-muted-dark border border-dashed border-border dark:border-border-dark rounded-lg hover:border-text-muted dark:hover:border-text-muted-dark transition-colors"
                >
                  <EyeOff className="w-4 h-4" />
                  {entries.length === 1 ? '1 item oculto' : `${entries.length} itens ocultos`}
                </button>
              ) : (
                <div className="space-y-2">
                  {entries.map((entry) => (
                    <ExamenEntryCard
                      key={entry.id}
                      entry={entry}
                      onEdit={() => handleEditEntry(entry)}
                      onDelete={() => deleteEntry(entry.id)}
                      onToggleConfession={() => toggleConfession(entry.id)}
                      onMakeProposito={
                        category === 'ayudame' ? () => handleMakeProposito(entry) : undefined
                      }
                      propositoTargetLabel={propositoTarget.isTomorrow ? 'amanhã' : 'hoje'}
                    />
                  ))}
                </div>
              )}
            </section>
          )
        })}

        {closingPrayer && (
          <section>
            <h2 className="mb-3 pb-1.5 border-b border-border/40 dark:border-border-dark/40 font-heading text-sm font-semibold uppercase tracking-wide text-text-secondary dark:text-text-secondary-dark">
              {prayerTitle(closingPrayer, 'pt')}
            </h2>
            <MarkdownRenderer markdown={prayerText(closingPrayer, 'pt')} className="prose-prayer" />
          </section>
        )}
      </motion.div>

      <ExamenEntryForm
        isOpen={showEntryForm}
        category={formCategory}
        entry={editingEntry}
        onSave={handleSaveEntry}
        onClose={() => {
          setShowEntryForm(false)
          setEditingEntry(null)
        }}
      />
    </div>
  )
}
