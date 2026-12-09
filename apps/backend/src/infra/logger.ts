import { DrizzleQueryError } from 'drizzle-orm'
import { stdSerializers, type SerializedError } from 'pino'

// Through the causes and the errors an error holds, as pino logs them all.
function failedQueries(
  error: unknown,
  found: DrizzleQueryError[] = [],
  seen = new Set<Error>()
) {
  if (!(error instanceof Error) || seen.has(error)) return found
  seen.add(error)
  if (error instanceof DrizzleQueryError) found.push(error)
  const held: unknown[] = [
    error.cause,
    (error as { errors?: unknown }).errors,
    ...(Object.values(error) as unknown[])
  ]
  for (const inner of held.flat()) failedQueries(inner, found, seen)
  return found
}

// A failed query's message ends with its parameters, which hold what people
// wrote and the tokens of their links: a log line keeps the SQL only.
export function withoutParams(text: string, error: unknown) {
  return failedQueries(error).reduce(
    // A function, since `$&` in a replacement string brings the match back.
    (kept, failed) =>
      kept.replaceAll(failed.message, () => `Failed query: ${failed.query}`),
    text
  )
}

const isLogged = (value: unknown): value is SerializedError =>
  typeof value === 'object' &&
  value !== null &&
  (value as { raw?: unknown }).raw instanceof Error

function strip(logged: SerializedError, error: unknown) {
  logged.message = withoutParams(logged.message, error)
  logged.stack = withoutParams(logged.stack, error)
  Reflect.deleteProperty(logged, 'params')
  for (const inner of (Object.values(logged) as unknown[]).flat()) {
    if (isLogged(inner)) strip(inner, error)
  }
}

export function loggedError(error: unknown) {
  const logged = stdSerializers.err(error as Error)
  // What was thrown is not always an error: pino hands it back as it is.
  if (!isLogged(logged)) return logged
  strip(logged, error)
  return logged
}
