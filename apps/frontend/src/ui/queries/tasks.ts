import { useAlert } from '@linagora/twake-mui'
import {
  skipToken,
  useMutation,
  useQuery,
  useQueryClient,
  type UseMutationResult,
  type UseQueryResult
} from '@tanstack/react-query'
import { useEffect, useRef } from 'react'

import {
  ApiError,
  type Description,
  type HistoryEntry,
  type NewTask,
  type TaskMove,
  type TransferPreview
} from '@/application/boards'
import { isEditable, type Board, type BoardSummary } from '@/domain/board'
import type { BulkChange } from '@/application/bulkChange'
import { applyMove } from '@/application/moveTask'
import {
  createTask,
  defaultBoard,
  type NewTaskDraft,
  type StartedTask
} from '@/application/newTask'
import { useBoardsApi } from '@/ui/boards/BoardsApiProvider'
import {
  addFilterDetails,
  hasDetails,
  type FilterDetails
} from '@/ui/boards/filterDetails'
import { useI18n } from '@/ui/i18n/useI18n'
import { readBoard, useBoards } from '@/ui/queries/boards'
import { useTaskPart } from '@/ui/queries/taskDetails'
import { keys } from '@/ui/queries/keys'

/**
 * With `details`, the task gets them once it exists; when they fail, it is
 * still created, and an alert says so.
 */
export function useCreateTask(
  boardId: string,
  details?: FilterDetails
): UseMutationResult<{ id: string }, Error, NewTask> {
  const api = useBoardsApi()
  const queryClient = useQueryClient()
  const { t } = useI18n()
  const { showAlert } = useAlert()
  return useMutation({
    mutationFn: async (task: NewTask) => {
      const created = await api.createTask(boardId, task)
      if (details && hasDetails(details)) {
        await addFilterDetails(api, boardId, created.id, details).catch(() => {
          showAlert({
            message: t('boardFilter.detailsFailed'),
            severity: 'error'
          })
        })
      }
      return created
    },
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: keys.board(boardId) })
  })
}

/** Resolves once the board shows the copy. */
export function useDuplicateTask(
  boardId: string
): UseMutationResult<
  { key: string },
  Error,
  { taskId: string; title: string }
> {
  const api = useBoardsApi()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ taskId, title }) =>
      api.duplicateTask(boardId, taskId, title),
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: keys.board(boardId) })
  })
}

/**
 * Runs the changes in turn, and resolves with the tasks left unchanged.
 * Rejects only when none could be changed.
 */
export function useChangeTasks(
  boardId: string
): UseMutationResult<string[], Error, BulkChange[]> {
  const api = useBoardsApi()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async changes => {
      const failed: string[] = []
      let refusal: Error | null = null
      for (const { taskIds, action } of changes) {
        try {
          failed.push(
            ...(await api.changeTasks(boardId, taskIds, action)).failed
          )
        } catch (error) {
          failed.push(...taskIds)
          refusal ??= error instanceof Error ? error : new Error(String(error))
        }
      }
      const total = changes.reduce((sum, each) => sum + each.taskIds.length, 0)
      if (refusal !== null && failed.length === total) throw refusal
      return failed
    },
    // Every board: a move to another one changes it too.
    onSettled: () => queryClient.invalidateQueries({ queryKey: keys.boards() })
  })
}

export function usePreviewTasksTransfer(
  boardId: string,
  taskIds: string[]
): UseMutationResult<
  TransferPreview,
  Error,
  { boardId: string; sectionId: string | null }
> {
  const api = useBoardsApi()
  return useMutation({
    mutationFn: to => api.previewTasksTransfer(boardId, taskIds, to)
  })
}

export function usePreviewTransfer(
  boardId: string,
  taskId: string
): UseMutationResult<
  TransferPreview,
  Error,
  { boardId: string; sectionId: string | null }
> {
  const api = useBoardsApi()
  return useMutation({
    mutationFn: to => api.previewTransfer(boardId, taskId, to)
  })
}

/**
 * Unlike the other board changes, a transfer does not refresh the board by
 * itself: the task leaves it, which closes the panel that tells the person what
 * the move dropped. Call `refresh` once they have read it.
 */
export function useTransferTask(
  boardId: string,
  taskId: string
): {
  transfer: UseMutationResult<
    { key: string } & TransferPreview,
    Error,
    { boardId: string; sectionId: string | null }
  >
  refresh: () => Promise<void>
} {
  const api = useBoardsApi()
  const queryClient = useQueryClient()
  // Exact: the moved task's comments, reminders and the rest now 404 under the
  // old board, and its panel is still open while it closes.
  const refresh = () =>
    queryClient.invalidateQueries({
      queryKey: keys.board(boardId),
      exact: true
    })
  // A move that ends after the form is gone has nobody left to refresh.
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  const transfer = useMutation({
    mutationFn: async (to: { boardId: string; sectionId: string | null }) => {
      const result = await api.transferTask(boardId, taskId, to)
      if (!mounted.current) void refresh()
      return result
    },
    onError: refresh
  })
  return { transfer, refresh }
}

export function useMoveTask(
  boardId: string
): UseMutationResult<void, Error, { taskId: string; move: TaskMove }> {
  const api = useBoardsApi()
  const queryClient = useQueryClient()
  const { showAlert } = useAlert()
  const { t } = useI18n()
  return useMutation({
    mutationFn: ({ taskId, move }) => api.moveTask(boardId, taskId, move),
    onMutate: async ({ taskId, move }) => {
      await queryClient.cancelQueries({ queryKey: keys.board(boardId) })
      const shown = queryClient.getQueryData<Board>(keys.board(boardId))
      if (shown) {
        queryClient.setQueryData<Board>(keys.board(boardId), {
          ...shown,
          tasks: applyMove(shown.tasks, taskId, move)
        })
      }
      return { shown }
    },
    // Done while blocked is allowed, and said.
    onSuccess: (_result, { taskId, move }, context) => {
      const task = context.shown?.tasks.find(each => each.id === taskId)
      const into = context.shown?.sections.find(
        section => section.id === move.sectionId
      )
      if (
        !task ||
        task.blockers.length === 0 ||
        into?.category !== 'completed' ||
        task.sectionId === move.sectionId
      ) {
        return
      }
      showAlert({
        message: t('dependencies.stillBlocked', {
          key: task.key,
          blockers: task.blockers
            .map(blocker => blocker?.key ?? t('dependencies.hidden'))
            .join(', ')
        }),
        severity: 'warning',
        duration: 8000
      })
    },
    onError: (_error, _input, context) => {
      if (context?.shown) {
        queryClient.setQueryData(keys.board(boardId), context.shown)
      }
    },
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: keys.board(boardId) })
  })
}

export function useDescription(
  boardId: string,
  taskId: string
): UseQueryResult<Description> {
  return useTaskPart(boardId, taskId, 'description', api =>
    api.getDescription(boardId, taskId)
  )
}

export function useSetDescription(
  boardId: string,
  taskId: string
): UseMutationResult<{ version: number }, Error, Description> {
  const api = useBoardsApi()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (edit: Description) =>
      api.setDescription(boardId, taskId, edit),
    onSettled: () =>
      queryClient.invalidateQueries({
        queryKey: keys.description(boardId, taskId)
      })
  })
}

export function useHistory(
  boardId: string,
  taskId: string
): UseQueryResult<HistoryEntry[]> {
  return useTaskPart(boardId, taskId, 'history', api =>
    api.listHistory(boardId, taskId)
  )
}

export function useFollowing(
  boardId: string,
  taskId: string
): UseQueryResult<boolean> {
  return useTaskPart(boardId, taskId, 'following', api =>
    api.following(boardId, taskId)
  )
}

export function useSetFollowing(
  boardId: string,
  taskId: string
): UseMutationResult<void, Error, boolean> {
  const api = useBoardsApi()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (following: boolean) =>
      api.setFollowing(boardId, taskId, following),
    onSettled: () =>
      queryClient.invalidateQueries({
        queryKey: keys.following(boardId, taskId)
      })
  })
}

export function useNewTask(): UseMutationResult<
  { boardId: string; key: string },
  Error,
  {
    boardId: string
    draft: NewTaskDraft
    started?: StartedTask | undefined
    onStarted?: (task: StartedTask) => void
  }
> {
  const api = useBoardsApi()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ boardId, draft, started, onStarted }) =>
      createTask(api, boardId, draft, started, onStarted),
    // The template is gone, or out of reach: the picker drops it once reloaded.
    onError: error =>
      error instanceof ApiError && error.code === 'invalid_template'
        ? queryClient.invalidateQueries({ queryKey: keys.templates() })
        : undefined,
    // Settled, not succeeded: the task exists once its first request is done,
    // even if adding its details fails. The boards list holds the counts.
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: keys.agendas() }),
        queryClient.invalidateQueries({ queryKey: keys.searches() }),
        queryClient.invalidateQueries({ queryKey: keys.boards() })
      ])
  })
}

/**
 * The boards a new task can go in, the one it goes in (`picked`, else the
 * default one), and that board's members and labels.
 */
export function useNewTaskBoard(
  picked: string | undefined,
  inBoardId?: string,
  inProjectId?: string
): {
  targets: BoardSummary[] | undefined
  chosen: BoardSummary | undefined
  board: Board | undefined
  boardFailed: boolean
} {
  const api = useBoardsApi()
  const queryClient = useQueryClient()
  const targets = useBoards().data?.filter(
    each =>
      isEditable(each) &&
      (inProjectId === undefined || each.project.id === inProjectId)
  )
  const chosen =
    targets &&
    (targets.find(each => each.id === picked) ??
      defaultBoard(targets, inBoardId))
  // As `useBoard`, whose live version keeps a board on screen fresh: the
  // dialog reads the cached board instead of all its tasks again.
  const named = useQuery({
    queryKey: keys.board(chosen?.id ?? ''),
    queryFn: chosen ? readBoard(api, queryClient, chosen.id) : skipToken,
    staleTime: Infinity
  })
  return { targets, chosen, board: named.data, boardFailed: named.isError }
}
