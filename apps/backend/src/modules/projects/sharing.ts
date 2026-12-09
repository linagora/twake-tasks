import {
  and,
  asc,
  count,
  eq,
  gt,
  inArray,
  isNull,
  lt,
  ne,
  notExists,
  notInArray,
  or,
  sql
} from 'drizzle-orm'
import type { suggestedPerson } from '@twake-tasks/api-contract'
import type { z } from 'zod'
import type { Contact } from '../../infra/contacts.ts'
import { inTenant, type Db, type Tx } from '../../infra/db.ts'
import { schedule } from '../../scheduler/scheduler.ts'
import type { Identity } from '../auth/index.ts'
import { Refused, writeOrRefuse } from '../kernel/index.ts'
import { userSettings } from '../settings/index.ts'
import {
  boards,
  bumpBoard,
  bumpProjects,
  checkRole,
  endAccess,
  endAccessOutside,
  leaveTemplatesOutside,
  memberLooks,
  projectInvites,
  projectMembers,
  projects,
  roleIn,
  roleOn,
  settingsOfMember,
  taskLabels,
  tasks,
  type Role
} from '../boards/index.ts'
import { PROJECT_INVITE_EMAIL_JOB } from './inviteEmails.ts'
import { inviteEmails } from './schema.ts'

async function projectOfBoard(tx: Tx, boardId: string) {
  const [project] = await tx
    .select({
      id: projects.id,
      organizationId: projects.organizationId,
      personal: projects.personal,
      managed: projects.managed,
      archived: sql<boolean>`${boards.archivedAt} is not null`
    })
    .from(boards)
    .innerJoin(projects, eq(projects.id, boards.projectId))
    .where(eq(boards.id, boardId))
  if (!project) throw new Refused('not_found')
  return project
}

// Sharing a board shares its project. A personal project stays private, and a
// managed one takes its members from its integration.
async function sharedProject(tx: Tx, identity: Identity, boardId: string) {
  await checkRole(tx, identity, boardId, 'admin')
  const project = await projectOfBoard(tx, boardId)
  if (project.personal || project.managed) throw new Refused('forbidden')
  return project
}

// An archived board is read only, its sharing included, though anyone may
// still leave it.
async function sharingToChange(tx: Tx, identity: Identity, boardId: string) {
  const project = await sharedProject(tx, identity, boardId)
  if (project.archived) throw new Refused('archived')
  return project
}

const SUGGESTIONS = 8

type Suggestion = z.infer<typeof suggestedPerson>

export const EMAILS_PER_ADDRESS_WINDOW_MS = 24 * 60 * 60 * 1000
export const EMAILS_PER_INVITER_WINDOW_MS = 60 * 60 * 1000
export const EMAILS_PER_INVITER = 20
export const EMAILS_PER_ADDRESS = 3

// Anyone can make a board and invite any address, so the e-mail is limited
// to one per address a day for each project and for each inviter, three per
// address a day in all, and 20 an hour per inviter. Row level security
// counts the e-mails of the inviter's tenant only. The invite itself is
// recorded either way.
async function mayEmail(
  tx: Tx,
  projectId: string,
  email: string,
  inviter: string
) {
  const since = (ms: number) => new Date(Date.now() - ms)
  // Nothing older than the longest window is needed: forget it. This reaches
  // the rows of the tenant the inviter is in, as row level security allows.
  await tx
    .delete(inviteEmails)
    .where(lt(inviteEmails.sentAt, since(EMAILS_PER_ADDRESS_WINDOW_MS)))
  const [sameAddress] = await tx
    .select({
      n: count(),
      here: count(
        sql`case when ${or(
          eq(inviteEmails.projectId, projectId),
          eq(inviteEmails.invitedBy, inviter)
        )} then 1 end`
      )
    })
    .from(inviteEmails)
    .where(
      and(
        eq(inviteEmails.email, email),
        gt(inviteEmails.sentAt, since(EMAILS_PER_ADDRESS_WINDOW_MS))
      )
    )
  if (
    sameAddress &&
    (sameAddress.here > 0 || sameAddress.n >= EMAILS_PER_ADDRESS)
  ) {
    return false
  }
  const [byInviter] = await tx
    .select({ n: count() })
    .from(inviteEmails)
    .where(
      and(
        eq(inviteEmails.invitedBy, inviter),
        gt(inviteEmails.sentAt, since(EMAILS_PER_INVITER_WINDOW_MS))
      )
    )
  return (byInviter?.n ?? 0) < EMAILS_PER_INVITER
}

// Locks every admin, in a fixed order, so two admins demoting each other at
// once wait for one another instead of both passing the check.
async function keepAnAdmin(tx: Tx, projectId: string, leaving: string) {
  if ((await roleIn(tx, leaving, projectId)) !== 'admin') return
  const admins = await tx
    .select({ userId: projectMembers.userId })
    .from(projectMembers)
    .where(
      and(
        eq(projectMembers.projectId, projectId),
        eq(projectMembers.role, 'admin')
      )
    )
    .orderBy(asc(projectMembers.userId))
    .for('update')
  if (!admins.some(admin => admin.userId !== leaving)) {
    throw new Refused('last_admin')
  }
}

// Only an admin invites, so the invites a member sent go once they stop being
// one: a guest claiming one later would come in on a right that has ended.
async function cancelInvitesBy(tx: Tx, projectId: string, userId: string) {
  await tx
    .delete(projectInvites)
    .where(
      and(
        eq(projectInvites.projectId, projectId),
        eq(projectInvites.invitedBy, userId)
      )
    )
}

// Serialises the invites to one project, so the cap holds in parallel. The
// invite of this address is left out of the count, as inviting it again only
// changes its role.
async function refuseIfInvitesFull(
  tx: Tx,
  projectId: string,
  email: string,
  cap: number
) {
  if (cap <= 0) return
  await tx.execute(
    sql`select pg_advisory_xact_lock(hashtextextended(${`invites:${projectId}`}, 0))`
  )
  const [pending] = await tx
    .select({ n: count() })
    .from(projectInvites)
    .where(
      and(
        eq(projectInvites.projectId, projectId),
        ne(projectInvites.email, email)
      )
    )
  if ((pending?.n ?? 0) >= cap) throw new Refused('too_many_invites')
}

export function createSharingStore(db: Db, pendingInvites = 0) {
  return {
    invite(identity: Identity, boardId: string, email: string, role: Role) {
      return writeOrRefuse(db, identity, async tx => {
        const project = await sharingToChange(tx, identity, boardId)
        const [member] = await tx
          .select({ userId: projectMembers.userId })
          .from(projectMembers)
          .where(
            and(
              eq(projectMembers.projectId, project.id),
              eq(sql`lower(${projectMembers.email})`, email)
            )
          )
        if (member) return
        await refuseIfInvitesFull(tx, project.id, email, pendingInvites)
        const [existing] = await tx
          .select({ role: projectInvites.role })
          .from(projectInvites)
          .where(
            and(
              eq(projectInvites.projectId, project.id),
              eq(projectInvites.email, email)
            )
          )
        await tx
          .insert(projectInvites)
          .values({
            projectId: project.id,
            organizationId: project.organizationId,
            email,
            role,
            invitedBy: identity.userId
          })
          .onConflictDoUpdate({
            target: [projectInvites.projectId, projectInvites.email],
            // Whoever changes the role answers for the invite from then on,
            // so it goes with them when they stop being an admin.
            set:
              existing?.role === role
                ? { role }
                : { role, invitedBy: identity.userId }
          })
        // A new invite or a change of role is news to the board and sends an
        // e-mail, within the limits of mayEmail. The job reads the invite when
        // it runs, so it tells the role current at delivery.
        if (existing?.role === role) return
        await bumpProjects(tx, [project.id])
        // Serialises one inviter's requests, then the e-mails to one address,
        // so both ceilings hold in parallel.
        await tx.execute(
          sql`select pg_advisory_xact_lock(hashtextextended(${identity.userId}, 0))`
        )
        await tx.execute(
          sql`select pg_advisory_xact_lock(hashtextextended(${`invite_emails:${email}`}, 0))`
        )
        if (!(await mayEmail(tx, project.id, email, identity.userId))) return
        await tx.insert(inviteEmails).values({
          projectId: project.id,
          organizationId: project.organizationId,
          email,
          invitedBy: identity.userId
        })
        await schedule(tx, {
          kind: PROJECT_INVITE_EMAIL_JOB,
          key: `project_invite_email:${project.id}:${email}`,
          payload: {
            projectId: project.id,
            email,
            boardId,
            invitedBy: identity.userId,
            organizationId: project.organizationId
          },
          runAt: new Date()
        })
      })
    },

    sharing(identity: Identity, boardId: string) {
      return writeOrRefuse(db, identity, async tx => {
        const project = await sharedProject(tx, identity, boardId)
        return {
          members: await tx
            .select({
              userId: projectMembers.userId,
              email: projectMembers.email,
              ...memberLooks,
              role: projectMembers.role
            })
            .from(projectMembers)
            .leftJoin(userSettings, settingsOfMember)
            .where(eq(projectMembers.projectId, project.id))
            .orderBy(asc(projectMembers.email)),
          invites: await tx
            .select({
              id: projectInvites.id,
              email: projectInvites.email,
              role: projectInvites.role
            })
            .from(projectInvites)
            .where(eq(projectInvites.projectId, project.id))
            .orderBy(asc(projectInvites.email))
        }
      })
    },

    // The admin's contacts first, then the people Tasks knows: everyone of
    // the organization who opened Tasks or was added to a project, and in B2C
    // those who share a project with the admin. Row level security draws that
    // line.
    suggestPeople(
      identity: Identity,
      boardId: string,
      query: string,
      contacts: Contact[] = []
    ) {
      return writeOrRefuse(db, identity, async tx => {
        const project = await sharedProject(tx, identity, boardId)
        const pattern = `%${query.toLowerCase().replace(/[\\%_]/g, '\\$&')}%`
        const inProject = tx
          .select({ userId: projectMembers.userId })
          .from(projectMembers)
          .where(eq(projectMembers.projectId, project.id))
        const invited = tx
          .select({ email: projectInvites.email })
          .from(projectInvites)
          .where(eq(projectInvites.projectId, project.id))
        const namedInSettings = tx
          .select({ email: userSettings.email })
          .from(userSettings)
          .where(sql`lower(${userSettings.name}) like ${pattern}`)
        const like = (value: unknown) => sql`lower(${value}) like ${pattern}`
        const people = tx
          .selectDistinctOn([projectMembers.userId], {
            userId: projectMembers.userId,
            email: projectMembers.email,
            name: memberLooks.name.as('name'),
            avatar: memberLooks.avatar
          })
          .from(projectMembers)
          .leftJoin(userSettings, settingsOfMember)
          .where(
            and(
              // Row level security keeps the tenant already, but no index
              // serves its test. Nor can one serve `like` here: under row
              // level security Postgres only uses an index for leakproof
              // operators, and `like` is not one.
              eq(projectMembers.tenant, project.organizationId ?? ''),
              notInArray(projectMembers.userId, inProject),
              notInArray(sql`lower(${projectMembers.email})`, invited),
              // A first pass that needs no join, so only the memberships it
              // keeps look up their settings. The second test is the exact one.
              or(
                like(projectMembers.email),
                like(projectMembers.name),
                inArray(sql`lower(${projectMembers.email})`, namedInSettings)
              ),
              or(like(projectMembers.email), like(memberLooks.name))
            )
          )
          .orderBy(asc(projectMembers.userId))
          .as('people')
        const known: Suggestion[] = await tx
          .select()
          .from(people)
          .orderBy(asc(people.email))
          .limit(SUGGESTIONS)
        if (contacts.length === 0) return known
        const taken = new Set(
          [
            ...(await tx
              .select({ email: projectMembers.email })
              .from(projectMembers)
              .where(eq(projectMembers.projectId, project.id))),
            ...(await invited)
          ].map(row => row.email.toLowerCase())
        )
        const fresh = contacts.filter(contact => !taken.has(contact.email))
        if (fresh.length === 0) return known
        const email = sql<string>`lower(${projectMembers.email})`
        const accounts = new Map(
          (
            await tx
              .selectDistinctOn([email], {
                userId: projectMembers.userId,
                email,
                name: memberLooks.name,
                avatar: memberLooks.avatar
              })
              .from(projectMembers)
              .leftJoin(userSettings, settingsOfMember)
              .where(
                and(
                  eq(projectMembers.tenant, project.organizationId ?? ''),
                  inArray(
                    email,
                    fresh.map(contact => contact.email)
                  )
                )
              )
          ).map(account => [account.email, account])
        )
        // B2C accounts share their mail domain, whose address book would
        // list every one of them: only those the admin already works with,
        // whom row level security lets through, are kept.
        const domain = identity.email.toLowerCase().split('@')[1]
        const others = fresh.flatMap((contact): Suggestion[] => {
          const account = accounts.get(contact.email)
          if (account) {
            return [{ ...account, name: account.name ?? contact.name }]
          }
          if (
            identity.organizationId === null &&
            contact.email.split('@')[1] === domain
          ) {
            return []
          }
          return [{ userId: null, ...contact, avatar: null }]
        })
        const listed = new Set(others.map(person => person.email))
        return [
          ...others,
          ...known.filter(person => !listed.has(person.email.toLowerCase()))
        ].slice(0, SUGGESTIONS)
      })
    },

    cancelInvite(identity: Identity, boardId: string, inviteId: string) {
      return writeOrRefuse(db, identity, async tx => {
        const project = await sharingToChange(tx, identity, boardId)
        const cancelled = await tx
          .delete(projectInvites)
          .where(
            and(
              eq(projectInvites.projectId, project.id),
              eq(projectInvites.id, inviteId)
            )
          )
          .returning({ id: projectInvites.id })
        if (cancelled.length > 0) await bumpProjects(tx, [project.id])
      })
    },

    setRole(identity: Identity, boardId: string, userId: string, role: Role) {
      return writeOrRefuse(db, identity, async tx => {
        const project = await sharingToChange(tx, identity, boardId)
        if (role !== 'admin') await keepAnAdmin(tx, project.id, userId)
        const updated = await tx
          .update(projectMembers)
          .set({ role })
          .where(
            and(
              eq(projectMembers.projectId, project.id),
              eq(projectMembers.userId, userId)
            )
          )
          .returning({ userId: projectMembers.userId })
        if (updated.length === 0) throw new Refused('not_found')
        if (role !== 'admin') await cancelInvitesBy(tx, project.id, userId)
        await bumpProjects(tx, [project.id])
      })
    },

    myProjects(identity: Identity) {
      return inTenant(db, identity, tx =>
        tx
          .select({
            id: projects.id,
            name: projects.name,
            personal: projects.personal,
            managed: projects.managed,
            role: projectMembers.role
          })
          .from(projectMembers)
          .innerJoin(
            projects,
            and(
              eq(projects.id, projectMembers.projectId),
              isNull(projects.deletedAt)
            )
          )
          .where(eq(projectMembers.userId, identity.userId))
          .orderBy(asc(projects.name))
      )
    },

    // The board takes the target project's members and labels: its tasks
    // drop the labels and assignees the target does not have.
    moveToProject(identity: Identity, boardId: string, projectId: string) {
      return writeOrRefuse(db, identity, async tx => {
        await checkRole(tx, identity, boardId, 'admin')
        const [board] = await tx
          .select({
            projectId: boards.projectId,
            keyPrefix: boards.keyPrefix,
            inbox: boards.inbox
          })
          .from(boards)
          .where(eq(boards.id, boardId))
        if (!board) throw new Refused('not_found')
        if (board.inbox) throw new Refused('forbidden')
        if (board.projectId === projectId) return
        const role = await roleIn(tx, identity.userId, projectId)
        if (!role) throw new Refused('not_found')
        if (role === 'viewer') throw new Refused('forbidden')
        const [taken] = await tx
          .select({ id: boards.id })
          .from(boards)
          .where(
            and(
              eq(boards.projectId, projectId),
              eq(boards.keyPrefix, board.keyPrefix)
            )
          )
        if (taken) throw new Refused('key_prefix_taken')
        await bumpBoard(tx, boardId)
        const onBoard = tx
          .select({ id: tasks.id })
          .from(tasks)
          .where(eq(tasks.boardId, boardId))
        await endAccessOutside(tx, onBoard, projectId)
        await leaveTemplatesOutside(tx, onBoard, projectId)
        await tx.update(boards).set({ projectId }).where(eq(boards.id, boardId))
        await tx
          .update(projects)
          .set({ deletedAt: sql`now()` })
          .where(
            and(
              eq(projects.id, board.projectId),
              eq(projects.personal, false),
              eq(projects.managed, false),
              notExists(
                tx
                  .select({ id: boards.id })
                  .from(boards)
                  .where(eq(boards.projectId, board.projectId))
              )
            )
          )
        await tx
          .delete(taskLabels)
          .where(
            inArray(
              taskLabels.taskId,
              tx
                .select({ id: tasks.id })
                .from(tasks)
                .where(eq(tasks.boardId, boardId))
            )
          )
      })
    },

    // Anyone may leave; only an admin removes someone else. Leaving a project
    // takes its tasks off the person.
    removeMember(identity: Identity, boardId: string, userId: string) {
      return writeOrRefuse(db, identity, async tx => {
        let project
        if (userId === identity.userId) {
          if (!(await roleOn(tx, identity.userId, boardId))) {
            throw new Refused('not_found')
          }
          project = await projectOfBoard(tx, boardId)
          if (project.personal || project.managed) {
            throw new Refused('forbidden')
          }
        } else {
          project = await sharingToChange(tx, identity, boardId)
        }
        await keepAnAdmin(tx, project.id, userId)
        // Before the membership goes: in a B2C tenant the boards, their tasks,
        // and so their assignees, followers and notifications, stop being
        // visible to a member who has left.
        await bumpProjects(tx, [project.id])
        await endAccess(tx, [userId], project.id)
        await cancelInvitesBy(tx, project.id, userId)
        const removed = await tx
          .delete(projectMembers)
          .where(
            and(
              eq(projectMembers.projectId, project.id),
              eq(projectMembers.userId, userId)
            )
          )
          .returning({ userId: projectMembers.userId })
        if (removed.length === 0) throw new Refused('not_found')
      })
    }
  }
}
