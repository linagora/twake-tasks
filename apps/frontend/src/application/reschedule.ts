import type { TaskChanges } from '@/application/boards'
import type { Task } from '@/domain/board'

export const addDays = (day: string, amount: number): string => {
  const date = new Date(`${day}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + amount)
  return date.toISOString().slice(0, 10)
}

const daysBetween = (from: string, to: string): number =>
  (Date.parse(to) - Date.parse(from)) / 86_400_000

/**
 * Moving the due date to `day` keeps its time, and moves the start date and
 * the deadline along so the gaps between them stay. No day removes the due
 * date and its time.
 */
export function reschedule(
  task: Pick<Task, 'startDate' | 'dueDate' | 'deadline'>,
  day: string | null
): TaskChanges {
  if (day === null) return { dueDate: null, dueTime: null }
  if (task.dueDate === null) {
    // A start date after the new due date comes back to it.
    return task.startDate !== null && task.startDate > day
      ? { dueDate: day, startDate: day }
      : { dueDate: day }
  }
  const gap = daysBetween(task.dueDate, day)
  return {
    dueDate: day,
    ...(task.startDate !== null && { startDate: addDays(task.startDate, gap) }),
    ...(task.deadline !== null && { deadline: addDays(task.deadline, gap) })
  }
}
