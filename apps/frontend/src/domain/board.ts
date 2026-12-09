import type {
  ColumnAggregate,
  CustomField,
  FieldDisplays,
  FieldValue
} from '@/domain/fields'

export const ROLES = ['viewer', 'editor', 'admin'] as const
export type Role = (typeof ROLES)[number]

export type SectionCategory =
  'backlog' | 'unstarted' | 'started' | 'completed' | 'canceled'

export type Priority = 1 | 2 | 3 | 4

/**
 * A project holds boards and gives them their members, labels and key
 * prefixes. A personal project is never shared; a managed one takes its
 * members from an integration, such as a space.
 */
export interface ProjectSummary {
  id: string
  name: string
  personal: boolean
  managed: boolean
}

export interface BoardSummary {
  id: string
  name: string
  keyPrefix: string
  project: ProjectSummary
  inbox: boolean
  role: Role
  archived: boolean
  /** Offered to start new boards from, by whoever sees it. */
  boardTemplate: boolean
  favorite: boolean
  openTasks: number
  /** Top-level tasks completed, out of `totalTasks`, the ones not canceled. */
  doneTasks: number
  totalTasks: number
  /** Open top-level tasks due before today. */
  lateTasks: number
  /** Open top-level tasks assigned to the person. */
  myOpenTasks: number
  endDate: string | null
  /** When the person joined the board's project. */
  joinedAt: string
  /** Who invited the person: null on their own boards and a space's. */
  sharedBy: { name: string | null; email: string } | null
  /**
   * The first three members of its project by email, the ones a card draws,
   * out of `memberCount`. The board itself lists them all.
   */
  members: Person[]
  memberCount: number
  /** One emoji shown in place of its initials. */
  icon: string | null
  background: BoardBackground
  backgroundImage: string | null
  /** A plain color instead of a picture, in six hex digits. */
  backgroundColor: string | null
}

/** A board in the Bin, which its project's admins can restore. */
export type BinnedBoard = Pick<
  BoardSummary,
  | 'id'
  | 'name'
  | 'project'
  | 'icon'
  | 'background'
  | 'backgroundImage'
  | 'backgroundColor'
> & { deletedAt: string }

export interface Section {
  id: string
  name: string
  category: SectionCategory
}

export interface Person {
  userId: string
  email: string
  /** Null until the person signs in to Tasks. */
  name: string | null
  /** The picture from the person's Twake Workplace settings, if any. */
  avatar?: string | null
}

/** Someone to share with: a contact with no Tasks account has no userId. */
export type Suggestion = Omit<Person, 'userId'> & { userId: string | null }

export interface Task {
  id: string
  key: string
  sectionId: string | null
  parentId: string | null
  title: string
  priority: Priority | null
  /** Days spent and estimated, at most two decimals. */
  spent: number | null
  estimate: number | null
  /** When the work is planned to begin, never after the due date. */
  startDate: string | null
  dueDate: string | null
  /** `HH:MM`, the same wall clock time everywhere unless `dueZone` is set. */
  dueTime: string | null
  dueZone: string | null
  deadline: string | null
  duration: Duration | null
  recurrence: Recurrence | null
  /** The template the task was made from, null once it is deleted. */
  template: { id: string; title: string } | null
  completedAt: string | null
  canceledAt: string | null
  assignees: Person[]
  labels: Label[]
  commentCount: number
  /** The values of the custom fields of its board, by field id. */
  fieldValues: Record<string, FieldValue>
  /** The open tasks blocking it, null for one the person cannot open. */
  blockers: ({ key: string; title: string } | null)[]
  /** Its place in its board's order, as the board's read gives it. */
  position?: string
}

/**
 * What a new task can start with. A project's template serves every board of
 * the project. A task made from a template cannot repeat.
 */
export interface Template {
  id: string
  projectId: string
  title: string
  /** Markdown */
  description: string
  priority: Priority | null
  labelIds: string[]
  assigneeIds: string[]
  schedule: Schedule | null
}

/** Weekdays run from 1, Monday, to 7, Sunday. */
export type ScheduleRule =
  | { kind: 'daily'; every: number }
  | { kind: 'weekly'; every: number; weekdays: number[] }
  | { kind: 'monthly'; every: number; day: number | 'last' }
  | { kind: 'yearly'; month: number; day: number }

/**
 * Counted from the day of the run: `after` days, months or quarters later.
 * Without a `time` (HH:mm, in the schedule's zone), the task is due all day.
 */
export type DueRule =
  | { kind: 'days'; after: number; time: string | null }
  | {
      kind: 'monthDay'
      after: number
      day: number | 'last'
      time: string | null
    }
  | { kind: 'quarterEnd'; after: number; time: string | null }

/**
 * When a template makes its task by itself, on `boardId`. With `previous`
 * set to overwrite, a run cancels the open tasks of earlier runs.
 */
export interface ScheduleSettings {
  boardId: string
  rule: ScheduleRule
  /** HH:mm, in `zone`. */
  time: string
  zone: string
  workingDays: boolean
  endsOn: string | null
  paused: boolean
  due: DueRule | null
  previous: 'keep' | 'overwrite'
}

/**
 * `pausedBy` is why it stopped by itself: its author can no longer add
 * tasks, or its board is gone. Without a next run, an unpaused one ended.
 */
export interface Schedule extends ScheduleSettings {
  pausedBy: 'author' | 'board' | null
  nextRunAt: string | null
}

export interface Duration {
  amount: number
  unit: 'minutes' | 'days'
}

/** Completing a recurring task moves its due date instead of closing it. */
export interface Recurrence {
  every: number
  unit: 'days' | 'weeks' | 'months' | 'years'
  fromCompletion: boolean
}

export interface Label {
  id: string
  name: string
  /** `#RRGGBB`, or null for the colour computed from the name */
  color: string | null
}

// Format characters go, except the joiners and tags that change what renders.
const emojiJoiner = String.raw`(?<=[\p{Extended_Pictographic}\p{Emoji_Modifier}\u{FE0F}])\u{200D}(?=\p{Extended_Pictographic})`
const scriptJoiner = String.raw`(?<=[\p{L}\p{M}])(?<![\p{sc=Latin}\p{sc=Inherited}])[\u{200C}\u{200D}](?=[\p{L}\p{M}])`
const flagTag = String.raw`\u{1F3F4}[\u{E0020}-\u{E007E}]*\u{E007F}?`
const invisible = new RegExp(
  String.raw`(${emojiJoiner}|${scriptJoiner}|${flagTag})|\p{Cf}`,
  'gu'
)

/** The name as the server stores it, so names that render alike compare equal. */
export function labelName(text: string): string {
  return text
    .normalize('NFKC')
    .replace(invisible, (_, kept: string | undefined) => kept ?? '')
    .normalize('NFKC')
    .replace(/\s+/g, ' ')
    .trim()
}

export const dueBeforeStart = (
  startDate: string | null | undefined,
  dueDate: string | null | undefined
): boolean => Boolean(startDate && dueDate && dueDate < startDate)

export const deadlineBeforeDue = (
  dueDate: string | null | undefined,
  deadline: string | null | undefined
): boolean => Boolean(dueDate && deadline && deadline < dueDate)

export const MAX_TASK_DEPTH = 4

export const isAdmin = (role: Role): role is 'admin' => role === 'admin'

/** Whether removing this member, or lowering their role, leaves no admin. */
export const isLastAdmin = (
  member: { role: Role },
  members: readonly { role: Role }[]
): boolean =>
  isAdmin(member.role) &&
  members.filter(each => isAdmin(each.role)).length === 1

/** Whether this user may change the project's templates. */
export const editsProject = (project: { role: Role }): boolean =>
  project.role !== 'viewer'

/** Whether this user may add, change and move the board's tasks. */
export const isEditable = (
  board: Pick<BoardSummary, 'role' | 'archived'>
): boolean => board.role !== 'viewer' && !board.archived

/** Whether this user may change the board's sections and default layout. */
export const isManageable = (
  board: Pick<BoardSummary, 'role' | 'archived'>
): boolean => board.role === 'admin' && !board.archived

export const isRenamable = (
  board: Pick<BoardSummary, 'role' | 'archived' | 'inbox'>
): boolean => isManageable(board) && !board.inbox

/** Whether this user may archive the board, or unarchive it. */
export const isArchivable = (
  board: Pick<BoardSummary, 'role' | 'inbox'>
): boolean => board.role === 'admin' && !board.inbox

export type NotShareable = 'personal' | 'managed' | 'archived' | 'notAdmin'

export const whyNotShareable = (
  board: Pick<BoardSummary, 'role' | 'archived' | 'project'>
): NotShareable | null =>
  board.project.personal
    ? 'personal'
    : board.project.managed
      ? 'managed'
      : board.archived
        ? 'archived'
        : board.role !== 'admin'
          ? 'notAdmin'
          : null

/** Whether this user may see and change who the board is shared with. */
export const isShareable = (
  board: Pick<BoardSummary, 'role' | 'archived' | 'project'>
): boolean => whyNotShareable(board) === null

/** Whether this user may move a board into the project. */
export const takesBoards = (project: {
  role: Role
  personal: boolean
}): boolean => project.role !== 'viewer' && !project.personal

/**
 * The pictures shipped with the app, under `/backgrounds/`: the wallpapers of
 * Twake Workplace's Home, in its order.
 */
export const BACKGROUNDS = [
  'orbitalblue',
  'earlymorning',
  'eclipse',
  'dawn',
  'stellarburst',
  'stripes'
] as const

export type Background = (typeof BACKGROUNDS)[number]

/**
 * A shipped picture, one an admin sent (`custom`, whose id is
 * `backgroundImage`), or null for the default.
 */
export type BoardBackground = Background | 'custom' | null

/** Whether the board has a cover picked for it. */
export const hasOwnCover = (
  board: Pick<BoardSummary, 'background' | 'backgroundColor'>
): boolean => board.background !== null || board.backgroundColor !== null

export const LAYOUTS = [
  'board',
  'list',
  'gantt',
  'calendar',
  'progress'
] as const

export type Layout = (typeof LAYOUTS)[number]

export interface Board {
  id: string
  name: string
  keyPrefix: string
  project: ProjectSummary
  inbox: boolean
  archived: boolean
  boardTemplate: boolean
  version: number
  role: Role
  layout: Layout
  defaultLayout: Layout
  /** One emoji shown in place of its initials. */
  icon: string | null
  background: BoardBackground
  backgroundImage: string | null
  /** A plain color instead of a picture, in six hex digits. */
  backgroundColor: string | null
  /** The day it is meant to be done by, as YYYY-MM-DD. */
  endDate: string | null
  members: Person[]
  /** The emails invited to it, members once they sign in. Admins only. */
  invited: string[]
  labels: Label[]
  /** How the board shows the built-in fields of its tasks. */
  fields: FieldDisplays
  columnAggregate: ColumnAggregate
  /** The number field the column heads sum, with `columnAggregate` `field`. */
  columnAggregateField: string | null
  customFields: CustomField[]
  sections: Section[]
  tasks: Task[]
}

/**
 * A board's own fields, its tasks changed since a version, and the ids of the
 * tasks changed since that it no longer shows.
 */
export type BoardChanges = Board & { removed: string[] }

const byPlace = (a: Task, b: Task): number =>
  a.position === b.position
    ? a.id < b.id
      ? -1
      : 1
    : (a.position ?? '') < (b.position ?? '')
      ? -1
      : 1

const sameIds = <T>(a: T[], b: T[], id: (item: T) => string): boolean =>
  a.length === b.length && a.map(id).sort().join() === b.map(id).sort().join()

/**
 * The board read again from what changed since its version: its own fields
 * from `changes`, the changed tasks in their place, the removed ones dropped.
 * Undefined when only a whole read can tell: the keys of its tasks change
 * with its prefix, a member or label that comes back shows again on tasks
 * unchanged, and a task without its place cannot be placed.
 */
export function withChanges(
  board: Board,
  changes: BoardChanges
): Board | undefined {
  const { removed, ...fields } = changes
  if (
    fields.keyPrefix !== board.keyPrefix ||
    !sameIds(fields.members, board.members, member => member.userId) ||
    !sameIds(fields.labels, board.labels, label => label.id) ||
    board.tasks.some(task => task.position === undefined) ||
    fields.tasks.some(task => task.position === undefined)
  ) {
    return undefined
  }
  const changed = new Set([...removed, ...fields.tasks.map(task => task.id)])
  // A renamed member or label shows renamed on the tasks unchanged too.
  const people = new Map(fields.members.map(member => [member.userId, member]))
  const named = new Map(fields.labels.map(label => [label.id, label]))
  const renamed =
    JSON.stringify(fields.members) !== JSON.stringify(board.members) ||
    JSON.stringify(fields.labels) !== JSON.stringify(board.labels)
  // Nothing changed: the same tasks, which the views need not render again.
  if (changed.size === 0 && !renamed) return { ...fields, tasks: board.tasks }
  const kept = board.tasks
    .filter(task => !changed.has(task.id))
    .map(task =>
      renamed
        ? {
            ...task,
            assignees: task.assignees.map(
              person => people.get(person.userId) ?? person
            ),
            labels: task.labels.map(label => named.get(label.id) ?? label)
          }
        : task
    )
  return {
    ...fields,
    tasks: changed.size === 0 ? kept : [...kept, ...fields.tasks].sort(byPlace)
  }
}

/**
 * A task in a section is done by being in a completed section; a task
 * outside sections, once completed.
 */
export const isDone = (
  task: Pick<Task, 'sectionId' | 'completedAt'>,
  sections: readonly Pick<Section, 'id' | 'category'>[]
): boolean => {
  const section = sections.find(each => each.id === task.sectionId)
  return section ? section.category === 'completed' : task.completedAt !== null
}

/** Completed outside any section, so folded under its column. */
export const isFolded = (
  task: Pick<Task, 'sectionId' | 'completedAt'>,
  sections: readonly Pick<Section, 'id'>[]
): boolean =>
  task.completedAt !== null &&
  !sections.some(each => each.id === task.sectionId)
