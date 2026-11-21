import { useState } from 'react'
import { motion } from 'motion/react'
import { RotateCcw, Trash2, X } from 'lucide-react'
import { getTodayStr } from '../../utils/dates'
import type { DirecaoTopic } from '../../types'

interface DirecaoTopicSheetProps {
  topic: DirecaoTopic
  onSave: (changes: Partial<Pick<DirecaoTopic, 'text' | 'discussedOn'>>) => Promise<void>
  onReopen: () => Promise<void>
  onDelete: () => void
  onClose: () => void
}

/**
 * Bottom sheet for one direction topic: its text, and — once it has been talked
 * about — the day it was, with the way back to "Para a próxima". Saved explicitly
 * (every write schedules an encrypted push), like the other sheets of the app.
 * Mounted per topic by the page, inside its AnimatePresence.
 */
export function DirecaoTopicSheet({
  topic,
  onSave,
  onReopen,
  onDelete,
  onClose,
}: DirecaoTopicSheetProps) {
  const [text, setText] = useState(topic.text)
  const [day, setDay] = useState(topic.discussedOn ?? '')
  const discussed = topic.discussedOn !== null

  const save = async () => {
    const value = text.trim()
    if (!value) return
    const changes: Partial<Pick<DirecaoTopic, 'text' | 'discussedOn'>> = {}
    if (value !== topic.text) changes.text = value
    // A cleared date field is "no change", never a reopen: Reabrir is its own button.
    if (discussed && day && day !== topic.discussedOn) changes.discussedOn = day
    if (Object.keys(changes).length > 0) await onSave(changes)
    onClose()
  }

  const reopen = async () => {
    await onReopen()
    onClose()
  }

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
        className="relative w-full max-w-lg bg-surface-card dark:bg-surface-card-dark rounded-t-2xl sm:rounded-2xl shadow-lg"
        role="dialog"
        aria-label="Editar assunto"
      >
        <div className="flex items-center gap-1 p-4 border-b border-border dark:border-border-dark">
          <h2 className="flex-1 font-heading text-lg font-semibold text-text-primary dark:text-text-primary-dark">
            Editar assunto
          </h2>
          <button
            onClick={onDelete}
            className="p-2 text-text-muted dark:text-text-muted-dark hover:text-[#9B6B6B] hover:bg-surface-secondary dark:hover:bg-surface-secondary-dark rounded-full transition-colors"
            aria-label="Excluir assunto"
          >
            <Trash2 className="w-5 h-5" />
          </button>
          <button
            onClick={onClose}
            className="p-2 -mr-2 text-text-secondary dark:text-text-secondary-dark hover:bg-surface-secondary dark:hover:bg-surface-secondary-dark rounded-full transition-colors"
            aria-label="Fechar"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 space-y-4 pb-[calc(1rem+var(--safe-area-bottom))]">
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Assunto…"
            aria-label="Assunto"
            className="w-full h-28 px-4 py-3 text-sm bg-surface-secondary dark:bg-surface-dark border border-border dark:border-border-dark rounded-lg text-text-primary dark:text-text-primary-dark resize-none focus:outline-none focus:ring-2 focus:ring-primary/50 dark:focus:ring-ring-dark/30"
          />

          {discussed && (
            <div className="flex items-center gap-3">
              <label
                htmlFor="direcao-topic-day"
                className="text-sm text-text-secondary dark:text-text-secondary-dark"
              >
                Falado em
              </label>
              <input
                id="direcao-topic-day"
                type="date"
                value={day}
                max={getTodayStr()}
                onChange={(e) => setDay(e.target.value)}
                className="px-3 py-2 text-sm bg-surface-secondary dark:bg-surface-dark dark:scheme-dark border border-border dark:border-border-dark rounded-lg text-text-primary dark:text-text-primary-dark focus:outline-none focus:ring-2 focus:ring-primary/50 dark:focus:ring-ring-dark/30"
              />
              <button
                onClick={reopen}
                className="ml-auto flex items-center gap-1.5 px-3 py-2 text-sm text-text-secondary dark:text-text-secondary-dark hover:bg-surface-secondary dark:hover:bg-surface-secondary-dark rounded-lg transition-colors"
              >
                <RotateCcw className="w-4 h-4" />
                Reabrir
              </button>
            </div>
          )}

          <div className="flex gap-3">
            <button
              onClick={onClose}
              className="flex-1 py-3 text-sm font-medium text-text-secondary dark:text-text-secondary-dark bg-surface-secondary dark:bg-surface-secondary-dark rounded-lg"
            >
              Cancelar
            </button>
            <button
              onClick={save}
              disabled={!text.trim()}
              className="flex-1 py-3 text-sm font-medium text-btn-text dark:text-btn-dark-text bg-btn dark:bg-btn-dark rounded-lg disabled:opacity-50"
            >
              Salvar
            </button>
          </div>
        </div>
      </motion.div>
    </div>
  )
}
