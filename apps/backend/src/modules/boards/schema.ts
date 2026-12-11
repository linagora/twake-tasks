import type { DueRule, ScheduleRule } from '@twake-tasks/api-contract'
import { sql, type SQL } from 'drizzle-orm'
import {
  bigint,
  boolean,
  bytea,
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgPolicy,
  pgTable,
  primaryKey,
  smallint,
  text,
  time,
  unique,
  uniqueIndex,
  uuid,
  type AnyPgColumn
} from 'drizzle-orm/pg-core'
import {
  currentUser,
  id,
  organizationId,
  ownRows,
  sortKey,
  tenant,
  tenantPolicy,
  timestamptz
} from '../../infra/db.ts'

export const memberRole = pgEnum('member_role', ['viewer', 'editor', 'admin'])

export const sectionCategory = pgEnum('section_category', [
  'backlog',
  'unstarted',
  'started',
  'completed',
  'canceled'
])

export const durationUnit = pgEnum('duration_unit', ['minutes', 'days'])

export const recurrenceUnit = pgEnum('recurrence_unit', [
  'days',
  'weeks',
  'months',
  'years'
])

export const LAYOUTS = [
  'board',
  'list',
  'gantt',
  'calendar',
  'progress'
] as const

export const boardLayout = pgEnum('board_layout', LAYOUTS)

// The pictures the frontend ships, then the one an admin sent.
export const BACKGROUNDS = [
  'orbitalblue',
  'earlymorning',
  'dawn',
  'stellarburst',
  'eclipse',
  'stripes',
  'custom'
] as const

export const boardBackground = pgEnum('board_background', BACKGROUNDS)

export const FIELD_DISPLAYS = ['hidden', 'detail', 'card'] as const

export const fieldDisplay = pgEnum('field_display', FIELD_DISPLAYS)

export const COLUMN_AGGREGATES = [
  'count',
  'estimate',
  'spent',
  'field',
  'none'
] as const

export const columnAggregate = pgEnum('column_aggregate', COLUMN_AGGREGATES)

export const CUSTOM_FIELD_TYPES = [
  'checkbox',
  'date',
  'select',
  'multiselect',
  'number',
  'text',
  'percent',
  'url',
  'users',
  'task'
] as const

export const customFieldType = pgEnum('custom_field_type', CUSTOM_FIELD_TYPES)

export const projects = pgTable.withRLS(
  'projects',
  {
    id: id(),
    organizationId: organizationId(),
    name: text().notNull(),
    // Holds the person's Inbox, and is never shared.
    personal: boolean().notNull().default(false),
    // Its members come from an integration, such as a space, and are not edited here.
    managed: boolean().notNull().default(false),
    createdBy: uuid('created_by').notNull(),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    // A deleted project is out of reach until it is purged.
    deletedAt: timestamptz('deleted_at'),
    tenant: tenant()
  },
  table => [
    unique().on(table.tenant, table.id),
    // Row level security splits a person's projects by organization, B2C included.
    uniqueIndex('projects_one_personal_per_user')
      .on(sql`coalesce(${table.organizationId}, '')`, table.createdBy)
      .where(sql`${table.personal}`),
    check(
      'projects_personal_not_managed',
      sql`not (${table.personal} and ${table.managed})`
    ),
    tenantPolicy(
      table.organizationId,
      sql`${table.createdBy} = ${currentUser} or ${table.id} = any((select app_member_project_ids())::uuid[])`
    )
  ]
)

// The projects policy applies inside the subquery: a B2C row is visible when its project is.
export const visibleProject = (projectId: AnyPgColumn): SQL =>
  sql`exists (select 1 from ${projects} where ${projects.id} = ${projectId})`

export const projectMembers = pgTable.withRLS(
  'project_members',
  {
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    organizationId: organizationId(),
    userId: uuid('user_id').notNull(),
    email: text().notNull(),
    // From the person's last sign-in: null for someone who never signed in.
    name: text(),
    role: memberRole().notNull(),
    joinedAt: timestamptz('joined_at').notNull().defaultNow(),
    // Who invited the person: null for a project's creator or a managed project.
    invitedBy: uuid('invited_by'),
    tenant: tenant()
  },
  table => [
    primaryKey({ columns: [table.projectId, table.userId] }),
    index().on(table.userId),
    index().on(table.tenant),
    foreignKey({
      columns: [table.tenant, table.projectId],
      foreignColumns: [projects.tenant, projects.id]
    }),
    // The flag is on while app_member_project_ids reads this table (see its migration).
    tenantPolicy(
      table.organizationId,
      sql`current_setting('app.membership_lookup', true) = 'on' or ${visibleProject(table.projectId)}`
    )
  ]
)

// An invite waits for its email to sign in, then app_claim_invites turns it
// into a membership. The organization keeps it inside its tenant. Before a
// B2C invitee can see the project, their email lets them read and delete
// their invites, which the claim does, but never write one.
export const projectInvites = pgTable.withRLS(
  'project_invites',
  {
    id: id(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    organizationId: organizationId(),
    email: text().notNull(),
    role: memberRole().notNull(),
    invitedBy: uuid('invited_by').notNull(),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    tenant: tenant()
  },
  table => [
    unique().on(table.projectId, table.email),
    index().on(table.email),
    foreignKey({
      columns: [table.tenant, table.projectId],
      foreignColumns: [projects.tenant, projects.id]
    }),
    check(
      'project_invites_email_lower',
      sql`${table.email} = lower(${table.email})`
    ),
    tenantPolicy(
      table.organizationId,
      sql`${visibleProject(table.projectId)} or ${table.email} = lower(current_setting('app.user_email', true))`,
      visibleProject(table.projectId)
    )
  ]
)

export const boards = pgTable.withRLS(
  'boards',
  {
    id: id(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    organizationId: organizationId(),
    name: text().notNull(),
    keyPrefix: text('key_prefix').notNull(),
    taskCounter: integer('task_counter').notNull().default(0),
    version: bigint({ mode: 'number' }).notNull().default(0),
    createdBy: uuid('created_by').notNull(),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    archivedAt: timestamptz('archived_at'),
    // In the Bin: hidden from everyone until an admin restores it or deletes
    // it for good.
    deletedAt: timestamptz('deleted_at'),
    inbox: boolean().notNull().default(false),
    layout: boardLayout().notNull().default('board'),
    // Offered to start new boards from, by whoever sees it.
    boardTemplate: boolean('board_template').notNull().default(false),
    // Null for the default: white, or a space's picture on a space's board.
    background: boardBackground(),
    // One emoji shown in place of the board's initials.
    icon: text(),
    // A plain color instead of a picture, with `background` null.
    backgroundColor: text('background_color'),
    // The id of the picture an admin sent, in `board_covers`, with
    // `background` custom. A new one each time, which clients cache it by.
    backgroundImage: uuid('background_image'),
    // The day the board is meant to be done by.
    endDate: date('end_date', { mode: 'string' }),
    // The display an admin chose for each built-in field, by field: the
    // fields never chosen take their default.
    fieldDisplays: jsonb('field_displays')
      .$type<Partial<Record<string, (typeof FIELD_DISPLAYS)[number]>>>()
      .notNull()
      .default({}),
    columnAggregate: columnAggregate('column_aggregate')
      .notNull()
      .default('count'),
    // The number field of the board's own that `field` sums. Deleting the
    // field counts the tasks again.
    columnAggregateField: uuid('column_aggregate_field').references(
      (): AnyPgColumn => customFields.id,
      { onDelete: 'set null' }
    ),
    tenant: tenant()
  },
  table => [
    unique().on(table.tenant, table.id),
    unique().on(table.projectId, table.keyPrefix),
    // Every Inbox is INBOX, and B2C boards only differ in their project.
    uniqueIndex('boards_key_prefix_per_organization')
      .on(table.organizationId, table.keyPrefix)
      .where(sql`${table.organizationId} is not null and not ${table.inbox}`),
    index().on(table.projectId),
    // Deleting a custom field looks for the board summing it.
    index()
      .on(table.columnAggregateField)
      .where(sql`${table.columnAggregateField} is not null`),
    uniqueIndex('boards_one_inbox_per_project')
      .on(table.projectId)
      .where(sql`${table.inbox}`),
    foreignKey({
      columns: [table.tenant, table.projectId],
      foreignColumns: [projects.tenant, projects.id]
    }),
    check(
      'boards_key_prefix',
      sql`${table.keyPrefix} ~ '^[A-Z][A-Z0-9]{0,9}$'`
    ),
    tenantPolicy(table.organizationId, visibleProject(table.projectId))
  ]
)

// The boards policy applies inside the subquery: a B2C row is visible when its board is.
const visibleBoard = (boardId: AnyPgColumn): SQL =>
  sql`exists (select 1 from ${boards} where ${boards.id} = ${boardId})`

export const sections = pgTable.withRLS(
  'sections',
  {
    id: id(),
    boardId: uuid('board_id')
      .notNull()
      .references(() => boards.id, { onDelete: 'cascade' }),
    organizationId: organizationId(),
    name: text().notNull(),
    category: sectionCategory().notNull(),
    position: sortKey().notNull(),
    tenant: tenant()
  },
  table => [
    unique().on(table.boardId, table.id),
    unique().on(table.boardId, table.position),
    uniqueIndex('sections_board_id_lower_name_index').on(
      table.boardId,
      sql`lower(${table.name})`
    ),
    foreignKey({
      columns: [table.tenant, table.boardId],
      foreignColumns: [boards.tenant, boards.id]
    }),
    tenantPolicy(table.organizationId, visibleBoard(table.boardId))
  ]
)

export const tasks = pgTable.withRLS(
  'tasks',
  {
    id: id(),
    boardId: uuid('board_id')
      .notNull()
      .references(() => boards.id, { onDelete: 'cascade' }),
    sectionId: uuid('section_id'),
    parentId: uuid('parent_id'),
    organizationId: organizationId(),
    number: integer().notNull(),
    // Keys the task had on boards it was moved from, so search still finds it.
    previousKeys: text('previous_keys').array().notNull().default([]),
    title: text().notNull(),
    description: text().notNull().default(''),
    descriptionText: text('description_text').notNull().default(''),
    descriptionVersion: integer('description_version').notNull().default(0),
    priority: smallint(),
    // Days spent on the task and estimated for it.
    spent: numeric({ precision: 7, scale: 2, mode: 'number' }),
    estimate: numeric({ precision: 7, scale: 2, mode: 'number' }),
    // When the work is planned to begin, drawn as a bar's start on the Gantt.
    startDate: date('start_date', { mode: 'string' }),
    dueDate: date('due_date', { mode: 'string' }),
    dueTime: time('due_time', { precision: 0 }),
    // Without a zone, the time is the same wall clock time everywhere.
    dueZone: text('due_zone'),
    deadline: date({ mode: 'string' }),
    duration: integer(),
    durationUnit: durationUnit('duration_unit'),
    recurEvery: integer('recur_every'),
    recurUnit: recurrenceUnit('recur_unit'),
    // "every!" in quick add: the next date counts from the completion day.
    recurFromCompletion: boolean('recur_from_completion')
      .notNull()
      .default(false),
    templateId: uuid('template_id').references(() => taskTemplates.id, {
      onDelete: 'set null'
    }),
    // The run of the template's schedule that made the task.
    scheduledFor: timestamptz('scheduled_for'),
    position: sortKey().notNull(),
    createdBy: uuid('created_by').notNull(),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    completedAt: timestamptz('completed_at'),
    canceledAt: timestamptz('canceled_at'),
    archivedAt: timestamptz('archived_at'),
    deletedAt: timestamptz('deleted_at'),
    tenant: tenant()
  },
  table => [
    unique().on(table.tenant, table.id),
    unique().on(table.boardId, table.id),
    unique().on(table.boardId, table.number),
    // The boards list counts the tasks of each board from this index alone,
    // policy columns included, without reading the tasks.
    index('tasks_listed_counts')
      .on(table.boardId, table.organizationId, table.completedAt, table.dueDate)
      .where(
        sql`${table.parentId} is null and ${table.canceledAt} is null and ${table.archivedAt} is null and ${table.deletedAt} is null`
      ),
    // However many replicas run the schedule, each run makes one task.
    uniqueIndex('tasks_one_per_scheduled_run').on(
      table.templateId,
      table.scheduledFor
    ),
    // Tasks without a section share one order on the board, and sub-tasks one
    // order under their parent.
    unique()
      .on(table.boardId, table.parentId, table.sectionId, table.position)
      .nullsNotDistinct(),
    foreignKey({
      columns: [table.boardId, table.sectionId],
      foreignColumns: [sections.boardId, sections.id]
    }),
    foreignKey({
      columns: [table.boardId, table.parentId],
      foreignColumns: [table.boardId, table.id]
    }).onDelete('cascade'),
    check(
      'tasks_subtask_outside_sections',
      sql`${table.parentId} is null or ${table.sectionId} is null`
    ),
    foreignKey({
      columns: [table.tenant, table.boardId],
      foreignColumns: [boards.tenant, boards.id]
    }),
    check('tasks_priority', sql`${table.priority} between 1 and 4`),
    check(
      'tasks_time_tracking',
      sql`${table.spent} >= 0 and ${table.estimate} >= 0`
    ),
    check(
      'tasks_due_time_on_a_date',
      sql`${table.dueTime} is null or ${table.dueDate} is not null`
    ),
    check(
      'tasks_due_zone_on_a_time',
      sql`${table.dueZone} is null or ${table.dueTime} is not null`
    ),
    check(
      'tasks_duration',
      sql`(${table.duration} is null) = (${table.durationUnit} is null) and ${table.duration} > 0`
    ),
    check(
      'tasks_recurrence',
      sql`(${table.recurEvery} is null) = (${table.recurUnit} is null) and ${table.recurEvery} > 0`
    ),
    check(
      'tasks_recurrence_on_a_date',
      sql`${table.recurEvery} is null or ${table.dueDate} is not null`
    ),
    // A template brings the next task itself.
    check(
      'tasks_template_not_recurring',
      sql`${table.templateId} is null or ${table.recurEvery} is null`
    ),
    tenantPolicy(table.organizationId, visibleBoard(table.boardId))
  ]
)

export const taskAssignees = pgTable.withRLS(
  'task_assignees',
  {
    taskId: uuid('task_id')
      .notNull()
      .references(() => tasks.id, { onDelete: 'cascade' }),
    organizationId: organizationId(),
    userId: uuid('user_id').notNull(),
    tenant: tenant()
  },
  table => [
    primaryKey({ columns: [table.taskId, table.userId] }),
    foreignKey({
      columns: [table.tenant, table.taskId],
      foreignColumns: [tasks.tenant, tasks.id]
    }),
    tenantPolicy(
      table.organizationId,
      sql`exists (select 1 from ${tasks} where ${tasks.id} = ${table.taskId})`
    )
  ]
)

export const labels = pgTable.withRLS(
  'labels',
  {
    id: id(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    organizationId: organizationId(),
    name: text().notNull(),
    color: text(),
    tenant: tenant()
  },
  table => [
    unique().on(table.tenant, table.id),
    uniqueIndex('labels_project_id_lower_name_index').on(
      table.projectId,
      sql`lower(${table.name})`
    ),
    foreignKey({
      columns: [table.tenant, table.projectId],
      foreignColumns: [projects.tenant, projects.id]
    }),
    tenantPolicy(table.organizationId, visibleProject(table.projectId))
  ]
)

export const taskLabels = pgTable.withRLS(
  'task_labels',
  {
    taskId: uuid('task_id')
      .notNull()
      .references(() => tasks.id, { onDelete: 'cascade' }),
    labelId: uuid('label_id')
      .notNull()
      .references(() => labels.id, { onDelete: 'cascade' }),
    organizationId: organizationId(),
    tenant: tenant()
  },
  table => [
    primaryKey({ columns: [table.taskId, table.labelId] }),
    foreignKey({
      columns: [table.tenant, table.taskId],
      foreignColumns: [tasks.tenant, tasks.id]
    }),
    foreignKey({
      columns: [table.tenant, table.labelId],
      foreignColumns: [labels.tenant, labels.id]
    }),
    tenantPolicy(
      table.organizationId,
      sql`exists (select 1 from ${tasks} where ${tasks.id} = ${table.taskId})`
    )
  ]
)

// A field of the board's own, which each task of the board may fill.
export const customFields = pgTable.withRLS(
  'custom_fields',
  {
    id: id(),
    boardId: uuid('board_id')
      .notNull()
      .references(() => boards.id, { onDelete: 'cascade' }),
    organizationId: organizationId(),
    name: text().notNull(),
    type: customFieldType().notNull(),
    display: fieldDisplay().notNull().default('detail'),
    // What a number field's values count, shown after them.
    unit: text(),
    position: sortKey().notNull(),
    tenant: tenant()
  },
  table => [
    unique().on(table.tenant, table.id),
    unique().on(table.boardId, table.position),
    uniqueIndex('custom_fields_board_id_lower_name_index').on(
      table.boardId,
      sql`lower(${table.name})`
    ),
    foreignKey({
      columns: [table.tenant, table.boardId],
      foreignColumns: [boards.tenant, boards.id]
    }),
    tenantPolicy(table.organizationId, visibleBoard(table.boardId))
  ]
)

const visibleField = (fieldId: AnyPgColumn): SQL =>
  sql`exists (select 1 from ${customFields} where ${customFields.id} = ${fieldId})`

// The choices of a select or multiselect field, in their order.
export const customFieldOptions = pgTable.withRLS(
  'custom_field_options',
  {
    id: id(),
    fieldId: uuid('field_id')
      .notNull()
      .references(() => customFields.id, { onDelete: 'cascade' }),
    organizationId: organizationId(),
    name: text().notNull(),
    color: text(),
    position: sortKey().notNull(),
    tenant: tenant()
  },
  table => [
    unique().on(table.fieldId, table.id),
    unique().on(table.fieldId, table.position),
    uniqueIndex('custom_field_options_field_id_lower_name_index').on(
      table.fieldId,
      sql`lower(${table.name})`
    ),
    foreignKey({
      columns: [table.tenant, table.fieldId],
      foreignColumns: [customFields.tenant, customFields.id]
    }),
    tenantPolicy(table.organizationId, visibleField(table.fieldId))
  ]
)

// The value of a custom field on a task, in the column of the field's type,
// but for a multiselect, whose options are in `task_field_options`, and a
// people field, whose people are in `task_field_people`. A percent is a
// number, a link a text. Deleting an option deletes the values that chose it,
// and purging a task the values that named it.
export const taskFieldValues = pgTable.withRLS(
  'task_field_values',
  {
    taskId: uuid('task_id')
      .notNull()
      .references(() => tasks.id, { onDelete: 'cascade' }),
    fieldId: uuid('field_id')
      .notNull()
      .references(() => customFields.id, { onDelete: 'cascade' }),
    organizationId: organizationId(),
    checked: boolean(),
    day: date({ mode: 'string' }),
    optionId: uuid('option_id'),
    number: numeric({ precision: 11, scale: 2, mode: 'number' }),
    text: text(),
    linkedTaskId: uuid('linked_task_id'),
    tenant: tenant()
  },
  table => [
    primaryKey({ columns: [table.taskId, table.fieldId] }),
    index().on(table.fieldId),
    index()
      .on(table.linkedTaskId)
      .where(sql`${table.linkedTaskId} is not null`),
    foreignKey({
      columns: [table.tenant, table.linkedTaskId],
      foreignColumns: [tasks.tenant, tasks.id]
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.tenant, table.taskId],
      foreignColumns: [tasks.tenant, tasks.id]
    }),
    foreignKey({
      columns: [table.tenant, table.fieldId],
      foreignColumns: [customFields.tenant, customFields.id]
    }),
    foreignKey({
      columns: [table.fieldId, table.optionId],
      foreignColumns: [customFieldOptions.fieldId, customFieldOptions.id]
    }).onDelete('cascade'),
    check(
      'task_field_values_one_value',
      sql`num_nonnulls(${table.checked}, ${table.day}, ${table.optionId}, ${table.number}, ${table.text}, ${table.linkedTaskId}) = 1`
    ),
    tenantPolicy(
      table.organizationId,
      sql`exists (select 1 from ${tasks} where ${tasks.id} = ${table.taskId})`
    )
  ]
)

// The options a task picked in a multiselect field, a row each. Deleting an
// option takes it off the tasks.
export const taskFieldOptions = pgTable.withRLS(
  'task_field_options',
  {
    taskId: uuid('task_id')
      .notNull()
      .references(() => tasks.id, { onDelete: 'cascade' }),
    fieldId: uuid('field_id')
      .notNull()
      .references(() => customFields.id, { onDelete: 'cascade' }),
    optionId: uuid('option_id').notNull(),
    organizationId: organizationId(),
    tenant: tenant()
  },
  table => [
    primaryKey({ columns: [table.taskId, table.fieldId, table.optionId] }),
    index().on(table.fieldId, table.optionId),
    foreignKey({
      columns: [table.tenant, table.taskId],
      foreignColumns: [tasks.tenant, tasks.id]
    }),
    foreignKey({
      columns: [table.tenant, table.fieldId],
      foreignColumns: [customFields.tenant, customFields.id]
    }),
    foreignKey({
      columns: [table.fieldId, table.optionId],
      foreignColumns: [customFieldOptions.fieldId, customFieldOptions.id]
    }).onDelete('cascade'),
    tenantPolicy(
      table.organizationId,
      sql`exists (select 1 from ${tasks} where ${tasks.id} = ${table.taskId})`
    )
  ]
)

// The people a task holds in a people field, a row each, in their order. They
// need not be members of the board: their email and name are kept as they
// were when chosen. A person sees their own rows, so that erasing them
// reaches the tasks of projects they are not in.
export const taskFieldPeople = pgTable.withRLS(
  'task_field_people',
  {
    taskId: uuid('task_id')
      .notNull()
      .references(() => tasks.id, { onDelete: 'cascade' }),
    fieldId: uuid('field_id')
      .notNull()
      .references(() => customFields.id, { onDelete: 'cascade' }),
    userId: uuid('user_id').notNull(),
    email: text().notNull(),
    name: text(),
    position: smallint().notNull(),
    organizationId: organizationId(),
    tenant: tenant()
  },
  table => [
    primaryKey({ columns: [table.taskId, table.fieldId, table.userId] }),
    index().on(table.fieldId),
    index().on(table.userId),
    foreignKey({
      columns: [table.tenant, table.taskId],
      foreignColumns: [tasks.tenant, tasks.id]
    }),
    foreignKey({
      columns: [table.tenant, table.fieldId],
      foreignColumns: [customFields.tenant, customFields.id]
    }),
    tenantPolicy(
      table.organizationId,
      sql`exists (select 1 from ${tasks} where ${tasks.id} = ${table.taskId}) or ${table.userId} = ${currentUser}`,
      sql`exists (select 1 from ${tasks} where ${tasks.id} = ${table.taskId})`
    )
  ]
)

// A template belongs to a project, for every board of it.
export const taskTemplates = pgTable.withRLS(
  'task_templates',
  {
    id: id(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    organizationId: organizationId(),
    title: text().notNull(),
    description: text().notNull().default(''),
    priority: smallint(),
    createdBy: uuid('created_by').notNull(),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    tenant: tenant()
  },
  table => [
    unique().on(table.tenant, table.id),
    index().on(table.projectId),
    foreignKey({
      columns: [table.tenant, table.projectId],
      foreignColumns: [projects.tenant, projects.id]
    }),
    check('task_templates_priority', sql`${table.priority} between 1 and 4`),
    tenantPolicy(table.organizationId, visibleProject(table.projectId))
  ]
)

const visibleTemplate = (templateId: AnyPgColumn): SQL =>
  sql`exists (select 1 from ${taskTemplates} where ${taskTemplates.id} = ${templateId})`

export const taskTemplateLabels = pgTable.withRLS(
  'task_template_labels',
  {
    templateId: uuid('template_id')
      .notNull()
      .references(() => taskTemplates.id, { onDelete: 'cascade' }),
    labelId: uuid('label_id')
      .notNull()
      .references(() => labels.id, { onDelete: 'cascade' }),
    organizationId: organizationId(),
    tenant: tenant()
  },
  table => [
    primaryKey({ columns: [table.templateId, table.labelId] }),
    index().on(table.labelId),
    foreignKey({
      columns: [table.tenant, table.templateId],
      foreignColumns: [taskTemplates.tenant, taskTemplates.id]
    }),
    foreignKey({
      columns: [table.tenant, table.labelId],
      foreignColumns: [labels.tenant, labels.id]
    }),
    tenantPolicy(table.organizationId, visibleTemplate(table.templateId))
  ]
)

export const schedulePause = pgEnum('schedule_pause', ['author', 'board'])

export const schedulePrevious = pgEnum('schedule_previous', [
  'keep',
  'overwrite'
])

// When a template makes its task by itself. `next_run_at` is the run its job
// waits for, null while paused or once ended.
export const templateSchedules = pgTable.withRLS(
  'template_schedules',
  {
    templateId: uuid('template_id')
      .primaryKey()
      .references(() => taskTemplates.id, { onDelete: 'cascade' }),
    organizationId: organizationId(),
    boardId: uuid('board_id')
      .notNull()
      .references(() => boards.id, { onDelete: 'cascade' }),
    rule: jsonb().$type<ScheduleRule>().notNull(),
    time: time({ precision: 0 }).notNull(),
    zone: text().notNull(),
    workingDays: boolean('working_days').notNull(),
    due: jsonb().$type<DueRule>(),
    previous: schedulePrevious().notNull().default('keep'),
    // Where "every N" periods count from: the day the rule was last set.
    startsOn: date('starts_on', { mode: 'string' }).notNull(),
    endsOn: date('ends_on', { mode: 'string' }),
    paused: boolean().notNull().default(false),
    // Why the job paused it, null when someone did.
    pausedBy: schedulePause('paused_by'),
    nextRunAt: timestamptz('next_run_at'),
    tenant: tenant()
  },
  table => [
    index().on(table.boardId),
    foreignKey({
      columns: [table.tenant, table.templateId],
      foreignColumns: [taskTemplates.tenant, taskTemplates.id]
    }),
    foreignKey({
      columns: [table.tenant, table.boardId],
      foreignColumns: [boards.tenant, boards.id]
    }),
    check(
      'template_schedules_paused_waits',
      sql`not ${table.paused} or ${table.nextRunAt} is null`
    ),
    check(
      'template_schedules_paused_by',
      sql`${table.pausedBy} is null or ${table.paused}`
    ),
    tenantPolicy(table.organizationId, visibleTemplate(table.templateId))
  ]
)

export const taskTemplateAssignees = pgTable.withRLS(
  'task_template_assignees',
  {
    templateId: uuid('template_id')
      .notNull()
      .references(() => taskTemplates.id, { onDelete: 'cascade' }),
    organizationId: organizationId(),
    userId: uuid('user_id').notNull(),
    tenant: tenant()
  },
  table => [
    primaryKey({ columns: [table.templateId, table.userId] }),
    index().on(table.userId),
    foreignKey({
      columns: [table.tenant, table.templateId],
      foreignColumns: [taskTemplates.tenant, taskTemplates.id]
    }),
    tenantPolicy(table.organizationId, visibleTemplate(table.templateId))
  ]
)

export const comments = pgTable.withRLS(
  'comments',
  {
    id: id(),
    taskId: uuid('task_id')
      .notNull()
      .references(() => tasks.id, { onDelete: 'cascade' }),
    organizationId: organizationId(),
    authorId: uuid('author_id').notNull(),
    authorEmail: text('author_email').notNull(),
    // As named then, for once the task moves to a board the author is not on.
    authorName: text('author_name'),
    body: text().notNull(),
    // Null on the comments of releases that did not store it.
    bodyText: text('body_text'),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    // Null until the author first changes the body.
    editedAt: timestamptz('edited_at'),
    tenant: tenant()
  },
  table => [
    index().on(table.taskId, table.createdAt),
    unique().on(table.tenant, table.id),
    foreignKey({
      columns: [table.tenant, table.taskId],
      foreignColumns: [tasks.tenant, tasks.id]
    }),
    tenantPolicy(
      table.organizationId,
      sql`exists (select 1 from ${tasks} where ${tasks.id} = ${table.taskId})`
    )
  ]
)

// Written by triggers on tasks, task_assignees and task_labels.
export const taskHistory = pgTable.withRLS(
  'task_history',
  {
    id: id(),
    taskId: uuid('task_id')
      .notNull()
      .references(() => tasks.id, { onDelete: 'cascade' }),
    organizationId: organizationId(),
    actorId: uuid('actor_id'),
    actorEmail: text('actor_email').notNull(),
    // As named then, for once the task moves to a board the actor is not on.
    actorName: text('actor_name'),
    field: text().notNull(),
    from: jsonb(),
    to: jsonb(),
    // The section or label the entry points to, as named then: it may be
    // deleted, or belong to the board the task was moved away from.
    name: text(),
    at: timestamptz('at').notNull().defaultNow(),
    tenant: tenant()
  },
  table => [
    index().on(table.taskId, table.at),
    foreignKey({
      columns: [table.tenant, table.taskId],
      foreignColumns: [tasks.tenant, tasks.id]
    }),
    tenantPolicy(
      table.organizationId,
      sql`exists (select 1 from ${tasks} where ${tasks.id} = ${table.taskId})`
    )
  ]
)

export const boardFavorites = pgTable.withRLS(
  'board_favorites',
  {
    boardId: uuid('board_id')
      .notNull()
      .references(() => boards.id, { onDelete: 'cascade' }),
    organizationId: organizationId(),
    userId: uuid('user_id').notNull(),
    tenant: tenant()
  },
  table => [
    primaryKey({ columns: [table.userId, table.boardId] }),
    foreignKey({
      columns: [table.tenant, table.boardId],
      foreignColumns: [boards.tenant, boards.id]
    }),
    tenantPolicy(table.organizationId, visibleBoard(table.boardId)),
    ownRows(table.userId)
  ]
)

export const boardLayouts = pgTable.withRLS(
  'board_layouts',
  {
    boardId: uuid('board_id')
      .notNull()
      .references(() => boards.id, { onDelete: 'cascade' }),
    organizationId: organizationId(),
    userId: uuid('user_id').notNull(),
    layout: boardLayout().notNull(),
    tenant: tenant()
  },
  table => [
    primaryKey({ columns: [table.userId, table.boardId] }),
    foreignKey({
      columns: [table.tenant, table.boardId],
      foreignColumns: [boards.tenant, boards.id]
    }),
    tenantPolicy(table.organizationId, visibleBoard(table.boardId)),
    ownRows(table.userId)
  ]
)

// Apart from `boards`, so that reading a board does not read its picture.
export const boardCovers = pgTable.withRLS(
  'board_covers',
  {
    boardId: uuid('board_id')
      .primaryKey()
      .references(() => boards.id, { onDelete: 'cascade' }),
    organizationId: organizationId(),
    contentType: text('content_type').notNull(),
    content: bytea().notNull(),
    tenant: tenant()
  },
  table => [
    foreignKey({
      columns: [table.tenant, table.boardId],
      foreignColumns: [boards.tenant, boards.id]
    }),
    tenantPolicy(table.organizationId, visibleBoard(table.boardId))
  ]
)

const visibleTask = (taskId: AnyPgColumn): SQL =>
  sql`exists (select 1 from ${tasks} where ${tasks.id} = ${taskId})`

// Set while someone loses access, so their rows on those tasks can be deleted.
const revokingAccess = sql`current_setting('app.revoking_access', true) = 'on'`

const pruningRead = (readAt: AnyPgColumn) =>
  sql`current_setting('app.pruning', true) = 'on' and ${readAt} is not null`

// Either at a fixed moment, or some minutes before the due date. A due date
// without a time counts from nine in the morning, and a floating due time in
// the zone of whoever set the reminder.
export const taskReminders = pgTable.withRLS(
  'task_reminders',
  {
    id: id(),
    taskId: uuid('task_id')
      .notNull()
      .references(() => tasks.id, { onDelete: 'cascade' }),
    organizationId: organizationId(),
    userId: uuid('user_id').notNull(),
    email: text().notNull(),
    at: timestamptz('at'),
    beforeMinutes: integer('before_minutes'),
    zone: text(),
    tenant: tenant()
  },
  table => [
    index().on(table.taskId),
    foreignKey({
      columns: [table.tenant, table.taskId],
      foreignColumns: [tasks.tenant, tasks.id]
    }),
    check(
      'task_reminders_at_or_before',
      sql`(${table.at} is null) <> (${table.beforeMinutes} is null)
        and (${table.beforeMinutes} is null) = (${table.zone} is null)
        and ${table.beforeMinutes} >= 0`
    ),
    tenantPolicy(table.organizationId, visibleTask(table.taskId)),
    ownRows(table.userId, revokingAccess)
  ]
)

export const notifications = pgTable.withRLS(
  'notifications',
  {
    id: id(),
    taskId: uuid('task_id')
      .notNull()
      .references(() => tasks.id, { onDelete: 'cascade' }),
    organizationId: organizationId(),
    userId: uuid('user_id').notNull(),
    reason: text().notNull(),
    // What caused it, for the email: who, and the change or the comment.
    actorId: uuid('actor_id'),
    historyId: uuid('history_id').references(() => taskHistory.id, {
      onDelete: 'set null'
    }),
    commentId: uuid('comment_id').references(() => comments.id, {
      onDelete: 'set null'
    }),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    readAt: timestamptz('read_at'),
    tenant: tenant()
  },
  table => [
    index().on(table.userId, table.createdAt),
    index().on(table.historyId),
    index().on(table.commentId),
    uniqueIndex()
      .on(table.userId, table.taskId, table.reason)
      .where(sql`${table.readAt} is null`),
    index()
      .on(table.readAt)
      .where(sql`${table.readAt} is not null`),
    foreignKey({
      columns: [table.tenant, table.taskId],
      foreignColumns: [tasks.tenant, tasks.id]
    }),
    tenantPolicy(table.organizationId, visibleTask(table.taskId)),
    // Anyone who sees the task may notify someone of a change to it. Taking
    // someone's access away drops their notifications through the flag, which
    // a delete needs on select too. The retention job drops read ones in every
    // tenant through its own flag.
    ...(['select', 'delete'] as const).map(command =>
      pgPolicy(`retention_${command}`, {
        for: command,
        using: pruningRead(table.readAt)
      })
    ),
    ...(['select', 'update', 'delete'] as const).map(command =>
      pgPolicy(`own_${command}`, {
        as: 'restrictive',
        for: command,
        using:
          command === 'update'
            ? sql`${table.userId} = ${currentUser}`
            : sql`${table.userId} = ${currentUser} or ${revokingAccess} or ${pruningRead(table.readAt)}`
      })
    )
  ]
)

export const taskFollowers = pgTable.withRLS(
  'task_followers',
  {
    taskId: uuid('task_id')
      .notNull()
      .references(() => tasks.id, { onDelete: 'cascade' }),
    organizationId: organizationId(),
    userId: uuid('user_id').notNull(),
    tenant: tenant()
  },
  table => [
    primaryKey({ columns: [table.taskId, table.userId] }),
    foreignKey({
      columns: [table.tenant, table.taskId],
      foreignColumns: [tasks.tenant, tasks.id]
    }),
    tenantPolicy(table.organizationId, visibleTask(table.taskId))
  ]
)

// The blocking task holds up the blocked one until it is done. Both are in
// one tenant, and the link shows from either side.
export const taskLinks = pgTable.withRLS(
  'task_links',
  {
    blockingTaskId: uuid('blocking_task_id')
      .notNull()
      .references(() => tasks.id, { onDelete: 'cascade' }),
    blockedTaskId: uuid('blocked_task_id')
      .notNull()
      .references(() => tasks.id, { onDelete: 'cascade' }),
    organizationId: organizationId(),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    tenant: tenant()
  },
  table => [
    primaryKey({ columns: [table.blockingTaskId, table.blockedTaskId] }),
    index().on(table.blockedTaskId),
    foreignKey({
      columns: [table.tenant, table.blockingTaskId],
      foreignColumns: [tasks.tenant, tasks.id]
    }),
    foreignKey({
      columns: [table.tenant, table.blockedTaskId],
      foreignColumns: [tasks.tenant, tasks.id]
    }),
    check(
      'task_links_not_self',
      sql`${table.blockingTaskId} <> ${table.blockedTaskId}`
    ),
    // app.link_cycle_check is on while a new link is checked for a cycle,
    // which can run through links of tasks the person cannot see.
    tenantPolicy(
      table.organizationId,
      sql`${visibleTask(table.blockingTaskId)} or ${visibleTask(table.blockedTaskId)} or current_setting('app.link_cycle_check', true) = 'on'`,
      sql`${visibleTask(table.blockingTaskId)} and ${visibleTask(table.blockedTaskId)}`
    )
  ]
)

// The last version of each board at which one of its tasks changed in what the
// board shows, kept by triggers, so that a reader who has the board at a
// version reads only the tasks changed since. A task that left the board, or
// was purged, keeps its row: it tells the reader to drop it.
export const taskChanges = pgTable.withRLS(
  'task_changes',
  {
    boardId: uuid('board_id')
      .notNull()
      .references(() => boards.id, { onDelete: 'cascade' }),
    taskId: uuid('task_id').notNull(),
    organizationId: organizationId(),
    version: bigint({ mode: 'number' }).notNull(),
    // The transaction that made the change, whose board version may come after.
    tx: text().notNull(),
    tenant: tenant()
  },
  table => [
    primaryKey({ columns: [table.boardId, table.taskId] }),
    index().on(table.boardId, table.version),
    index().on(table.boardId, table.tx),
    tenantPolicy(table.organizationId, visibleBoard(table.boardId))
  ]
)
