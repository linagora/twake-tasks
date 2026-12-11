import {
  matchQuery,
  useQuery,
  type QueryClient,
  type UseQueryResult
} from '@tanstack/react-query'

import { type BoardsApi, type TaskDetails } from '@/application/boards'
import { useBoardsApi } from '@/ui/boards/BoardsApiProvider'
import { keys } from '@/ui/queries/keys'

type Part = keyof TaskDetails

const parts: Part[] = [
  'description',
  'comments',
  'history',
  'links',
  'references',
  'reminders',
  'following'
]

interface DetailsRead {
  details: TaskDetails
  // A write may have landed after the read, whose parts are then too old.
  wrote: boolean
}

async function readDetails(
  client: QueryClient,
  boardId: string,
  taskId: string,
  read: () => Promise<TaskDetails>
): Promise<DetailsRead> {
  let wrote = client.isMutating() > 0
  const unwatchMutations = client.getMutationCache().subscribe(event => {
    if (event.type === 'added' || event.type === 'updated') wrote = true
  })
  const unwatchQueries = client.getQueryCache().subscribe(event => {
    if (event.type !== 'updated' || event.action.type !== 'invalidate') return
    if (matchQuery({ queryKey: keys.board(boardId) }, event.query)) wrote = true
  })
  try {
    const details = await read()
    if (!wrote) {
      for (const part of parts) {
        client.setQueryData(keys[part](boardId, taskId), details[part])
      }
    }
    return { details, wrote }
  } finally {
    unwatchMutations()
    unwatchQueries()
  }
}

function detailsQuery(api: BoardsApi, boardId: string, taskId: string) {
  return {
    queryKey: keys.taskDetails(boardId, taskId),
    queryFn: ({ client }: { client: QueryClient }) =>
      readDetails(client, boardId, taskId, () =>
        api.getTaskDetails(boardId, taskId)
      ),
    // Gone once the panel closes, so that opening it again reads it again.
    gcTime: 0
  }
}

export function useTaskDetails(boardId: string, taskId: string): void {
  const api = useBoardsApi()
  useQuery({ ...detailsQuery(api, boardId, taskId), notifyOnChangeProps: [] })
}

/**
 * A part of the task's panel comes with its details while the panel opens,
 * and reads again on its own route once they are read.
 */
export function useTaskPart<P extends Part>(
  boardId: string,
  taskId: string,
  part: P,
  read: (api: BoardsApi) => Promise<TaskDetails[P]>
): UseQueryResult<TaskDetails[P]> {
  const api = useBoardsApi()
  // eslint-disable-next-line @tanstack/query/exhaustive-deps -- the key holds `part` through `keys[part]`, and `api` never changes
  return useQuery({
    queryKey: keys[part](boardId, taskId),
    queryFn: async ({ client }): Promise<TaskDetails[P]> => {
      const details = client.getQueryState(keys.taskDetails(boardId, taskId))
      if (details?.data !== undefined && details.fetchStatus === 'idle') {
        return read(api)
      }
      const { details: all, wrote } = await client.query(
        detailsQuery(api, boardId, taskId)
      )
      return wrote ? read(api) : all[part]
    },
    // The details read when the panel opens keeps it fresh.
    staleTime: Infinity
  })
}
