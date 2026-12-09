import {
  and,
  asc,
  count,
  desc,
  eq,
  exists,
  gte,
  inArray,
  isNull,
  lt,
  ne,
  notExists,
  or,
  sql
} from 'drizzle-orm'
import { alias, unionAll } from 'drizzle-orm/pg-core'
import type { Db, Tx } from '../../infra/db.ts'
import type { Identity } from '../auth/index.ts'
import { Refused, writeOrRefuse } from '../kernel/index.ts'
import { userSettings } from '../settings/index.ts'
import {
  accessibleBoards,
  boards,
  labels,
  memberLooks,
  projectMembers,
  projects,
  sections,
  settingsOfMember,
  shift,
  shown,
  taskAssignees,
  taskLabels,
  tasks,
  todayIn
} from '../boards/index.ts'
import { savedFilters } from './schema.ts'
import { assignedTo, containing, STATUS, tasksOf } from './store.ts'

type Due = 'overdue' | 'today' | 'week' | 'none'
type Completed = 'today' | 'week' | 'month'

// Each criterion matches any of its values; a task must match every criterion.
export interface Criteria {
  board?: string[] | undefined
  /** `me`, `nobody`, or a user id. */
  assignee?: string[] | undefined
  priority?: number[] | undefined
  label?: string[] | undefined
  due?: Due[] | undefined
  section?: string[] | undefined
  text?: string | undefined
  /** Open when absent, as filters were before they had a status. */
  status?: 'open' | 'done' | 'any' | undefined
  completed?: Completed | undefined
  /** `me` or a user id. */
  createdBy?: string[] | undefined
}

// Counted in days back from today, today included.
const COMPLETED_DAYS: Record<Completed, number> = {
  today: 0,
  week: 6,
  month: 29
}

const completedSince = (since: Completed, today: string, zone: string) =>
  gte(
    tasks.completedAt,
    sql`(${shift(today, -COMPLETED_DAYS[since], 'days')}::date)::timestamp at time zone ${zone}`
  )

function dueIs(due: Due, today: string) {
  switch (due) {
    case 'overdue':
      return lt(tasks.dueDate, today)
    case 'today':
      return eq(tasks.dueDate, today)
    case 'week':
      return and(
        gte(tasks.dueDate, today),
        lt(tasks.dueDate, shift(today, 7, 'days'))
      )
    case 'none':
      return isNull(tasks.dueDate)
  }
}

function matching(
  tx: Tx,
  userId: string,
  criteria: Criteria,
  today: string,
  zone: string
) {
  const {
    board,
    assignee,
    priority,
    label,
    due,
    section,
    text,
    status = 'open',
    completed,
    createdBy
  } = criteria
  return and(
    isNull(boards.archivedAt),
    STATUS[status],
    status === 'done' && completed
      ? completedSince(completed, today, zone)
      : undefined,
    board && inArray(tasks.boardId, board),
    assignee &&
      or(
        ...assignee.map(each =>
          each === 'nobody'
            ? notExists(
                tx
                  .select({ one: sql`1` })
                  .from(taskAssignees)
                  .where(eq(taskAssignees.taskId, tasks.id))
              )
            : assignedTo(tx, each === 'me' ? userId : each)
        )
      ),
    priority && inArray(tasks.priority, priority),
    label &&
      exists(
        tx
          .select({ one: sql`1` })
          .from(taskLabels)
          .innerJoin(labels, eq(labels.id, taskLabels.labelId))
          .where(
            and(
              eq(taskLabels.taskId, tasks.id),
              inArray(
                sql`lower(${labels.name})`,
                label.map(name => name.toLowerCase())
              )
            )
          )
      ),
    due && or(...due.map(each => dueIs(each, today))),
    section &&
      exists(
        tx
          .select({ one: sql`1` })
          .from(sections)
          .where(
            and(
              eq(sections.id, tasks.sectionId),
              inArray(
                sql`lower(${sections.name})`,
                section.map(name => name.toLowerCase())
              )
            )
          )
      ),
    text === undefined ? undefined : containing(tx, text),
    createdBy &&
      inArray(
        tasks.createdBy,
        createdBy.map(each => (each === 'me' ? userId : each))
      )
  )
}

const filtersOf = (identity: Identity) =>
  eq(savedFilters.userId, identity.userId)

const filterOf = (identity: Identity, filterId: string) =>
  and(eq(savedFilters.id, filterId), filtersOf(identity))

export function createFilterStore(db: Db, savedFiltersCap = 0) {
  return {
    listFilters(identity: Identity, zone: string | null) {
      const today = todayIn(zone)
      return writeOrRefuse(db, identity, async tx => {
        const rows = await tx
          .select({
            id: savedFilters.id,
            name: savedFilters.name,
            criteria: savedFilters.criteria,
            favorite: savedFilters.favorite
          })
          .from(savedFilters)
          .where(filtersOf(identity))
          .orderBy(asc(savedFilters.name), asc(savedFilters.id))
        const accessible = accessibleBoards(tx, identity.userId)
        const counting = rows.map((row, index) =>
          tx
            .select({
              index: sql<number>`${index}::int`.as('index'),
              count: count().as('count')
            })
            .from(tasks)
            .innerJoin(boards, eq(boards.id, tasks.boardId))
            .innerJoin(accessible, eq(accessible.boardId, boards.id))
            .where(
              and(
                shown,
                matching(
                  tx,
                  identity.userId,
                  row.criteria as Criteria,
                  today,
                  zone ?? 'UTC'
                )
              )
            )
        )
        // One statement for every filter, not a round trip each.
        const [first, second, ...rest] = counting
        const found = !first
          ? []
          : second
            ? await unionAll(first, second, ...rest)
            : await first
        const counts = new Map(found.map(each => [each.index, each.count]))
        return rows.map((row, index) => ({
          ...row,
          count: counts.get(index) ?? 0
        }))
      })
    },

    createFilter(identity: Identity, name: string, criteria: Criteria) {
      return writeOrRefuse(db, identity, async tx => {
        if (savedFiltersCap > 0) {
          // Two filters saved together would both count one place left.
          await tx.execute(
            sql`select pg_advisory_xact_lock(hashtextextended(${`saved_filters:${identity.organizationId ?? ''}:${identity.userId}`}, 0))`
          )
          const [saved] = await tx
            .select({ count: count() })
            .from(savedFilters)
            .where(filtersOf(identity))
          if ((saved?.count ?? 0) >= savedFiltersCap) {
            throw new Refused('too_many_filters')
          }
        }
        const [row] = await tx
          .insert(savedFilters)
          .values({
            organizationId: identity.organizationId,
            userId: identity.userId,
            name,
            criteria
          })
          .returning({ id: savedFilters.id })
        if (!row) throw new Error('filter insert returned nothing')
        return row
      })
    },

    // A label criterion matches any case, so names differing only by case are one.
    labelNames(identity: Identity) {
      return writeOrRefuse(db, identity, async tx => {
        const rows = await tx
          .selectDistinctOn([sql`lower(${labels.name})`], {
            name: labels.name
          })
          .from(labels)
          .innerJoin(
            projects,
            and(eq(projects.id, labels.projectId), isNull(projects.deletedAt))
          )
          .innerJoin(
            projectMembers,
            and(
              eq(projectMembers.projectId, projects.id),
              eq(projectMembers.userId, identity.userId)
            )
          )
          .orderBy(
            sql`lower(${labels.name})`,
            sql`${labels.name} collate "C" desc`
          )
        return rows.map(row => row.name)
      })
    },

    sectionNames(identity: Identity) {
      return writeOrRefuse(db, identity, tx => {
        const accessible = accessibleBoards(tx, identity.userId)
        return tx
          .select({ boardId: sections.boardId, name: sections.name })
          .from(sections)
          .innerJoin(accessible, eq(accessible.boardId, sections.boardId))
          .innerJoin(
            boards,
            and(eq(boards.id, sections.boardId), isNull(boards.archivedAt))
          )
          .orderBy(asc(sections.boardId), asc(sections.position))
      })
    },

    people(identity: Identity) {
      const mine = alias(projectMembers, 'mine')
      return writeOrRefuse(db, identity, async tx => {
        const rows = await tx
          .selectDistinctOn([projectMembers.userId], {
            userId: projectMembers.userId,
            email: projectMembers.email,
            ...memberLooks
          })
          .from(projectMembers)
          .innerJoin(
            projects,
            and(
              eq(projects.id, projectMembers.projectId),
              isNull(projects.deletedAt)
            )
          )
          .innerJoin(
            mine,
            and(
              eq(mine.projectId, projects.id),
              eq(mine.userId, identity.userId)
            )
          )
          .leftJoin(userSettings, settingsOfMember)
          .where(ne(projectMembers.userId, identity.userId))
          .orderBy(projectMembers.userId, desc(projectMembers.joinedAt))
        return rows.sort((a, b) => a.email.localeCompare(b.email))
      })
    },

    updateFilter(
      identity: Identity,
      filterId: string,
      changes: {
        name?: string | undefined
        criteria?: Criteria | undefined
        favorite?: boolean | undefined
      }
    ) {
      return writeOrRefuse(db, identity, async tx => {
        const updated = await tx
          .update(savedFilters)
          .set(changes)
          .where(filterOf(identity, filterId))
          .returning({ id: savedFilters.id })
        if (updated.length === 0) throw new Refused('not_found')
      })
    },

    deleteFilter(identity: Identity, filterId: string) {
      return writeOrRefuse(db, identity, async tx => {
        const deleted = await tx
          .delete(savedFilters)
          .where(filterOf(identity, filterId))
          .returning({ id: savedFilters.id })
        if (deleted.length === 0) throw new Refused('not_found')
      })
    },

    filteredTasks(identity: Identity, filterId: string, zone: string) {
      return writeOrRefuse(db, identity, async tx => {
        const [filter] = await tx
          .select()
          .from(savedFilters)
          .where(filterOf(identity, filterId))
        if (!filter) throw new Refused('not_found')
        const criteria = filter.criteria as Criteria
        return tasksOf(
          tx,
          identity.userId,
          matching(tx, identity.userId, criteria, todayIn(zone), zone),
          undefined,
          criteria.status === 'done' ? desc(tasks.completedAt) : undefined
        )
      })
    }
  }
}

/** Erases an organization's saved filters. Runs as that organization. */
export async function eraseSavedFilters(tx: Tx): Promise<void> {
  await tx.execute(
    sql`select set_config('app.erasing_organization', 'on', true)`
  )
  await tx.delete(savedFilters)
  await tx.execute(sql`select set_config('app.erasing_organization', '', true)`)
}
