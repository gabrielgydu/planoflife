import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import {
  Archive,
  ArchiveRestore,
  Check,
  ChevronDown,
  ChevronLeft,
  HeartHandshake,
  ListOrdered,
  Minus,
  Pencil,
  Pin,
  Plus,
  Trash2,
} from 'lucide-react'
import { Spinner } from '../shared/Spinner'
import { ConfirmDialog } from '../shared/ConfirmDialog'
import { SortableRows } from './SortableRows'
import { useIntentions, useIntentionsPerDay } from '../../hooks/useIntentions'
import { MAX_INTENTIONS_PER_DAY, MIN_INTENTIONS_PER_DAY } from '../../data/intentions'
import type { Intention, IntentionGroup } from '../../types'

// Which group the add field last filed an intention under. Device-local on
// purpose: it is where THIS hand was typing, not a preference to sync.
const LAST_GROUP_KEY = 'intentions-last-group'

/** The group picker's extra option. Never a real id (those are UUIDs). */
const NEW_GROUP = '@novo'

const INPUT =
  'w-full px-3 py-2.5 text-sm bg-surface-secondary dark:bg-surface-secondary-dark border border-border dark:border-border-dark rounded-lg text-text-primary dark:text-text-primary-dark placeholder:text-text-muted dark:placeholder:text-text-muted-dark focus:outline-none focus:ring-2 focus:ring-primary/50 dark:focus:ring-ring-dark/30'
const BTN_SECONDARY =
  'flex-1 py-3 text-sm font-medium text-text-secondary dark:text-text-secondary-dark bg-surface-secondary dark:bg-surface-secondary-dark rounded-lg'
const BTN_PRIMARY =
  'flex-1 py-3 text-sm font-medium text-btn-text dark:text-btn-dark-text bg-btn dark:bg-btn-dark rounded-lg disabled:opacity-50'
const ICON_BTN =
  'shrink-0 p-2.5 rounded-full transition-colors hover:bg-surface-secondary dark:hover:bg-surface-secondary-dark'
const ROW =
  'flex items-center gap-0.5 pl-2 pr-1.5 bg-surface dark:bg-surface-dark border-b border-border/30 dark:border-border-dark'
const HEADING =
  'font-heading text-xs font-medium text-text-muted dark:text-text-muted-dark uppercase tracking-widest'

/** A bottom sheet holding a short form (same shape as the app's other form sheets). */
function FormSheet({
  title,
  onClose,
  children,
}: {
  title: string
  onClose: () => void
  children: ReactNode
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center">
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
      >
        <div className="p-4 border-b border-border dark:border-border-dark">
          <h2 className="font-heading text-lg font-semibold text-text-primary dark:text-text-primary-dark">
            {title}
          </h2>
        </div>
        <div className="p-4 space-y-4 pb-[calc(1rem+var(--safe-area-bottom))]">{children}</div>
      </motion.div>
    </div>
  )
}

/** Name a new group, or rename (and possibly delete) an existing one. */
function GroupForm({
  group,
  hint,
  onSave,
  onDelete,
  onClose,
}: {
  group?: IntentionGroup
  hint?: string
  onSave: (name: string) => void
  onDelete?: () => void
  onClose: () => void
}) {
  const [name, setName] = useState(group?.name ?? '')
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (name.trim()) onSave(name.trim())
  }
  return (
    <FormSheet title={group ? 'Editar grupo' : 'Novo grupo'} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        {hint && (
          <p className="text-sm text-text-secondary dark:text-text-secondary-dark">{hint}</p>
        )}
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Nome do grupo"
          aria-label="Nome do grupo"
          className={INPUT}
          autoFocus
        />
        <div className="flex items-center gap-3">
          {onDelete && (
            <button
              type="button"
              onClick={onDelete}
              className="p-3 text-text-muted hover:text-[#9B6B6B] transition-colors"
              aria-label="Excluir grupo"
            >
              <Trash2 className="w-5 h-5" />
            </button>
          )}
          <button type="button" onClick={onClose} className={BTN_SECONDARY}>
            Cancelar
          </button>
          <button type="submit" disabled={!name.trim()} className={BTN_PRIMARY}>
            Salvar
          </button>
        </div>
      </form>
    </FormSheet>
  )
}

/** Edit an intention's text, move it to another group, or delete it. */
function IntentionForm({
  intention,
  groups,
  onSave,
  onDelete,
  onClose,
}: {
  intention: Intention
  groups: IntentionGroup[]
  onSave: (text: string, groupId: string) => void
  onDelete: () => void
  onClose: () => void
}) {
  const [text, setText] = useState(intention.text)
  const [groupId, setGroupId] = useState(intention.groupId)
  return (
    <FormSheet title="Editar intenção" onClose={onClose}>
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="Escreva a intenção…"
        aria-label="Intenção"
        className={`${INPUT} h-28 resize-none`}
        autoFocus
      />
      {groups.length > 1 && (
        <label className="flex items-center gap-3 text-sm text-text-secondary dark:text-text-secondary-dark">
          Grupo
          <select
            value={groupId}
            onChange={(e) => setGroupId(e.target.value)}
            aria-label="Grupo da intenção"
            className={`${INPUT} flex-1 min-w-0`}
          >
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={onDelete}
          className="p-3 text-text-muted hover:text-[#9B6B6B] transition-colors"
          aria-label="Excluir intenção"
        >
          <Trash2 className="w-5 h-5" />
        </button>
        <button type="button" onClick={onClose} className={BTN_SECONDARY}>
          Cancelar
        </button>
        <button
          type="button"
          onClick={() => onSave(text.trim(), groupId)}
          disabled={!text.trim()}
          className={BTN_PRIMARY}
        >
          Salvar
        </button>
      </div>
    </FormSheet>
  )
}

// What the group sheet is doing: naming a new group (optionally with an intention
// waiting to be filed under it), or editing an existing one.
type GroupSheet = { kind: 'new'; pendingText?: string } | { kind: 'edit'; group: IntentionGroup }

interface IntencoesScreenProps {
  /** Leave the screen: back to the Devocionário, or to the Missa it was opened over. */
  onBack: () => void
}

/**
 * The prayer-intentions list: groups the user creates, each with its intentions.
 * Adding is one field and Enter; a tap on an intention edits it; the pin makes it
 * come up every day; the rest rotate, N per day (see intentionsForDay). The same
 * screen is a page of the Devocionário and an overlay over the Santa Missa reader,
 * hence the header and all its sheets live in here and only "back" is injected.
 */
export function IntencoesScreen({ onBack }: IntencoesScreenProps) {
  const {
    intentions: allIntentions,
    sections,
    archived,
    isLoading,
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
  } = useIntentions()
  const [perDay, setPerDay] = useIntentionsPerDay()

  const groups = sections.map((s) => s.group)
  const [text, setText] = useState('')
  const [pickedGroupId, setPickedGroupId] = useState(() => localStorage.getItem(LAST_GROUP_KEY))
  // The stored pick may be a group since deleted (here or on the other device).
  const targetGroupId = (groups.find((g) => g.id === pickedGroupId) ?? groups[0])?.id
  const inputRef = useRef<HTMLInputElement>(null)

  const [groupSheet, setGroupSheet] = useState<GroupSheet | null>(null)
  const [editing, setEditing] = useState<Intention | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<Intention | null>(null)
  // The message is fixed when the dialog opens and outlives it, so it doesn't
  // change (or empty) under the dialog while that fades out.
  const [deleteGroupTarget, setDeleteGroupTarget] = useState<{
    group: IntentionGroup
    message: string
  } | null>(null)
  const [deleteGroupOpen, setDeleteGroupOpen] = useState(false)
  const [showArchived, setShowArchived] = useState(false)
  const [reorderRequested, setReorderRequested] = useState(false)
  // Two drag levels on one screen would fight over the same gesture, so the groups
  // are reordered in a mode of their own, collapsed to their headers.
  const reorderingGroups = reorderRequested && groups.length > 1

  useEffect(() => {
    if (!archived.length) setShowArchived(false)
  }, [archived.length])

  const pickGroup = (id: string) => {
    setPickedGroupId(id)
    localStorage.setItem(LAST_GROUP_KEY, id)
  }

  const handleAdd = async (e: FormEvent) => {
    e.preventDefault()
    const value = text.trim()
    if (!value) return
    if (!targetGroupId) {
      // The very first intention: it needs a group to live in.
      setGroupSheet({ kind: 'new', pendingText: value })
      return
    }
    await addIntention(targetGroupId, value)
    setText('')
    inputRef.current?.focus()
  }

  const handleSaveGroup = async (name: string) => {
    if (!groupSheet) return
    if (groupSheet.kind === 'edit') {
      if (name !== groupSheet.group.name) await renameGroup(groupSheet.group.id, name)
    } else {
      const id = await addGroup(name)
      pickGroup(id)
      if (groupSheet.pendingText) {
        await addIntention(id, groupSheet.pendingText)
        setText('')
      }
    }
    setGroupSheet(null)
    if (groupSheet.kind === 'new') inputRef.current?.focus()
  }

  const handleSaveIntention = async (value: string, groupId: string) => {
    if (!editing || !value) return
    if (value !== editing.text || groupId !== editing.groupId) {
      await updateIntention(editing.id, value, groupId)
    }
    setEditing(null)
  }

  const confirmDeleteIntention = async () => {
    if (!deleteTarget) return
    await deleteIntention(deleteTarget.id)
    setDeleteTarget(null)
  }

  const confirmDeleteGroup = async () => {
    if (!deleteGroupTarget) return
    await deleteGroup(deleteGroupTarget.group.id)
    setDeleteGroupOpen(false)
  }

  // Everything that goes with a group when it is deleted: archived ones too.
  const countInGroup = (groupId: string) =>
    allIntentions.filter((i) => i.groupId === groupId && !i.isDeleted).length
  const groupName = (groupId: string) => groups.find((g) => g.id === groupId)?.name ?? ''

  const deleteGroupMessage = (group: IntentionGroup) => {
    const n = countInGroup(group.id)
    if (n === 0) return `O grupo “${group.name}” será excluído.`
    return n === 1
      ? `O grupo “${group.name}” e a intenção que está nele serão excluídos.`
      : `O grupo “${group.name}” e as ${n} intenções que estão nele serão excluídos.`
  }

  return (
    <>
      <header className="sticky top-0 bg-surface-card dark:bg-surface-card-dark border-b border-border dark:border-border-dark z-10">
        <div className="flex items-center px-4 h-16 mx-auto w-full max-w-2xl">
          <button
            onClick={onBack}
            className="p-2 -ml-2 text-text-secondary dark:text-text-secondary-dark hover:bg-surface-secondary dark:hover:bg-surface-secondary-dark rounded-full transition-colors"
            aria-label="Voltar"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          <h1 className="flex-1 text-center font-heading text-lg font-semibold text-text-primary dark:text-text-primary-dark">
            Minhas intenções
          </h1>
          {groups.length > 1 ? (
            <button
              onClick={() => setReorderRequested((r) => !r)}
              className={`p-2 -mr-2 rounded-full transition-colors hover:bg-surface-secondary dark:hover:bg-surface-secondary-dark ${
                reorderingGroups
                  ? 'text-primary dark:text-primary-light'
                  : 'text-text-secondary dark:text-text-secondary-dark'
              }`}
              aria-label={reorderingGroups ? 'Concluir reordenação' : 'Reordenar grupos'}
              aria-pressed={reorderingGroups}
            >
              {reorderingGroups ? <Check className="w-5 h-5" /> : <ListOrdered className="w-5 h-5" />}
            </button>
          ) : (
            <span className="w-9 -mr-2" aria-hidden="true" />
          )}
        </div>
      </header>

      {isLoading ? (
        <Spinner className="h-64" />
      ) : reorderingGroups ? (
        <div className="mx-auto w-full max-w-2xl">
          <p className="px-4 py-2 text-xs text-center text-text-muted dark:text-text-muted-dark">
            Arraste pelo marcador para reordenar os grupos.
          </p>
          <SortableRows
            items={groups}
            onReorder={reorderGroups}
            handleLabel="Reordenar grupo"
            renderRow={(group, handle) => (
              <div className={`${ROW} py-1.5`}>
                {handle}
                <span className="flex-1 min-w-0 truncate text-sm text-text-primary dark:text-text-primary-dark">
                  {group.name}
                </span>
                <span className="pr-2.5 text-xs tabular-nums text-text-muted dark:text-text-muted-dark">
                  {sections.find((s) => s.group.id === group.id)?.intentions.length ?? 0}
                </span>
              </div>
            )}
          />
        </div>
      ) : (
        <div className="mx-auto w-full max-w-2xl">
          <form onSubmit={handleAdd} className="flex items-center gap-2 px-4 pt-3 pb-2">
            <input
              ref={inputRef}
              type="text"
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Nova intenção…"
              aria-label="Nova intenção"
              enterKeyHint="done"
              className={`${INPUT} flex-1 min-w-0`}
            />
            <button
              type="submit"
              disabled={!text.trim()}
              className="shrink-0 w-11 h-11 flex items-center justify-center rounded-lg text-btn-text dark:text-btn-dark-text bg-btn dark:bg-btn-dark disabled:opacity-40"
              aria-label="Adicionar intenção"
            >
              <Plus className="w-5 h-5" />
            </button>
          </form>

          {groups.length > 0 && (
            <div className="flex items-center gap-3 px-4 pb-3">
              <label className="flex-1 min-w-0 flex items-center gap-2 text-xs text-text-muted dark:text-text-muted-dark">
                em
                <select
                  value={targetGroupId}
                  onChange={(e) => {
                    if (e.target.value === NEW_GROUP) setGroupSheet({ kind: 'new' })
                    else pickGroup(e.target.value)
                  }}
                  aria-label="Grupo da nova intenção"
                  className="min-w-0 max-w-full px-2 py-1.5 text-sm bg-surface-secondary dark:bg-surface-secondary-dark border border-border dark:border-border-dark rounded-lg text-text-primary dark:text-text-primary-dark focus:outline-none focus:ring-2 focus:ring-primary/50 dark:focus:ring-ring-dark/30"
                >
                  {groups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                  <option value={NEW_GROUP}>+ Novo grupo…</option>
                </select>
              </label>
              <div
                className="shrink-0 flex items-center text-text-secondary dark:text-text-secondary-dark"
                role="group"
                aria-label="Intenções por dia, além das fixadas"
              >
                <button
                  onClick={() => setPerDay(perDay - 1)}
                  disabled={perDay <= MIN_INTENTIONS_PER_DAY}
                  className={`${ICON_BTN} disabled:opacity-30`}
                  aria-label="Menos por dia"
                >
                  <Minus className="w-4 h-4" />
                </button>
                <span className="text-sm tabular-nums whitespace-nowrap">{perDay} por dia</span>
                <button
                  onClick={() => setPerDay(perDay + 1)}
                  disabled={perDay >= MAX_INTENTIONS_PER_DAY}
                  className={`${ICON_BTN} disabled:opacity-30`}
                  aria-label="Mais por dia"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          {groups.length === 0 ? (
            <div className="flex flex-col items-center py-14 px-8 text-center">
              <HeartHandshake className="w-10 h-10 text-text-muted/50 dark:text-text-muted-dark/50 mb-4" />
              <p className="text-text-secondary dark:text-text-secondary-dark">
                Nenhuma intenção ainda
              </p>
              <p className="mt-2 text-sm text-text-muted dark:text-text-muted-dark">
                Escreva a primeira acima. As fixadas aparecem todos os dias na Santa Missa; as
                demais se revezam.
              </p>
            </div>
          ) : (
            sections.map(({ group, intentions }) => (
              <section key={group.id} aria-label={group.name}>
                <div className="flex items-center gap-2 pl-4 pr-1.5 bg-surface-secondary dark:bg-surface-secondary-dark">
                  <h2 className={`flex-1 min-w-0 truncate py-2 ${HEADING}`}>{group.name}</h2>
                  <span className="text-xs tabular-nums text-text-muted dark:text-text-muted-dark">
                    {intentions.length}
                  </span>
                  <button
                    onClick={() => setGroupSheet({ kind: 'edit', group })}
                    className="p-2 text-text-muted dark:text-text-muted-dark hover:text-text-secondary dark:hover:text-text-secondary-dark transition-colors"
                    aria-label={`Editar grupo ${group.name}`}
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                </div>
                {intentions.length === 0 ? (
                  <p className="px-4 py-3 text-sm text-text-muted dark:text-text-muted-dark border-b border-border/30 dark:border-border-dark">
                    Nenhuma intenção neste grupo.
                  </p>
                ) : (
                  <SortableRows
                    items={intentions}
                    onReorder={reorderIntentions}
                    handleLabel="Reordenar intenção"
                    renderRow={(intention, handle) => (
                      <div className={ROW}>
                        {handle}
                        <button
                          onClick={() => setEditing(intention)}
                          className="flex-1 min-w-0 py-3 text-left text-sm text-text-primary dark:text-text-primary-dark whitespace-pre-line break-words"
                        >
                          {intention.text}
                        </button>
                        <button
                          onClick={() => setPinned(intention.id, !intention.isPinned)}
                          className={`${ICON_BTN} ${
                            intention.isPinned
                              ? 'text-primary dark:text-primary-light'
                              : 'text-text-muted dark:text-text-muted-dark'
                          }`}
                          aria-label={intention.isPinned ? 'Desafixar' : 'Fixar (todos os dias)'}
                          aria-pressed={intention.isPinned}
                        >
                          <Pin className="w-4 h-4" fill={intention.isPinned ? 'currentColor' : 'none'} />
                        </button>
                        <button
                          onClick={() => archiveIntention(intention.id)}
                          className={`${ICON_BTN} text-text-muted dark:text-text-muted-dark hover:text-[#A89548]`}
                          aria-label="Arquivar"
                        >
                          <Archive className="w-4 h-4" />
                        </button>
                      </div>
                    )}
                  />
                )}
              </section>
            ))
          )}

          {archived.length > 0 && (
            <section aria-label="Arquivadas" className="mt-6">
              <button
                onClick={() => setShowArchived((v) => !v)}
                className="w-full flex items-center gap-2 px-4 py-2 bg-surface-secondary dark:bg-surface-secondary-dark"
                aria-expanded={showArchived}
              >
                <span className={`flex-1 text-left ${HEADING}`}>Arquivadas ({archived.length})</span>
                <ChevronDown
                  className={`w-4 h-4 text-text-muted dark:text-text-muted-dark transition-transform ${
                    showArchived ? 'rotate-180' : ''
                  }`}
                />
              </button>
              {showArchived &&
                archived.map((intention) => (
                  <div key={intention.id} className={`${ROW} pl-4`}>
                    <div className="flex-1 min-w-0 py-2.5">
                      <p className="text-sm text-text-secondary dark:text-text-secondary-dark whitespace-pre-line break-words">
                        {intention.text}
                      </p>
                      <p className="mt-0.5 text-xs text-text-muted dark:text-text-muted-dark truncate">
                        {groupName(intention.groupId)}
                      </p>
                    </div>
                    <button
                      onClick={() => restoreIntention(intention.id)}
                      className={`${ICON_BTN} text-text-muted dark:text-text-muted-dark hover:text-text-secondary dark:hover:text-text-secondary-dark`}
                      aria-label="Restaurar"
                    >
                      <ArchiveRestore className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => setDeleteTarget(intention)}
                      className={`${ICON_BTN} text-text-muted dark:text-text-muted-dark hover:text-[#9B6B6B]`}
                      aria-label="Excluir"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
            </section>
          )}
          <div className="h-10" />
        </div>
      )}

      <AnimatePresence>
        {groupSheet && (
          <GroupForm
            key={groupSheet.kind === 'edit' ? groupSheet.group.id : 'new'}
            group={groupSheet.kind === 'edit' ? groupSheet.group : undefined}
            hint={
              groupSheet.kind === 'new' && groups.length === 0
                ? 'Toda intenção fica em um grupo. Dê um nome ao primeiro: por exemplo Família, Vocações, Pedidos.'
                : undefined
            }
            onSave={handleSaveGroup}
            onDelete={
              groupSheet.kind === 'edit'
                ? () => {
                    setDeleteGroupTarget({
                      group: groupSheet.group,
                      message: deleteGroupMessage(groupSheet.group),
                    })
                    setDeleteGroupOpen(true)
                    setGroupSheet(null)
                  }
                : undefined
            }
            onClose={() => setGroupSheet(null)}
          />
        )}
        {editing && (
          <IntentionForm
            key={editing.id}
            intention={editing}
            groups={groups}
            onSave={handleSaveIntention}
            onDelete={() => {
              setDeleteTarget(editing)
              setEditing(null)
            }}
            onClose={() => setEditing(null)}
          />
        )}
      </AnimatePresence>

      <ConfirmDialog
        isOpen={deleteTarget !== null}
        title="Excluir intenção"
        message="Tem certeza que deseja excluir esta intenção?"
        confirmLabel="Excluir"
        variant="danger"
        onConfirm={confirmDeleteIntention}
        onCancel={() => setDeleteTarget(null)}
      />
      <ConfirmDialog
        isOpen={deleteGroupOpen}
        title="Excluir grupo"
        message={deleteGroupTarget?.message ?? ''}
        confirmLabel="Excluir"
        variant="danger"
        onConfirm={confirmDeleteGroup}
        onCancel={() => setDeleteGroupOpen(false)}
      />
    </>
  )
}
