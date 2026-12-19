import { useState } from 'react'
import { useNavigate } from 'react-router'
import { ChevronLeft, Check, Pencil, Sparkles } from 'lucide-react'
import { useUnconfessedEntries } from '../../hooks/useExamen'
import { useConfessionAccusation } from '../../hooks/useSettings'
import { formatDateShort, parseDate, formatDate, getToday } from '../../utils/dates'
import { Spinner } from '../shared/Spinner'
import { EmptyState } from '../shared/EmptyState'
import { ConfirmDialog } from '../shared/ConfirmDialog'

/** Said at the start of confession, shown above the items. */
const OPENING_FORMULAS = ['Pax!', 'Domine, tu omnia nosti, tu scis quia amo Te.']

/** The act of contrition, shown after the items and the accusation. */
const ACT_OF_CONTRITION = [
  'Domine Iesu Christe, Fili Dei, miserere mei, peccatoris.',
  'Senhor Jesus, Filho de Deus, tende piedade de mim, que sou um pecador.',
]

/** Closes the accusation until the user writes their own (useConfessionAccusation). */
const DEFAULT_ACCUSATION =
  'Acuso-me destes pecados e de todos os de minha vida passada. Deles peço perdão a Deus, e a vós, Padre, a penitência e a absolvição.'

const CARD =
  'p-4 bg-surface-card dark:bg-surface-card-dark rounded-lg border border-border dark:border-border-dark'
const FORMULA = 'font-bold text-text-primary dark:text-text-primary-dark'

function FormulaCard({ lines }: { lines: string[] }) {
  return (
    <div className={`${CARD} space-y-2`}>
      {lines.map((line) => (
        <p key={line} className={FORMULA}>
          {line}
        </p>
      ))}
    </div>
  )
}

function AccusationCard() {
  const [saved, setSaved] = useConfessionAccusation()
  const [draft, setDraft] = useState<string | null>(null)
  const text = saved.trim() || DEFAULT_ACCUSATION

  if (draft !== null) {
    const save = () => {
      // Empty brings the default formula back.
      setSaved(draft.trim())
      setDraft(null)
    }
    return (
      <div className={`${CARD} space-y-3`}>
        <textarea
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={DEFAULT_ACCUSATION}
          className="w-full h-40 px-4 py-3 bg-surface-secondary dark:bg-surface-dark border border-border dark:border-border-dark rounded-lg text-text-primary dark:text-text-primary-dark resize-none focus:outline-none focus:ring-2 focus:ring-primary/50 dark:focus:ring-ring-dark/30"
          autoFocus
        />
        <p className="text-xs text-text-muted dark:text-text-muted-dark">
          Deixe em branco para voltar ao texto padrão.
        </p>
        <div className="flex gap-3">
          <button
            onClick={() => setDraft(null)}
            className="flex-1 py-3 text-sm font-medium text-text-secondary dark:text-text-secondary-dark bg-surface-secondary dark:bg-surface-secondary-dark rounded-lg"
          >
            Cancelar
          </button>
          <button
            onClick={save}
            className="flex-1 py-3 text-sm font-medium text-btn-text dark:text-btn-dark-text bg-btn dark:bg-btn-dark rounded-lg"
          >
            Salvar
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className={`${CARD} flex items-start gap-2`}>
      <p className={`flex-1 min-w-0 whitespace-pre-line ${FORMULA}`}>{text}</p>
      <button
        onClick={() => setDraft(text)}
        className="p-1.5 -mr-1.5 -mt-1 text-text-muted hover:text-text-secondary dark:hover:text-text-secondary-dark transition-colors"
        aria-label="Editar acusação"
      >
        <Pencil className="w-4 h-4" />
      </button>
    </div>
  )
}

export function ConfessionView() {
  const navigate = useNavigate()
  const { entries, entriesByDate, isLoading, markAsConfessed } = useUnconfessedEntries()
  const [showConfirmDialog, setShowConfirmDialog] = useState(false)

  const handleMarkAllConfessed = async () => {
    const today = formatDate(getToday())
    const ids = entries.map((e) => e.id)
    await markAsConfessed(ids, today)
    setShowConfirmDialog(false)
  }

  if (isLoading) {
    return <Spinner className="h-64" />
  }

  const sortedDates = [...entriesByDate.keys()].sort((a, b) => b.localeCompare(a))

  return (
    <div className="min-h-full">
      <header className="sticky top-0 bg-surface-card dark:bg-surface-card-dark border-b border-border dark:border-border-dark z-10">
        <div className="flex items-center px-4 h-16 mx-auto w-full max-w-2xl">
          <button
            onClick={() => navigate(-1)}
            className="p-2 -ml-2 text-text-secondary dark:text-text-secondary-dark hover:bg-surface-secondary dark:hover:bg-surface-secondary-dark rounded-full transition-colors"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          <h1 className="flex-1 text-center font-heading text-lg font-semibold text-text-primary dark:text-text-primary-dark">
            Preparação para Confissão
          </h1>
          <div className="w-10" />
        </div>
      </header>

      <div className="p-4 space-y-8 mx-auto w-full max-w-2xl">
        <FormulaCard lines={OPENING_FORMULAS} />

        {entries.length === 0 ? (
          <EmptyState icon={Sparkles} message="Nenhum item pendente para confissão" />
        ) : (
          sortedDates.map((date) => {
            const dateEntries = entriesByDate.get(date) ?? []
            return (
              <section key={date}>
                <h3 className="font-heading text-xs font-medium text-text-muted dark:text-text-muted-dark uppercase tracking-widest mb-2">
                  {formatDateShort(parseDate(date))}
                </h3>
                <div className="space-y-2">
                  {dateEntries.map((entry) => (
                    <div
                      key={entry.id}
                      className="p-3 bg-surface-card dark:bg-surface-card-dark rounded-lg border border-border dark:border-border-dark border-l-[3px] border-l-[#9B6B6B]"
                    >
                      <p className="text-sm text-text-primary dark:text-text-primary-dark whitespace-pre-wrap">
                        {entry.text}
                      </p>
                    </div>
                  ))}
                </div>
              </section>
            )
          })
        )}

        <div className="space-y-3">
          <AccusationCard />
          <FormulaCard lines={ACT_OF_CONTRITION} />
        </div>
      </div>

      {entries.length > 0 && (
        <>
          <div className="sticky bottom-0 p-4 bg-surface-card/95 dark:bg-surface-card-dark/95 backdrop-blur-sm border-t border-border dark:border-border-dark">
            <div className="mx-auto w-full max-w-2xl">
              <button
                onClick={() => setShowConfirmDialog(true)}
                className="w-full py-3 bg-success hover:bg-success-dark text-white font-medium rounded-lg transition-colors flex items-center justify-center gap-2"
              >
                <Check className="w-5 h-5" />
                Marcar tudo como confessado
              </button>
            </div>
          </div>

          <ConfirmDialog
            isOpen={showConfirmDialog}
            title="Marcar como confessado"
            message={`Confirma que você confessou estes ${entries.length} itens?`}
            confirmLabel="Confirmar"
            onConfirm={handleMarkAllConfessed}
            onCancel={() => setShowConfirmDialog(false)}
          />
        </>
      )}
    </div>
  )
}
