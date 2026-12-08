import type { IntentServiceAPI } from 'cozy-interapp'

// The intent `CREATE com.twake.tasks`: another app of the Workplace
// frames `/intents?intent=<id>` to have a task created.

/** A task saved on the server. */
export interface SavedTask {
  boardId: string
  id: string
  key: string
  title: string
}

/** What the client of the intent gets; `cancel` gives it null instead. */
export interface IntentResult {
  id: string
  key: string
  title: string
  url: string
}

/**
 * The part of the library's service (`IntentServiceAPI` of cozy-interapp) the
 * page uses. It takes one answer (`terminate` with an `IntentResult`, `cancel` or `throw`) and
 * throws on a second one. `hideCross` hides the close button of the client:
 * the form has its own.
 */
export type IntentService = Pick<
  IntentServiceAPI,
  | 'getIntent'
  | 'getData'
  | 'cancel'
  | 'throw'
  | 'notifyReadyToUse'
  | 'hideCross'
> & { terminate: (result: IntentResult) => void }

/**
 * Whether the path is one of the intents page, its sign-in callback included.
 * Used by: the composition root (`index.tsx`, `App`).
 */
export const isIntentsPath = (pathname: string): boolean =>
  /^\/intents(\/|$)/.test(pathname)
