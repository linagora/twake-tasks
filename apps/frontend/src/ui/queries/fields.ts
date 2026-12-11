import { useEffect, useState } from 'react'
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
  type UseMutationResult,
  type UseQueryResult
} from '@tanstack/react-query'

import type { FieldSettings, TaskReferences } from '@/application/boards'
import type { Board } from '@/domain/board'
import type { FieldPerson, FieldValue } from '@/domain/fields'
import { useBoardsApi } from '@/ui/boards/BoardsApiProvider'
import { keys } from '@/ui/queries/keys'
import { useTaskPart } from '@/ui/queries/taskDetails'

/**
 * Shows the change at once, as the other settings of the app do, and puts
 * the board back as it was when it is refused.
 */
function useOptimisticBoardChange<T>(
  boardId: string,
  change: (input: T) => Promise<void>,
  applied: (board: Board, input: T) => Board
): UseMutationResult<void, Error, T, { shown: Board | undefined }> {
  const queryClient = useQueryClient()
  const queryKey = keys.board(boardId)
  return useMutation({
    mutationFn: change,
    onMutate: async input => {
      await queryClient.cancelQueries({ queryKey, exact: true })
      const shown = queryClient.getQueryData<Board>(queryKey)
      if (shown) queryClient.setQueryData(queryKey, applied(shown, input))
      return { shown }
    },
    onError: (_error, _input, context) => {
      if (context?.shown) queryClient.setQueryData(queryKey, context.shown)
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey })
  })
}

/** Where the board shows each field, and what its column headers count. */
export function useFieldSettings(
  boardId: string
): UseMutationResult<void, Error, FieldSettings, { shown: Board | undefined }> {
  const api = useBoardsApi()
  return useOptimisticBoardChange(
    boardId,
    (settings: FieldSettings) => api.setFieldSettings(boardId, settings),
    (board, settings) => ({
      ...board,
      fields: { ...board.fields, ...settings.fields },
      columnAggregate: settings.columnAggregate ?? board.columnAggregate,
      columnAggregateField:
        settings.columnAggregateField === undefined
          ? board.columnAggregateField
          : settings.columnAggregateField
    })
  )
}

/** The value of a custom field on a task, null to clear it. */
export function useSetFieldValue(
  boardId: string,
  taskId: string
): UseMutationResult<
  void,
  Error,
  { fieldId: string; value: FieldValue | null },
  { shown: Board | undefined }
> {
  const api = useBoardsApi()
  return useOptimisticBoardChange(
    boardId,
    ({ fieldId, value }: { fieldId: string; value: FieldValue | null }) =>
      api.setFieldValue(boardId, taskId, fieldId, value),
    (board, { fieldId, value }) => ({
      ...board,
      tasks: board.tasks.map(task => {
        if (task.id !== taskId) return task
        const fieldValues = Object.fromEntries(
          Object.entries(task.fieldValues).filter(([id]) => id !== fieldId)
        )
        if (value !== null) fieldValues[fieldId] = value
        return { ...task, fieldValues }
      })
    })
  )
}

/** How many tasks hold a value of the field, told before deleting it. */
export function useFieldUsage(
  boardId: string,
  fieldId: string
): UseQueryResult<number> {
  const api = useBoardsApi()
  return useQuery({
    queryKey: keys.fieldUsage(boardId, fieldId),
    queryFn: () => api.customFieldUsage(boardId, fieldId),
    // Counted when asked, not from a count the board kept.
    staleTime: 0
  })
}

const TYPING_PAUSE_MS = 250

/**
 * The people a people field can hold whose name or email holds `text`,
 * searched once the typing pauses; the previous people stay meanwhile.
 */
export function useFieldPeople(
  boardId: string,
  fieldId: string,
  text: string
): UseQueryResult<FieldPerson[]> {
  const api = useBoardsApi()
  const [typed, setTyped] = useState(text.trim())
  useEffect(() => {
    const pause = setTimeout(() => {
      setTyped(text.trim())
    }, TYPING_PAUSE_MS)
    return () => {
      clearTimeout(pause)
    }
  }, [text])
  return useQuery({
    queryKey: keys.fieldPeople(boardId, fieldId, typed),
    queryFn: () => api.searchFieldPeople(boardId, fieldId, typed),
    placeholderData: keepPreviousData
  })
}

/**
 * The task each task field of the task names, as the reader may see it: read
 * with the panel, never with the board.
 */
export function useTaskReferences(
  boardId: string,
  taskId: string
): UseQueryResult<TaskReferences> {
  return useTaskPart(boardId, taskId, 'references', api =>
    api.listReferences(boardId, taskId)
  )
}
