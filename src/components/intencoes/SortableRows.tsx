import { useEffect, useState, type ReactNode } from 'react'
import { GripVertical } from 'lucide-react'
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core'
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'

function SortableRow({
  id,
  handleLabel,
  children,
}: {
  id: string
  handleLabel: string
  children: (handle: ReactNode) => ReactNode
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } =
    useSortable({ id })
  const handle = (
    <button
      type="button"
      ref={setActivatorNodeRef}
      {...attributes}
      {...listeners}
      aria-label={handleLabel}
      className="shrink-0 p-2 touch-none cursor-grab active:cursor-grabbing text-text-muted dark:text-text-muted-dark rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 dark:focus-visible:ring-ring-dark/50"
    >
      <GripVertical className="w-5 h-5" />
    </button>
  )
  return (
    <div
      ref={setNodeRef}
      style={{
        transform: CSS.Translate.toString(transform),
        transition,
        position: 'relative',
        zIndex: isDragging ? 1 : 0,
      }}
      className={isDragging ? 'shadow-lg' : undefined}
    >
      {children(handle)}
    </div>
  )
}

interface SortableRowsProps<T extends { id: string }> {
  items: T[]
  /** The ids in their new order, after a drag that changed it. */
  onReorder: (orderedIds: string[]) => void | Promise<void>
  /** Accessible name of each row's drag handle. */
  handleLabel: string
  renderRow: (item: T, handle: ReactNode) => ReactNode
}

/**
 * A vertical list reordered by dragging each row's HANDLE (the grip), not the row.
 * The handle is the only part with `touch-action: none`: pointer events cannot
 * stop a touch from scrolling the page any other way, and a list that fills the
 * screen must still scroll when a finger lands on a row. The same list can also be
 * reordered from the keyboard (focus the grip, Space, arrows, Space).
 */
export function SortableRows<T extends { id: string }>({
  items,
  onReorder,
  handleLabel,
  renderRow,
}: SortableRowsProps<T>) {
  const sensors = useSensors(
    // A few pixels of movement before a drag starts, so a tap on the grip is a tap.
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  )

  // The order a drop asked for, shown until the write comes back through the live
  // query — otherwise the row snaps to its old place for a frame and then jumps.
  const [pending, setPending] = useState<string[] | null>(null)
  const orderKey = items.map((i) => i.id).join('|')
  useEffect(() => setPending(null), [orderKey])

  const byId = new Map(items.map((i) => [i.id, i]))
  const shown = pending
    ? pending.flatMap((id) => {
        const item = byId.get(id)
        return item ? [item] : []
      })
    : items

  const handleDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return
    const ids = shown.map((i) => i.id)
    const from = ids.indexOf(String(active.id))
    const to = ids.indexOf(String(over.id))
    if (from === -1 || to === -1) return
    const next = arrayMove(ids, from, to)
    setPending(next)
    // A write that failed leaves the stored order as it was: show that again.
    Promise.resolve(onReorder(next)).catch(() => setPending(null))
  }

  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
      <SortableContext items={shown.map((i) => i.id)} strategy={verticalListSortingStrategy}>
        {shown.map((item) => (
          <SortableRow key={item.id} id={item.id} handleLabel={handleLabel}>
            {(handle) => renderRow(item, handle)}
          </SortableRow>
        ))}
      </SortableContext>
    </DndContext>
  )
}
