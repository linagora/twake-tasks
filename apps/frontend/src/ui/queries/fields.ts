import {
  useMutation,
  useQuery,
  useQueryClient,
  type UseMutationResult,
  type UseQueryResult
} from '@tanstack/react-query'

import type { FieldSettings } from '@/application/boards'
import type { Board } from '@/domain/board'
import type { FieldValue } from '@/domain/fields'
import { useBoardsApi } from '@/ui/boards/BoardsApiProvider'
import { keys } from '@/ui/queries/keys'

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
