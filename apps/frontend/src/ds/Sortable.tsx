import { useDroppable } from '@dnd-kit/core'
import {
  horizontalListSortingStrategy,
  SortableContext,
  useSortable,
  verticalListSortingStrategy
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import {
  useId,
  type ComponentProps,
  type KeyboardEventHandler,
  type ReactElement,
  type ReactNode
} from 'react'

import { Card, Column, type CardProps, type ColumnProps } from '@/ds/Columns'
import { GanttSection } from '@/ds/Gantt'
import { GanttGrip, GanttRow } from '@/ds/GanttRow'
import { ListRow, ListSection } from '@/ds/ListView'

export function SortableCard({
  id,
  description,
  ...props
}: CardProps & { id: string; description: string }): ReactElement {
  const {
    setNodeRef,
    setActivatorNodeRef,
    attributes,
    listeners,
    transform,
    transition,
    isDragging
  } = useSortable({
    id,
    attributes: { role: 'article', roleDescription: description }
  })
  return (
    <Card
      {...props}
      {...attributes}
      {...listeners}
      // With the card as its own activator, Space and Enter pick it up only when
      // the card itself has focus, so they still reach its title and menu.
      ref={node => {
        setNodeRef(node)
        setActivatorNodeRef(node)
      }}
      drag={isDragging ? 'placeholder' : 'none'}
      // eslint-disable-next-line no-restricted-syntax -- changes every frame of a drag; sx would mint a class per frame
      style={{ transform: CSS.Translate.toString(transform), transition }}
    />
  )
}

export function SortableList({
  ids,
  children
}: {
  ids: string[]
  children: ReactNode
}): ReactElement {
  return (
    <SortableContext items={ids} strategy={verticalListSortingStrategy}>
      {children}
    </SortableContext>
  )
}

export function DropColumn({
  id,
  ...props
}: ColumnProps & { id: string }): ReactElement {
  const { setNodeRef, isOver } = useDroppable({ id })
  return <Column {...props} ref={setNodeRef} highlighted={isOver} />
}

export function SortableListRow({
  id,
  description,
  ...props
}: ComponentProps<typeof ListRow> & {
  id: string
  description: string
}): ReactElement {
  const {
    setNodeRef,
    setActivatorNodeRef,
    attributes,
    listeners,
    transform,
    transition,
    isDragging,
    isSorting
  } = useSortable({
    id,
    attributes: { role: 'listitem', roleDescription: description },
    // The rows stand where they were dropped, as in Twake Drive; sliding
    // them back would start from a place they have already left.
    animateLayoutChanges: () => false
  })
  return (
    <ListRow
      {...props}
      {...attributes}
      {...listeners}
      // As the activator, Space and Enter pick the row up only from the row
      // itself, and still tick its checkbox or open its title.
      ref={node => {
        setNodeRef(node)
        setActivatorNodeRef(node)
      }}
      drag={isDragging ? 'placeholder' : 'none'}
      // eslint-disable-next-line no-restricted-syntax -- changes every frame of a drag; sx would mint a class per frame
      style={{
        transform: CSS.Translate.toString(transform),
        transition: isSorting ? transition : undefined
      }}
    />
  )
}

export function DropListSection({
  id,
  ...props
}: ComponentProps<typeof ListSection> & { id: string }): ReactElement {
  const { setNodeRef, isOver } = useDroppable({ id })
  return <ListSection {...props} ref={setNodeRef} highlighted={isOver} />
}

/** Marks a column's sortable, so that a drag tells columns from cards. */
export const COLUMN = 'column'

export function SortableColumns({
  ids,
  children
}: {
  ids: string[]
  children: ReactNode
}): ReactElement {
  return (
    <SortableContext items={ids} strategy={horizontalListSortingStrategy}>
      {children}
    </SortableContext>
  )
}

// A column cards drop in, which its header also picks up to reorder it.
export function SortableColumn({
  id,
  sortId,
  description,
  label,
  instructions,
  ...props
}: ColumnProps & {
  /** Where cards drop. */
  id: string
  /** Where the column sits among the others. */
  sortId: string
  description: string
  /** The handle's name, the title with the count. */
  label: string
  /** How to move the column from the keyboard, unlike dnd-kit's for cards. */
  instructions: string
}): ReactElement {
  const instructionsId = useId()
  const { setNodeRef: setDropRef, isOver } = useDroppable({ id })
  const {
    setNodeRef,
    setActivatorNodeRef,
    attributes,
    listeners,
    transform,
    transition,
    isDragging
  } = useSortable({
    id: sortId,
    data: { type: COLUMN },
    attributes: { roleDescription: description }
  })
  const { onKeyDown, ...pointer } = listeners ?? {}
  return (
    <>
      <Column
        {...props}
        ref={node => {
          setNodeRef(node)
          setDropRef(node)
        }}
        highlighted={isOver}
        // Space and Enter pick the column up from its title only, so they
        // still open the section menu beside it.
        handle={{
          ...attributes,
          onKeyDown: onKeyDown as KeyboardEventHandler | undefined,
          ref: setActivatorNodeRef,
          'aria-label': label,
          'aria-describedby': instructionsId
        }}
        grab={pointer}
        drag={isDragging ? 'placeholder' : 'none'}
        // eslint-disable-next-line no-restricted-syntax -- changes every frame of a drag; sx would mint a class per frame
        style={{ transform: CSS.Translate.toString(transform), transition }}
      />
      <div hidden id={instructionsId}>
        {instructions}
      </div>
    </>
  )
}

/** A Gantt row moved among the others by its grip, its bar left to its own drags. */
export function SortableGanttRow({
  id,
  description,
  gripLabel,
  ...props
}: ComponentProps<typeof GanttRow> & {
  id: string
  description: string
  gripLabel: string
}): ReactElement {
  const {
    setNodeRef,
    setActivatorNodeRef,
    attributes,
    listeners,
    transform,
    transition,
    isDragging,
    isSorting
  } = useSortable({
    id,
    attributes: { roleDescription: description },
    animateLayoutChanges: () => false
  })
  return (
    <GanttRow
      {...props}
      ref={setNodeRef}
      grip={
        <GanttGrip
          {...attributes}
          {...listeners}
          ref={setActivatorNodeRef}
          label={gripLabel}
        />
      }
      placeholder={isDragging}
      // eslint-disable-next-line no-restricted-syntax -- changes every frame of a drag; sx would mint a class per frame
      style={{
        transform: CSS.Translate.toString(transform),
        transition: isSorting ? transition : undefined
      }}
    />
  )
}

/** A Gantt column tasks are dropped in, its title too while it is folded. */
export function DropGanttSection({
  id,
  ...props
}: ComponentProps<typeof GanttSection> & { id: string }): ReactElement {
  const { setNodeRef, isOver } = useDroppable({ id })
  return <GanttSection {...props} ref={setNodeRef} highlighted={isOver} />
}
