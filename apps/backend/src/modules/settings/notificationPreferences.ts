import type {
  NotificationKind,
  notificationPreferences as wire
} from '@twake-tasks/api-contract'
import { and, eq, inArray, or, sql } from 'drizzle-orm'
import type { z } from 'zod'
import type { Db, Tx } from '../../infra/db.ts'
import {
  notificationPreferences as preferences,
  unsubscribeTokens
} from './schema.ts'

// The same mapping as skip_muted_notification in the migrations.
export function notificationKind(
  reason: string,
  commented: boolean
): NotificationKind {
  switch (reason) {
    case 'assigned':
    case 'unassigned':
      return 'assigned'
    case 'mentioned':
      return 'mentioned'
    case 'reminder':
      return 'reminder'
    default:
      return commented ? 'comments' : 'changes'
  }
}

const shown = {
  mutedInApp: preferences.mutedInApp,
  mutedEmail: preferences.mutedEmail,
  emailFrequency: preferences.emailFrequency
}

type Preferences = z.infer<typeof wire>

const DEFAULTS: Preferences = {
  mutedInApp: [],
  mutedEmail: [],
  emailFrequency: 'instant'
}

export async function preferencesOf(
  db: Db | Tx,
  userId: string
): Promise<Preferences> {
  const [row] = await db
    .select(shown)
    .from(preferences)
    .where(eq(preferences.userId, userId))
  return row ?? DEFAULTS
}

// A kind off in the app is off by email too, whatever was kept for it. A kind
// turned back on gets new unsubscribe links, as does every kind for the links
// of emails sent before unsubscribeTokens.
export async function keepPreferences(
  db: Db,
  userId: string,
  kept: Preferences
): Promise<Preferences> {
  const value = {
    ...kept,
    mutedEmail: [...new Set([...kept.mutedEmail, ...kept.mutedInApp])]
  }
  return db.transaction(async tx => {
    const [before] = await tx
      .select(shown)
      .from(preferences)
      .where(eq(preferences.userId, userId))
      .for('update')
    const resubscribed: (NotificationKind | 'all')[] = [
      ...(before?.mutedEmail ?? []).filter(
        kind => !value.mutedEmail.includes(kind)
      ),
      ...(before?.emailFrequency === 'never' && value.emailFrequency !== 'never'
        ? (['all'] as const)
        : [])
    ]
    const [row] = await tx
      .insert(preferences)
      .values({ userId, ...value })
      .onConflictDoUpdate({
        target: preferences.userId,
        set: {
          ...value,
          ...(resubscribed.length > 0 && {
            unsubscribeToken: sql`gen_random_uuid()`
          })
        }
      })
      .returning(shown)
    if (resubscribed.length > 0) {
      await tx
        .delete(unsubscribeTokens)
        .where(
          and(
            eq(unsubscribeTokens.userId, userId),
            inArray(unsubscribeTokens.kind, resubscribed)
          )
        )
    }
    return row ?? value
  })
}

/** The person's token for the links of one kind of email, made on first use. */
export async function unsubscribeTokenOf(
  tx: Tx,
  userId: string,
  kind: NotificationKind | 'all'
): Promise<string> {
  const mine = and(
    eq(unsubscribeTokens.userId, userId),
    eq(unsubscribeTokens.kind, kind)
  )
  const [found] = await tx
    .select({ token: unsubscribeTokens.token })
    .from(unsubscribeTokens)
    .where(mine)
  if (found) return found.token
  await tx.insert(preferences).values({ userId }).onConflictDoNothing()
  await tx
    .insert(unsubscribeTokens)
    .values({ userId, kind })
    .onConflictDoNothing()
  const [row] = await tx
    .select({ token: unsubscribeTokens.token })
    .from(unsubscribeTokens)
    .where(mine)
  if (!row) throw new Error('unsubscribe token missing')
  return row.token
}

/** False when no email of that kind was sent with that token. */
export async function unsubscribe(
  db: Db,
  token: string,
  kind: NotificationKind | 'all'
): Promise<boolean> {
  const rows = await db
    .update(preferences)
    .set(
      kind === 'all'
        ? { emailFrequency: 'never' }
        : {
            mutedEmail: sql`array(select distinct unnest(array_append(${preferences.mutedEmail}, ${kind}::text)))`
          }
    )
    .where(
      or(
        inArray(
          preferences.userId,
          db
            .select({ userId: unsubscribeTokens.userId })
            .from(unsubscribeTokens)
            .where(
              and(
                eq(unsubscribeTokens.token, token),
                eq(unsubscribeTokens.kind, kind)
              )
            )
        ),
        eq(preferences.unsubscribeToken, token)
      )
    )
    .returning({ userId: preferences.userId })
  return rows.length > 0
}
