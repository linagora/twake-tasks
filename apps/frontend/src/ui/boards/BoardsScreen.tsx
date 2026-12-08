import { Alert, Button, Link, Tooltip, Typography } from '@linagora/twake-mui'
import { Archive, Mosaic, Plus } from '@linagora/twake-icons'
import { useId, useState, type ReactElement, type ReactNode } from 'react'
import { Link as RouterLink, useNavigate } from 'react-router'

import { BoardChip } from '@/ds/BoardChip'
import { BoardIcon } from '@/ds/BoardIcon'
import { EmptyState, ListSkeleton } from '@/ds/EmptyState'
import { Icon } from '@/ds/Icon'
import { useNarrowScreen } from '@/ds/PhoneShell'
import { BoardCard, CardGrid, CreateCard } from '@/ds/TileGrid'
import { Toast } from '@/ds/Toast'
import {
  isArchivable,
  type BoardSummary,
  type ProjectSummary
} from '@/domain/board'
import { listBoards } from '@/domain/boardList'
import { LeftNotice } from '@/ui/boards/LeaveBoardDialog'
import { ArchivesActions } from '@/ui/boards/ArchivesActions'
import { useBoardBackground } from '@/ui/boards/Backgrounds'
import { BoardCardMenu } from '@/ui/boards/BoardCardMenu'
import {
  FavoriteButton,
  StarFocusContext,
  useStarFocus
} from '@/ui/boards/FavoriteButton'
import { NewBoardDialog } from '@/ui/boards/NewBoardDialog'
import { PeopleAvatars } from '@/ui/boards/MembersDialog'
import { useBoards, useSetBoardArchived } from '@/ui/queries/boards'
import {
  PageCrumbs,
  useArchivesOrigin,
  useBoardsOrigin
} from '@/ui/boards/Crumbs'
import { newlyShared } from '@/ui/boards/seenBoards'
import { useI18n } from '@/ui/i18n/useI18n'
import { useDocumentTitle } from '@/ui/useDocumentTitle'

type Shelf = 'active' | 'archived'

export function useProjectName(): (project: ProjectSummary) => string {
  const { t } = useI18n()
  return project =>
    project.personal ? t('boards.personalProject') : project.name
}

export type BoardName = (board: {
  id: string
  name: string
  inbox?: boolean
}) => string

/**
 * The Inbox is stored as "Inbox" and shown in the person's language. Task rows
 * and history entries carry no inbox flag, so the Inbox is also matched by id.
 */
export function useBoardName(): BoardName {
  const { t } = useI18n()
  const inboxId = useBoards().data?.find(board => board.inbox)?.id
  return board =>
    board.inbox === true || board.id === inboxId
      ? t('boards.inbox')
      : board.name
}

/** Where a board belongs, under its name. */
export function useBoardSubtitle(
  board: Pick<BoardSummary, 'id' | 'name' | 'inbox' | 'project'>
): string | undefined {
  const { t } = useI18n()
  const name = useBoardName()(board)
  const projectName = useProjectName()(board.project)
  // A project's first board takes the project's name.
  return board.inbox
    ? t('boards.defaultChip')
    : projectName !== name
      ? projectName
      : board.project.managed
        ? t('boards.spaceChip')
        : undefined
}

function BoardItem({
  board,
  fresh,
  heading,
  onUnarchive
}: {
  board: BoardSummary
  fresh: boolean
  heading: 'h2' | 'h3'
  onUnarchive?: (() => void) | undefined
}): ReactElement {
  const { t } = useI18n()
  const name = useBoardName()(board)
  const subtitle = useBoardSubtitle(board)
  const barred = board.endDate !== null && board.totalTasks > 0
  const doneLabel = t('boards.progress', {
    done: board.doneTasks,
    smart_count: board.totalTasks
  })
  const meta =
    fresh && board.sharedBy
      ? t('boards.sharedBy', {
          name: board.sharedBy.name ?? board.sharedBy.email
        })
      : board.openTasks === 0
        ? t('boards.noOpenTasks')
        : t('boards.openTasks', { smart_count: board.openTasks })
  return (
    <BoardCard
      heading={heading}
      icon={
        <BoardIcon
          name={name}
          icon={board.icon}
          cover={useBoardBackground(board)}
        />
      }
      label={name}
      title={
        <Link
          component={RouterLink}
          to={`/boards/${board.id}`}
          underline="none"
        >
          {name}
        </Link>
      }
      subtitle={subtitle}
      flag={fresh ? t('boards.newlyShared') : undefined}
      chip={
        board.boardTemplate &&
        !board.archived && (
          <BoardChip
            label={t('boardTemplate.chip')}
            hint={t('boardTemplate.hint')}
          />
        )
      }
      done={barred ? board.doneTasks / board.totalTasks : null}
      doneLabel={doneLabel}
      late={
        board.lateTasks > 0 && !board.archived
          ? t('boards.lateTasks', { smart_count: board.lateTasks })
          : undefined
      }
      doneText={!barred && board.totalTasks > 0 ? doneLabel : undefined}
      meta={meta}
      forYou={
        board.myOpenTasks > 0 && !board.archived
          ? t('boards.forYou', { smart_count: board.myOpenTasks })
          : undefined
      }
      members={<BoardMembers board={board} />}
      footerAction={
        onUnarchive && (
          <Button variant="text" size="small" onClick={onUnarchive}>
            {t('archive.unarchive')}
          </Button>
        )
      }
      star={<FavoriteButton board={board} name={name} />}
      starred={board.favorite}
      menu={<BoardCardMenu board={board} />}
    />
  )
}

function BoardMembers({ board }: { board: BoardSummary }): ReactElement | null {
  const { t } = useI18n()
  if (board.memberCount === 0) return null
  const label = t('members.count', { smart_count: board.memberCount })
  return (
    <Tooltip title={label}>
      <div role="img" aria-label={label} className="u-flex">
        <PeopleAvatars
          members={board.members}
          total={board.memberCount}
          size={20}
          named={false}
        />
      </div>
    </Tooltip>
  )
}

/** The active boards, or the archived ones, which Archives lists apart. */
export function BoardsScreen({
  shelf = 'active'
}: {
  shelf?: Shelf
}): ReactElement {
  const { t } = useI18n()
  const navigate = useNavigate()
  const boards = useBoards()
  const [creating, setCreating] = useState(false)
  const starFocus = useStarFocus()
  const unarchive = useSetBoardArchived()
  const [unarchived, setUnarchived] = useState<BoardSummary | null>(null)
  const unarchivedId = useId()
  const boardsOrigin = useBoardsOrigin()
  const archivesOrigin = useArchivesOrigin()
  const archives = shelf === 'archived'
  const origin = archives ? archivesOrigin : boardsOrigin
  useDocumentTitle(origin.label)

  const shown = (boards.data ?? []).filter(board => board.archived === archives)
  const all = listBoards(shown)
  const favorites = all.filter(board => board.favorite)
  const others = all.filter(board => !board.favorite)
  const isNewlyShared = newlyShared()
  const narrow = useNarrowScreen()
  const startCreating = (): void => {
    setCreating(true)
  }
  const item = (board: BoardSummary, heading: 'h2' | 'h3') => (
    <BoardItem
      key={board.id}
      board={board}
      heading={heading}
      fresh={isNewlyShared(board)}
      onUnarchive={
        archives && isArchivable(board)
          ? () => {
              setUnarchived(null)
              unarchive.mutate(
                { boardId: board.id, archived: false },
                {
                  onSuccess: () => {
                    setUnarchived(board)
                  }
                }
              )
            }
          : undefined
      }
    />
  )

  return (
    <main className="u-ph-2 u-pt-half u-pb-2">
      <PageCrumbs
        origin={boardsOrigin}
        current={archives ? origin.label : undefined}
        heading
        actions={
          archives ? (
            <ArchivesActions archived={shown} />
          ) : (
            <>
              {/* Below lg, the sidebar with Archives is a drawer. */}
              {narrow && (
                <Button
                  component={RouterLink}
                  to="/archives"
                  variant="text"
                  startIcon={<Icon icon={Archive} />}
                >
                  {t('boards.archives')}
                </Button>
              )}
              <Button
                variant="secondary"
                startIcon={<Icon icon={Plus} />}
                onClick={startCreating}
              >
                {t('boards.create')}
              </Button>
            </>
          )
        }
      />
      {!archives && (
        <Typography color="textSecondary" className="u-mb-1">
          {t('boards.subtitle')}
        </Typography>
      )}
      {boards.isError && (
        <Typography role="alert">{t('boards.loadFailed')}</Typography>
      )}
      {boards.isPending && <ListSkeleton label={t('app.loading')} rows={3} />}
      {boards.isSuccess &&
        shown.length === 0 &&
        (!archives ? (
          <EmptyState
            icon={Mosaic}
            title={t('boards.emptyTitle')}
            text={t('boards.emptyHint')}
            action={
              <Button startIcon={<Icon icon={Plus} />} onClick={startCreating}>
                {t('boards.createFirst')}
              </Button>
            }
          />
        ) : (
          <EmptyState
            icon={Archive}
            illustrated
            title={t('boards.emptyArchived')}
            text={t('boards.emptyArchivedHint')}
          />
        ))}
      {archives && shown.length > 0 && (
        <Typography color="textSecondary" className="u-mt-half u-mb-1">
          {t('boards.emptyArchivedHint')}
        </Typography>
      )}
      <StarFocusContext value={starFocus}>
        {archives && all.length > 0 && (
          <CardGrid label={origin.label}>
            {all.map(board => item(board, 'h2'))}
          </CardGrid>
        )}
        {!archives && favorites.length > 0 && (
          <BoardSection title={t('boards.favorites')}>
            {favorites.map(board => item(board, 'h3'))}
          </BoardSection>
        )}
        {!archives && all.length > 0 && (
          <BoardSection title={t('boards.allBoards')}>
            <CreateCard
              icon={<Icon icon={Plus} size={20} />}
              title={t('boards.createCard')}
              text={t('boards.createHint')}
              onClick={startCreating}
            />
            {others.map(board => item(board, 'h3'))}
          </BoardSection>
        )}
      </StarFocusContext>
      {(unarchived ?? unarchive.isError) && (
        <Toast
          open
          autoHideDuration={6000}
          onClose={(_, reason) => {
            if (reason === 'clickaway') return
            setUnarchived(null)
            unarchive.reset()
          }}
        >
          {unarchived ? (
            <Alert
              severity="info"
              role="status"
              aria-labelledby={unarchivedId}
              action={
                <Button
                  variant="text"
                  size="small"
                  onClick={() => {
                    void navigate(`/boards/${unarchived.id}`)
                  }}
                >
                  {t('archive.openTask')}
                </Button>
              }
            >
              <span id={unarchivedId}>
                {t('archive.boardUnarchivedToast', { name: unarchived.name })}
              </span>
            </Alert>
          ) : (
            <Alert severity="error">{t('archive.failed')}</Alert>
          )}
        </Toast>
      )}
      <LeftNotice />
      {creating && (
        <NewBoardDialog
          onClose={() => {
            setCreating(false)
          }}
          onCreated={board => {
            void navigate(`/boards/${board.id}`, { state: { created: true } })
          }}
        />
      )}
    </main>
  )
}

function BoardSection({
  title,
  children
}: {
  title: string
  children: ReactNode
}): ReactElement {
  const id = useId()
  return (
    <section aria-labelledby={id} className="u-mb-2">
      <Typography
        id={id}
        variant="subtitle2"
        component="h2"
        color="textSecondary"
        className="u-mb-1"
      >
        {title}
      </Typography>
      <CardGrid label={title}>{children}</CardGrid>
    </section>
  )
}
