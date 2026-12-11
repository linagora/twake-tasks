import { and, asc, eq, isNull } from 'drizzle-orm'
import type { Db } from '../../infra/db.ts'
import type { Identity } from '../auth/index.ts'
import {
  boards,
  memberLooks,
  projectMembers,
  roleOn,
  sections,
  settingsOfMember,
  taskAssignees,
  tasks
} from '../boards/index.ts'
import { userSettings } from '../settings/index.ts'
import { Refused, writeOrRefuse } from '../kernel/index.ts'

// A task by the key its board shows, such as DES-12. Someone who cannot open
// the board learns nothing, not even that the board exists.
export function readTaskByKey(
  db: Db,
  identity: Identity,
  boardId: string,
  key: string
) {
  const cut = key.lastIndexOf('-')
  const number = Number(key.slice(cut + 1))
  return writeOrRefuse(db, identity, async tx => {
    const [task] =
      (await roleOn(tx, identity.userId, boardId)) && Number.isInteger(number)
        ? await tx
            .select({
              id: tasks.id,
              title: tasks.title,
              dueDate: tasks.dueDate,
              status: sections.name,
              category: sections.category,
              projectId: boards.projectId
            })
            .from(tasks)
            .innerJoin(boards, eq(boards.id, tasks.boardId))
            .leftJoin(sections, eq(sections.id, tasks.sectionId))
            .where(
              and(
                eq(tasks.boardId, boardId),
                eq(boards.keyPrefix, key.slice(0, cut)),
                eq(tasks.number, number),
                isNull(tasks.deletedAt)
              )
            )
        : []
    if (!task) throw new Refused('not_found')
    const people = await tx
      .select({ email: projectMembers.email, name: memberLooks.name })
      .from(taskAssignees)
      .innerJoin(
        projectMembers,
        and(
          eq(projectMembers.userId, taskAssignees.userId),
          eq(projectMembers.projectId, task.projectId)
        )
      )
      .leftJoin(userSettings, settingsOfMember)
      .where(eq(taskAssignees.taskId, task.id))
      .orderBy(asc(projectMembers.email))
    return {
      key,
      title: task.title,
      status: task.status,
      done: task.category === 'completed',
      assignees: people.map(person => ({
        displayName: person.name ?? person.email
      })),
      dueDate: task.dueDate
    }
  })
}
