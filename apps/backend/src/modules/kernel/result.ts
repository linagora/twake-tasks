import { inTenant, type Db, type Tx } from '../../infra/db.ts'
import type { Identity } from '../auth/index.ts'

export type Refusal =
  | 'not_found'
  | 'forbidden'
  | 'archived'
  | 'invalid_section'
  | 'stale_neighbours'
  | 'section_not_empty'
  | 'invalid_assignee'
  | 'stale_version'
  | 'invalid_parent'
  | 'too_deep'
  | 'invalid_label'
  | 'invalid_dates'
  | 'invalid_reminder'
  | 'too_many_mentions'
  | 'too_many_reminders'
  | 'too_many_invites'
  | 'too_many_filters'
  | 'label_taken'
  | 'section_name_taken'
  | 'last_admin'
  | 'key_prefix_taken'
  | 'same_board'
  | 'invalid_template'
  | 'invalid_link'
  | 'link_cycle'
  | 'no_done_section'
  | 'field_name_taken'
  | 'too_many_fields'
  | 'invalid_field_value'
export type Result<T> = { ok: true; value: T } | { ok: false; error: Refusal }

export async function under<K extends string, T>(
  key: K,
  pending: Promise<Result<T>>
): Promise<Result<Record<K, T>>> {
  const result = await pending
  return result.ok
    ? { ok: true, value: { [key]: result.value } as Record<K, T> }
    : result
}

// Thrown, not returned, so the transaction rolls back whatever ran before it.
export class Refused extends Error {
  readonly refusal: Refusal

  constructor(refusal: Refusal) {
    super(refusal)
    this.refusal = refusal
  }
}

export async function writeOrRefuse<T>(
  db: Db,
  identity: Identity,
  work: (tx: Tx) => Promise<T>
): Promise<Result<T>> {
  try {
    return { ok: true, value: await inTenant(db, identity, work) }
  } catch (error) {
    if (error instanceof Refused) return { ok: false, error: error.refusal }
    throw error
  }
}
