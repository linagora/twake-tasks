import type { NotificationKind } from '@twake-tasks/api-contract'
import {
  integer,
  pgEnum,
  pgTable,
  text,
  unique,
  uuid
} from 'drizzle-orm/pg-core'

export const theme = pgEnum('theme', ['light', 'dark', 'auto'])

export const emailFrequency = pgEnum('email_frequency', [
  'instant',
  'daily',
  'never'
])

// Each person's own, in every organization they belong to, and read by the
// email jobs and the notifications trigger across organizations, so outside
// row level security like the settings above. No row means every kind is on.
export const notificationPreferences = pgTable('notification_preferences', {
  userId: uuid('user_id').primaryKey(),
  mutedInApp: text('muted_in_app')
    .$type<NotificationKind>()
    .array()
    .notNull()
    .default([]),
  mutedEmail: text('muted_email')
    .$type<NotificationKind>()
    .array()
    .notNull()
    .default([]),
  emailFrequency: emailFrequency('email_frequency')
    .notNull()
    .default('instant'),
  // The token of the links of emails sent before unsubscribeTokens, which
  // stops any kind. New emails carry a token of unsubscribeTokens.
  unsubscribeToken: uuid('unsubscribe_token').notNull().unique().defaultRandom()
})

// Proves an unsubscribe link came from an email of that kind sent to this
// person. Dropped when the person turns that kind back on, so a link that
// leaked stops working.
export const unsubscribeTokens = pgTable(
  'unsubscribe_tokens',
  {
    token: uuid().primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => notificationPreferences.userId, {
        onDelete: 'cascade'
      }),
    kind: text().$type<NotificationKind | 'all'>().notNull()
  },
  table => [unique().on(table.userId, table.kind)]
)

// A person's Twake Workplace settings follow them across organizations, so
// they sit outside row level security, keyed by email as common settings is.
export const userSettings = pgTable('user_settings', {
  email: text().primaryKey(),
  version: integer().notNull(),
  language: text(),
  timezone: text(),
  theme: theme(),
  avatar: text(),
  name: text()
})
