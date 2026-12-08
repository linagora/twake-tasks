import {
  Avatar,
  Dialog,
  DialogContent,
  List,
  Tooltip,
  Typography
} from '@linagora/twake-mui'
import type { ReactElement } from 'react'

import { ClosableTitle } from '@/ds/ClosableTitle'
import { AvatarStack } from '@/ds/Columns'
import { StackButton } from '@/ds/PageHeader'
import { PersonRow } from '@/ds/PeopleList'
import type { Board, Person } from '@/domain/board'
import { displayName } from '@/domain/person'
import { PersonAvatar } from '@/ui/boards/PersonAvatar'
import { useI18n } from '@/ui/i18n/useI18n'
import { useSession } from '@/ui/session/SessionGate'

// As Twake Drive shows the people a file is shared with, in its list.
const SHOWN = 3
const MAX_COUNT = 99

/**
 * The first members of a board side by side, the rest counted. `named` names
 * the rest on the count's hover, unless a tooltip already covers the stack.
 * `total` is the whole count when `members` holds only the first, as on a
 * board card.
 */
export function PeopleAvatars({
  members,
  size,
  named = true,
  total = members.length
}: {
  members: Person[]
  size: number
  named?: boolean
  total?: number
}): ReactElement {
  const shown = members.slice(0, SHOWN)
  const hidden = members.slice(SHOWN)
  const rest = total - shown.length
  const count = (
    <Avatar size={size} color="none" aria-hidden data-count="">
      {`+${String(Math.min(rest, MAX_COUNT))}`}
    </Avatar>
  )
  return (
    <AvatarStack size={size}>
      {shown.map(person => (
        <PersonAvatar
          key={person.userId}
          email={person.email}
          name={person.name}
          avatar={person.avatar}
          size={size}
        />
      ))}
      {rest > 0 &&
        (named ? (
          <Tooltip
            title={hidden.map(person => displayName(person)).join(', ')}
            describeChild
          >
            {count}
          </Tooltip>
        ) : (
          count
        ))}
    </AvatarStack>
  )
}

/**
 * The first members of a board side by side, then the people it invited,
 * greyed until they sign in, the rest counted.
 */
export function MemberStack({
  members,
  invited,
  onClick
}: {
  members: Person[]
  invited: string[]
  onClick: () => void
}): ReactElement | null {
  const { t } = useI18n()
  const { user } = useSession()
  // The others only, the people invited as the members, as Twake Drive
  // shows who a file is shared with.
  const me = user.email?.toLowerCase()
  const people = [
    ...members.filter(member => member.email.toLowerCase() !== me),
    ...invited.map(email => ({
      userId: email,
      email,
      name: null,
      avatar: null
    }))
  ]
  const label = [
    t('members.count', { smart_count: members.length }),
    ...(invited.length > 0
      ? [t('members.invitedCount', { smart_count: invited.length })]
      : [])
  ].join(', ')
  if (people.length === 0) return null
  return (
    <Tooltip title={label}>
      <StackButton onClick={onClick} aria-haspopup="dialog" aria-label={label}>
        <PeopleAvatars members={people} size={32} named={false} />
      </StackButton>
    </Tooltip>
  )
}

export function MembersDialog({
  board,
  reason,
  onClose
}: {
  board: Board
  reason: string | null
  onClose: () => void
}): ReactElement {
  const { t } = useI18n()
  return (
    <Dialog open onClose={onClose}>
      <ClosableTitle
        title={t('sharing.people')}
        closeLabel={t('sharing.close')}
        onClose={onClose}
      />
      <DialogContent className="u-pb-1-half">
        {reason && (
          <Typography variant="body2" color="textSecondary" className="u-mb-1">
            {reason}
          </Typography>
        )}
        <List dense>
          {board.members.map(member => (
            <PersonRow
              key={member.userId}
              label={displayName(member)}
              detail={
                displayName(member) === member.email ? undefined : member.email
              }
              avatar={
                <PersonAvatar
                  email={member.email}
                  name={member.name}
                  avatar={member.avatar}
                  size={32}
                />
              }
            >
              {null}
            </PersonRow>
          ))}
          {board.invited.map(email => (
            <PersonRow
              key={email}
              label={email}
              detail={t('sharing.invitationSent')}
              avatar={<PersonAvatar email={email} size={32} />}
            >
              {null}
            </PersonRow>
          ))}
        </List>
      </DialogContent>
    </Dialog>
  )
}
