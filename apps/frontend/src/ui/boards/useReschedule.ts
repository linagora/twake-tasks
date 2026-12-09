import { useAlert } from '@linagora/twake-mui'
import {
  useMutation,
  useQueryClient,
  type UseMutationResult
} from '@tanstack/react-query'

import type { TaskChanges } from '@/application/boards'
import { reschedule } from '@/application/reschedule'
import type { Board, Task } from '@/domain/board'
import { useBoardsApi } from '@/ui/boards/BoardsApiProvider'
import { useI18n } from '@/ui/i18n/useI18n'
import { keys } from '@/ui/queries/keys'

/**
 * The dates of a task change on screen at once, and go back if the save
 * fails. `changesOf` tells what an input changes.
 */
export function useDatesChange<I extends { task: Task }>(
  boardId: string,
  changesOf: (input: I) => TaskChanges
): UseMutationResult<unknown, Error, I> {
  const api = useBoardsApi()
  const queryClient = useQueryClient()
  const { showAlert } = useAlert()
  const { t } = useI18n()
  return useMutation({
    mutationFn: input => api.editTask(boardId, input.task.id, changesOf(input)),
    onMutate: async input => {
      await queryClient.cancelQueries({ queryKey: keys.board(boardId) })
      const shown = queryClient.getQueryData<Board>(keys.board(boardId))
      if (shown) {
        const changes = changesOf(input)
        queryClient.setQueryData<Board>(keys.board(boardId), {
          ...shown,
          tasks: shown.tasks.map(each =>
            each.id === input.task.id ? { ...each, ...changes } : each
          )
        })
      }
      return { shown }
    },
    onError: (_error, _input, context) => {
      if (context?.shown) {
        queryClient.setQueryData(keys.board(boardId), context.shown)
      }
      showAlert({ message: t('archive.failed'), severity: 'error' })
    },
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: keys.board(boardId) })
  })
}

/** The task shows on its new day at once, and goes back if the save fails. */
export function useReschedule(
  boardId: string
): UseMutationResult<unknown, Error, { task: Task; day: string | null }> {
  return useDatesChange(boardId, ({ task, day }) => reschedule(task, day))
}
