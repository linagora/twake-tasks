# Configuration

## Backend

Read from the environment, and from `apps/backend/.env` in development. The backend refuses to start on a missing or invalid value. Defaults are in parentheses.

Required:

- `DATABASE_URL`: a `postgres://` URL, with a role that is not a superuser.
- `RABBITMQ_URL`: an `amqp://` or `amqps://` URL. Its `heartbeat` query parameter (`10`) is the AMQP heartbeat in seconds; see [dependencies](dependencies.md#rabbitmq).
- `APP_URL`: the public URL of the frontend, used in the links of the emails.
- `OIDC_ISSUER`: the SSO's `https://` URL.
- `OIDC_CLIENT_SECRET`: the secret of the backend's client.

SSO:

- `OIDC_CLIENT_ID` (`twaketasks-backend`): the backend's confidential client.
- `OIDC_AUDIENCE` (`twaketasks`): the audience access tokens must carry.

Search:

- `SEARCH_MIN_LENGTH` (`2`): the fewest characters `GET /api/search?q=` searches for, after trimming. A shorter query finds no task, without touching the database. Give the frontend's `SEARCH_MIN_LENGTH` the same value.

Search from another app, such as TwakeSpace's Ctrl+K, which calls `GET /api/search?q=` from the browser with the user's own token:

- `OIDC_SEARCH_AUDIENCES` (empty): other audiences, comma separated, whose tokens `GET /api/search` and `GET /api/boards/:boardId/task` also take, such as `twakespace` or the client of Twake Chat. Every other route still takes `OIDC_AUDIENCE` alone.
- `SEARCH_ALLOWED_ORIGINS` (empty): bare origins, comma separated, such as `https://space.example.com`, allowed to call `GET /api/search` across origins. No other route allows any.
- `TASK_ALLOWED_ORIGINS` (empty): bare origins, comma separated, such as `https://chat.example.com`, allowed to call `GET /api/boards/:boardId/task` across origins, which Twake Chat reads to show a card for a pasted task link. The call takes a user token of `OIDC_AUDIENCE` or of `OIDC_SEARCH_AUDIENCES`. No other route allows any.

Space mode:

- `SPACE_INTEGRATION` (`false`). See [modes](modes.md#space-mode).
- `LDAP_REST_URL`, `LDAP_REST_SECRET`: required when `SPACE_INTEGRATION=true`.
- `LDAP_REST_SERVICE_ID` (`twake-tasks`): the service id the requests are signed as.

Common contacts:

- `COMMON_CONTACTS` (`false`): with `true`, the share dialog suggests the admin's contacts from the [contacts search](dependencies.md#contacts-search) first. See [ADR 058](https://github.com/linagora/twake-adr/blob/2df19710902a0e31332c662d001a9806c8463e7a/adrs/adr-058.md).
- `CONTACTS_SEARCH_URL`, `CONTACTS_SEARCH_SECRET`: required when `COMMON_CONTACTS=true`. The URL of the calendar side service's contacts API port, such as `http://tcalendar-side-service:81`, and the Tasks entry of its `common.contact.api.secrets`.

Email:

- `SMTP_URL`: an `smtp://` or `smtps://` URL. Without it, nothing is emailed.
- `MAIL_FROM` (`Twake Project <tasks@twake.app>`).
- `SMTP_TIMEOUT_SECONDS` (`60`): how long a mail waits on the SMTP server to connect, greet or answer before the send fails and its job is retried. The backend refuses to start unless `JOBS_LEASE_SECONDS` is at least 5 times this value.
- `RATE_LIMIT_NOTIFICATION_EMAILS` (`10` in `600`): notification emails one person gets in a window. Past that, their notifications stay in the app, and one digest email, sent once the window ends, says how many more there are. Reminders are always emailed and not counted. `0` turns it off.

Jobs (reminders, emails, purges), run by every replica:

- `JOBS_CONCURRENCY` (`1`): jobs of each kind each replica runs at once. Each kind drains on its own, so a backlog of one kind never holds up another. A running job holds a database connection, so keep the total over every kind well under `DATABASE_POOL_MAX`.
- `JOBS_EMAIL_CONCURRENCY` (`2`): the same for the notification, digest and invitation emails, which hold no connection while the mail is sent.
- `JOBS_LEASE_SECONDS` (`600`): a job sends its mail after its transaction commits. Until it is done, no other replica runs it for this long. A replica that stops mid-send leaves the job to run again once the lease ends, so that mail may go out twice.

Retention, applied once a day by the `retention` job (see [data lifecycle](data-lifecycle.md)):

- `RETENTION_PROCESSED_EVENTS_DAYS` (`30`): how long the id of a consumed event is kept, so a redelivery of it is ignored. Keep it longer than any redelivery.
- `RETENTION_READ_NOTIFICATIONS_DAYS` (`180`): how long a notification is kept once it is read.
- `RETENTION_REVOKED_SESSIONS_DAYS` (`90`): how long a back-channel logout keeps its session refused. Keep it at least as long as the SSO's longest session or refresh token lifetime, or a token of that session is accepted again once its revocation is gone.

RabbitMQ:

- `RABBITMQ_CONCURRENCY` (`5`): how many events each replica handles at once. Each holds a database connection, so keep it well under `DATABASE_POOL_MAX`.

RabbitMQ names, when the broker's differ:

- `RABBITMQ_SPACE_EXCHANGE` (`space`)
- `RABBITMQ_B2B_EXCHANGE` (`b2b`)
- `RABBITMQ_AUTH_EXCHANGE` (`auth`)
- `RABBITMQ_SETTINGS_EXCHANGE` (`settings`)
- `RABBITMQ_ACTIVITY_EXCHANGE` (`activity`)
- `RABBITMQ_QUEUE` (`twake-tasks`), whose dead letter queue is `<queue>.dlq`
- `RABBITMQ_OLD_QUEUE` (`platform.all.twake-tasks`), the queue of older versions, drained at start (see [events](events.md#the-queue)). The backend refuses to start when it equals `RABBITMQ_QUEUE`.
- `RABBITMQ_DEAD_LETTER_EXCHANGE` (`twake-tasks.dlx`)
- `RABBITMQ_LIVE_EXCHANGE` (`twake-tasks.live`), for [live updates](events.md#live-updates) between replicas

Database:

- `DATABASE_POOL_MAX` (`20`): how many connections each replica keeps at most for requests, events and jobs. Each replica also keeps one more connection, which answers `/health/ready`, so a busy pool never fails the probe.
- `DATABASE_STATEMENT_TIMEOUT_MS` (`5000`): how long a statement of a request may run before Postgres cancels it. The request then gets 503. Jobs, RabbitMQ events and migrations have no such limit. `0` turns it off.
- `DATABASE_CONNECT_TIMEOUT_MS` (`3000`): how long a connection to Postgres may take to open, and how long a request may wait for one, including behind a busy pool. The request then gets 503, so it answers fast while Postgres is down. Jobs and RabbitMQ events wait behind a busy pool as long as it takes, but each connection the pool opens for them still gives up after this timeout. The pool ignores `PGCONNECT_TIMEOUT` and a `connect_timeout` in `DATABASE_URL`. Migrations still read them.
- `MIGRATE_ON_START` (`true`): whether each replica migrates the database before it serves. Set it to `false` when the migrate command runs before the replicas (see [deployment](deployment.md#migrations)).
- `DATABASE_MIGRATION_URL` (`DATABASE_URL`): the `postgres://` URL migrations run through, with the role that owns the tables (see [dependencies](dependencies.md#postgresql)). Each migration grants the role of `DATABASE_URL` the right to read and write every table, and nothing more. It must reach Postgres directly, not through a pooler in transaction mode, since the migration lock belongs to the session.

The migrate command, `node dist/migrate.js`, reads only `DATABASE_MIGRATION_URL` and `DATABASE_URL`.

Server:

- `HTTP_HOST` (`0.0.0.0`), `HTTP_PORT` (`8080`).
- `HTTP_TRUSTED_PROXY_HOPS` (`0`): how many proxies in front of the backend add the address they got the request from to `X-Forwarded-For`. The backend trusts that many hops when it reads the caller's address. Set it to the exact length of each environment's ingress chain: `2` fits the chart, the ingress then the frontend's nginx. Too low groups every caller under the proxy's address. Too high lets a caller pick its own, and every per-address rate limit with it. Above `0`, the backend logs the count it trusts as a warning at start, to check against the ingress.
- `LOG_LEVEL` (`info`): `fatal`, `error`, `warn`, `info`, `debug` or `trace`.
- `METRICS_ENABLED` (`true`): whether the backend serves Prometheus metrics on `GET /metrics`, on `HTTP_PORT`. The path is outside `/api`, so the frontend's nginx never proxies it: scrape the backend directly. `false` removes the route and the metrics; the scheduler still reads its backlog to log late jobs.
  - `events_parked`, `jobs_due` and `outbox_pending` are read from the database, so every replica reports the same global value: aggregate them with `max()`, not `sum()`.
- `SENTRY_DSN`, `SENTRY_ENVIRONMENT`: the backend's own error reporting. See [error reporting](error-reporting.md).

Rate limits:

- `REDIS_URL`: a `redis://` or `rediss://` URL. The replicas share their rate limit counters there. Without it, each replica counts in memory, so a budget then holds per replica. While Redis is unreachable, the limits let every request through and the backend logs a warning.
- A request past a limit gets 429 with `Retry-After`, in seconds.
- Every limit takes `0` to turn it off, for example on a large office behind one address.

A budget is two variables: `<NAME>_MAX` requests in a window of `<NAME>_WINDOW_SECONDS`. Each window starts at its first request.

Per user, once the token is checked. A user is counted across all their tokens, tabs and organizations. Each request draws on `RATE_LIMIT_USER_REQUESTS`, and on the budgets of its route:

- `RATE_LIMIT_USER_REQUESTS` (`600` in `60`): every request.
- `RATE_LIMIT_USER_WRITES` (`120` in `60`): every `POST`, `PUT`, `PATCH` and `DELETE`.
- `RATE_LIMIT_TASK_CREATES` (`60` in `60`): new, duplicated and imported tasks and subtasks, an import counting once.
- `RATE_LIMIT_COMMENTS` (`30` in `60`): new comments.
- `RATE_LIMIT_REACTIONS` (`60` in `60`): reactions added or removed.
- `RATE_LIMIT_REMINDERS` (`30` in `60`): new reminders.
- `RATE_LIMIT_LABEL_EDITS` (`30` in `60`): labels created or changed.
- `RATE_LIMIT_BOARD_CREATES` (`20` in `3600`): new boards.
- `RATE_LIMIT_INVITES` (`30` in `3600`) and `RATE_LIMIT_INVITES_DAILY` (`100` in `86400`): invitations sent. The emails also keep their own limit of 20 an hour per inviter.
- `RATE_LIMIT_SEARCH` (`60` in `60`): `GET /api/search` from Tasks.
- `RATE_LIMIT_OTHER_APP_SEARCH` (`30` in `60`): `GET /api/search` with a token of `OIDC_SEARCH_AUDIENCES`, in place of `RATE_LIMIT_SEARCH`.
- `RATE_LIMIT_PEOPLE_SEARCH` (`60` in `60`): people suggested when sharing a board.
- `RATE_LIMIT_HEAVY_READS` (`120` in `60`): a board, my tasks, the agenda, a saved filter's tasks, a task's history and comments, a board's archive and trash, together.
- `RATE_LIMIT_STREAM_CONNECTS` (`30` in `60`): live board streams opened.
- `RATE_LIMIT_OPEN_STREAMS` (`10`): live board streams a user keeps open at once on each replica. Each open tab of a board holds one.

Caps, refused with the error named (not a 429, as waiting does not help):

- `RATE_LIMIT_MENTIONS_PER_COMMENT` (`20`): different people one comment mentions. Past that, the comment is refused with 400 `too_many_mentions`.
- `RATE_LIMIT_PENDING_REMINDERS` (`100`): reminders a user has waiting in an organization. A reminder at a fixed time stops counting once it fires, one before the due date keeps counting until it or its task is deleted. Past that, a new one is refused with 409 `too_many_reminders`.
- `RATE_LIMIT_PENDING_INVITES` (`200`): invites a project has waiting to be accepted. Changing the role of a pending invite does not count. Past that, a new one is refused with 409 `too_many_invites`.
- `RATE_LIMIT_SAVED_FILTERS` (`100`): saved filters a user keeps in an organization. Past that, a new one is refused with 409 `too_many_filters`.

Per address, before a user is known:

- `RATE_LIMIT_REFUSED_TOKENS` (`30` in `60`): tokens the SSO refuses. Past that, the address gets 429 until the window ends, except for tokens already checked.
- `RATE_LIMIT_TOKEN_CHECKS_PER_ADDRESS` (`5`): tokens of one address being checked at once. Past that, the address gets 429.
- `RATE_LIMIT_LOGOUT_REFUSALS` (`60` in `60`): logout tokens that `POST /api/auth/backchannel-logout` refuses.

Per replica:

- `RATE_LIMIT_TOKEN_CHECKS` (`50`): tokens checked with the SSO at once. Past that, the backend answers 503.
- `RATE_LIMIT_REFUSED_TOKEN_CACHE_SECONDS` (`60`) and `RATE_LIMIT_REFUSED_TOKEN_CACHE_SIZE` (`10000`): how long, and how many, refused tokens are remembered, so they are refused again without asking the SSO.

## Frontend

The image writes `/.env.js` and the security headers from the container's environment at start. In development, write `apps/frontend/public/.env.js` yourself (see [development](development.md)). A value must hold on one line.

SSO, all required (the app refuses to start without them):

- `SSO_BASE_URL`: the SSO's URL.
- `SSO_CLIENT_ID`: the browser's client, `twaketasks`.
- `SSO_SCOPE`: `openid email profile`, plus `workplaceFqdn` for the [platform top bar](modes.md#platform-top-bar).
- `SSO_REDIRECT_URI`: `<frontend URL>/auth/callback`.
- `SSO_POST_LOGOUT_REDIRECT`: where to land after signing out.

Backend:

- `API_UPSTREAM`: the backend's bare origin (`http://backend:8080`), which `/api/` is proxied to. Without it, `/api/` answers 404. nginx ignores the search domains of `resolv.conf`, so in Kubernetes give the service's full name.
- `NGINX_WORKER_CONNECTIONS` (`4096`): connections each nginx worker holds at once. A live board stream holds two, one from the browser and one to the backend, for as long as its tab stays open. nginx raises its open file limit to twice this.

Security headers. The image builds the Content Security Policy itself, adding the origins of `SSO_BASE_URL` and `SENTRY_DSN`. These add to it:

- `TWAKE_SPACE_ORIGIN`: the TwakeSpace origins the embedded view talks to, space separated, such as `https://space.example.com`.
- `CSP_FRAME_ANCESTORS`: the hosts allowed to frame the [embedded pages](modes.md#embedded-in-twakespace), such as TwakeSpace.
- `CSP_INTENT_FRAME_ANCESTORS`: the hosts allowed to frame the [intents page](modes.md#cozy-stack-intents), `/intents`, such as Twake Chat. Unset, any host may (`*`), and the page refuses those the intent does not allow. Set, only these and the frontend itself.
- `CSP_IMG_SRC`: the hosts people's pictures come from, on Twake Workplace.
- `CSP_CONNECT_SRC`, `CSP_FRAME_SRC`: any other source.
- `PERMISSIONS_POLICY`: replaces the default policy, which turns off the accelerometer, geolocation, gyroscope, magnetometer, payment and USB.

Sources are space separated, and must not hold double quotes, backslashes, dollar signs, semicolons or commas.

Search:

- `SEARCH_MIN_LENGTH` (`2`): the fewest characters the search screen searches for. Give it the backend's `SEARCH_MIN_LENGTH`.

Error reporting: `SENTRY_DSN`, `SENTRY_ENVIRONMENT`, `SENTRY_FEEDBACK_ENABLED`. See [error reporting](error-reporting.md).

Cozy-stack intents: no setting turns the [intents page](modes.md#cozy-stack-intents) on. It calls the stack of each workplace, so it needs `workplaceFqdn` in `SSO_SCOPE` and the workplace origins in `CSP_CONNECT_SRC`.

Twake Drive:

- `DRIVE_PICKER_ENABLED=true` adds a Drive button to the toolbar of the task description and of comments. It opens the Twake Drive file picker and inserts a public, read-only sharing link for each file or folder picked. Off by default. It needs `workplaceFqdn` in `SSO_SCOPE` and the workplace origins in `CSP_CONNECT_SRC`, like the platform top bar.
- The picker is a frame served by the Drive app of each workplace (with flat subdomains, `alice.twake.app` serves it on `alice-drive.twake.app`): add those origins to `CSP_FRAME_SRC`, for example `https://*.twake.app`.
