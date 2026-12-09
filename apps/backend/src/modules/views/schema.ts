import { sql } from 'drizzle-orm'
import {
  boolean,
  index,
  jsonb,
  pgEnum,
  pgTable,
  text,
  uuid
} from 'drizzle-orm/pg-core'
import {
  currentUser,
  id,
  organizationId,
  ownRows,
  tenantPolicy,
  timestamptz
} from '../../infra/db.ts'

export const savedFilters = pgTable.withRLS(
  'saved_filters',
  {
    id: id(),
    organizationId: organizationId(),
    userId: uuid('user_id').notNull(),
    name: text().notNull(),
    criteria: jsonb().notNull(),
    favorite: boolean().notNull().default(false),
    createdAt: timestamptz('created_at').notNull().defaultNow()
  },
  table => [
    index().on(table.userId),
    tenantPolicy(table.organizationId, sql`${table.userId} = ${currentUser}`),
    // No board cascades to saved filters, so the erase of an organization
    // reaches every person's through this flag; the tenant policy still keeps
    // it to that organization.
    ownRows(
      table.userId,
      sql`current_setting('app.erasing_organization', true) = 'on'`
    )
  ]
)

export const calendarFeedScope = pgEnum('calendar_feed_scope', [
  'assigned',
  'mine'
])

// The calendar feed is gone and nothing serves this table. It is dropped in
// the release after the one that removed the feed, whose replicas still read
// it during a rolling update; until then the account handlers keep erasing it.
export const calendarFeeds = pgTable('calendar_feeds', {
  userId: uuid('user_id').primaryKey(),
  organizationId: organizationId(),
  email: text().notNull(),
  tokenHash: text('token_hash').notNull().unique(),
  scope: calendarFeedScope().notNull().default('assigned'),
  createdAt: timestamptz('created_at').notNull().defaultNow()
})
