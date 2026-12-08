import {
  Bell,
  Check,
  Clock,
  Comment,
  Cross,
  Eye,
  EyeClosed,
  Gear,
  People
} from '@linagora/twake-icons'
import { IconButton, Link, Tooltip, Typography } from '@linagora/twake-mui'
import { useEffect, useReducer, useState, type ReactElement } from 'react'
import { Link as RouterLink } from 'react-router'

import type { Notification } from '@/application/boards'
import { EmptyState, ListSkeleton } from '@/ds/EmptyState'
import { Icon } from '@/ds/Icon'
import { ListSection } from '@/ds/ListView'
import {
  NotificationList,
  NotificationRow,
  TonalButton
} from '@/ds/NotificationList'
import type { Task } from '@/domain/board'
import { displayName } from '@/domain/person'
import { localDay, momentFormat, relativeMoment } from '@/ui/boards/dueLabel'
import { useBoardName, type BoardName } from '@/ui/boards/BoardsScreen'
import { describe } from '@/ui/boards/History'
import { PersonAvatar } from '@/ui/boards/PersonAvatar'
import {
  useMarkNotificationRead,
  useMarkNotificationsRead,
  useNotifications,
  useRemoveNotification
} from '@/ui/queries/notifications'
import { useFollowing, useSetFollowing } from '@/ui/queries/tasks'
import { PageCrumbs } from '@/ui/boards/Crumbs'
import { useI18n, type I18nApi } from '@/ui/i18n/useI18n'
import { useDocumentTitle } from '@/ui/useDocumentTitle'

const REASON_ICONS = {
  assigned: People,
  unassigned: People,
  mentioned: Comment,
  following: Bell,
  reminder: Clock
} as const satisfies Record<Notification['reason'], unknown>

// The wording of the task's History, so both read the same.
function sentenceOf(
  notification: Notification,
  t: I18nApi['t'],
  lang: string,
  boardName: BoardName
): string {
  const { reason, actor, change } = notification
  if (reason === 'following' && change) {
    return describe(change, undefined, t, lang, boardName)
  }
  if (
    (reason === 'assigned' ||
      reason === 'unassigned' ||
      reason === 'mentioned') &&
    actor
  ) {
    return t(`notifications.sentence.${reason}`, { actor: displayName(actor) })
  }
  return t(`notifications.reason.${reason}`)
}

export function FollowButton({
  task,
  boardId
}: {
  task: Task
  boardId: string
}): ReactElement {
  const { t } = useI18n()
  const following = useFollowing(boardId, task.id)
  const set = useSetFollowing(boardId, task.id)
  const followed = set.isPending ? set.variables : following.data === true
  const label = followed
    ? t('notifications.followingTask')
    : t('notifications.follow')

  // An eye, as the "watch" of trackers, crossed out while not followed.
  const button = (
    <IconButton
      size="small"
      aria-pressed={followed}
      disabled={!following.isSuccess}
      onClick={() => {
        if (set.isPending) return
        set.mutate(!followed)
      }}
      aria-label={label}
    >
      <Icon icon={followed ? Eye : EyeClosed} />
    </IconButton>
  )
  // A disabled button gets no hover, so no tooltip until it is known.
  if (!following.isSuccess) return button
  return (
    <Tooltip
      title={followed ? t('notifications.unfollow') : t('notifications.follow')}
      describeChild={followed}
    >
      {button}
    </Tooltip>
  )
}

export function NotificationsScreen(): ReactElement {
  const { t, lang } = useI18n()
  const boardName = useBoardName()
  useDocumentTitle(t('notifications.title'))
  const notifications = useNotifications()
  const format = momentFormat(lang)
  // "5 min ago" moves on while the page stays open.
  const [, tick] = useReducer((count: number) => count + 1, 0)
  useEffect(() => {
    const timer = setInterval(tick, 60_000)
    return () => {
      clearInterval(timer)
    }
  }, [])
  const markRead = useMarkNotificationRead()
  const markAllRead = useMarkNotificationsRead()
  const remove = useRemoveNotification()
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set())
  const all = notifications.data ?? []
  const unread = all.filter(each => each.readAt === null)
  const today = localDay(new Date())
  const isToday = (each: Notification) =>
    localDay(new Date(each.createdAt)) === today
  const read = all.filter(each => each.readAt !== null)
  const unreadFirst = (inGroup: (each: Notification) => boolean) => [
    ...unread.filter(inGroup),
    ...read.filter(inGroup)
  ]
  const groups = [
    {
      key: 'today',
      label: t('notifications.today'),
      items: unreadFirst(isToday)
    },
    {
      key: 'earlier',
      label: t('notifications.earlier'),
      items: unreadFirst(each => !isToday(each))
    }
  ]

  return (
    <main className="u-ph-2 u-pt-half u-pb-2">
      <PageCrumbs
        origin={{
          icon: Bell,
          label: t('notifications.title'),
          to: '/notifications'
        }}
        heading
        actions={
          <>
            {unread.length > 0 && (
              <>
                <Typography variant="body2" color="textSecondary">
                  {t('notifications.unreadCount', {
                    smart_count: unread.length
                  })}
                </Typography>
                <TonalButton
                  startIcon={<Icon icon={Check} />}
                  disabled={markAllRead.isPending}
                  onClick={() => {
                    markAllRead.mutate(unread.map(({ id }) => id))
                  }}
                >
                  {t('notifications.markAllRead')}
                </TonalButton>
              </>
            )}
            <Tooltip title={t('notificationSettings.open')}>
              <IconButton
                component={RouterLink}
                to="/settings#notifications"
                aria-label={t('notificationSettings.open')}
              >
                <Icon icon={Gear} />
              </IconButton>
            </Tooltip>
          </>
        }
      />
      {notifications.isError && (
        <Typography role="alert">{t('notifications.loadFailed')}</Typography>
      )}
      {notifications.isPending && <ListSkeleton label={t('app.loading')} />}
      {notifications.data?.length === 0 && (
        <EmptyState
          icon={Bell}
          title={t('notifications.empty')}
          text={t('notifications.emptyHint')}
        />
      )}
      <NotificationList>
        {groups.map(
          group =>
            group.items.length > 0 && (
              <ListSection
                key={group.key}
                label={group.label}
                count={group.items.length}
                expanded={!folded.has(group.key)}
                onToggle={() => {
                  setFolded(current => {
                    const next = new Set(current)
                    if (!next.delete(group.key)) next.add(group.key)
                    return next
                  })
                }}
              >
                {group.items.map(notification => {
                  const at = new Date(notification.createdAt)
                  const { actor, reason } = notification
                  const unreadOne = notification.readAt === null
                  return (
                    <NotificationRow
                      key={notification.id}
                      label={`${notification.key} ${notification.title}`}
                      badge={
                        actor
                          ? {
                              icon: (
                                <Icon icon={REASON_ICONS[reason]} size={10} />
                              ),
                              label: t(`notifications.reason.${reason}`)
                            }
                          : undefined
                      }
                      leading={
                        actor ? (
                          <PersonAvatar
                            email={actor.email}
                            name={actor.name}
                            avatar={actor.avatar}
                            size={32}
                          />
                        ) : (
                          <Icon icon={REASON_ICONS[reason]} size={16} />
                        )
                      }
                      sentence={sentenceOf(notification, t, lang, boardName)}
                      unread={unreadOne && t('notifications.unreadMark')}
                      task={
                        <Link
                          component={RouterLink}
                          to={`/boards/${notification.boardId}?task=${notification.key}`}
                          onClick={() => {
                            if (unreadOne) markRead.mutate(notification.id)
                          }}
                        >
                          {notification.title}
                        </Link>
                      }
                      excerpt={notification.commentExcerpt}
                      meta={
                        <>
                          {`${notification.key} · ${boardName({
                            id: notification.boardId,
                            name: notification.boardName
                          })} · `}
                          <time
                            dateTime={notification.createdAt}
                            title={format.format(at)}
                          >
                            {relativeMoment(at, t, lang)}
                          </time>
                        </>
                      }
                      trailing={
                        <Tooltip title={t('notifications.remove')}>
                          <IconButton
                            size="small"
                            aria-label={t('notifications.removeOf', {
                              title: notification.title
                            })}
                            disabled={
                              remove.isPending &&
                              remove.variables === notification.id
                            }
                            onClick={() => {
                              remove.mutate(notification.id)
                            }}
                          >
                            <Icon icon={Cross} />
                          </IconButton>
                        </Tooltip>
                      }
                    />
                  )
                })}
              </ListSection>
            )
        )}
      </NotificationList>
    </main>
  )
}
