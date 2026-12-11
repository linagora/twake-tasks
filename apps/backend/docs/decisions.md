# Decisions

Decisions taken on @twake-tasks/backend, oldest first. Append only: a decision that changes gets a new entry that replaces the old one and cites it. Entry format: the `twake-decisions` skill of [linagora/twake-guidelines](https://github.com/linagora/twake-guidelines/blob/main/skills/twake-decisions/SKILL.md).

Categories: UX, UI, Product, Architecture, Infra, Tech.

## 2026-11-24, [Architecture] A read checks access and answers in one transaction

- Decision: a GET board or project route, other than a stream, runs its access check and its handler in one transaction, and the stores reuse the role the check found; a write keeps a transaction for the check and one for the handler.
- Decided by: agent (issue [#825](https://github.com/linagora/twake-tasks/issues/825)), to be confirmed by Khaled Ferjani
- Why: a task panel opens with six small reads, and each paid for two transactions and the same access join twice.
- Scope: every board and project route; the revocation lookup per request is unchanged, since caching it is a product decision.

## 2026-11-24, [Tech] The statements every request runs are built once

- Decision: the board access check is written as SQL text, and the revoked session lookup is a Drizzle prepared statement. Other queries keep the query builder.
- Decided by: agent (issue [#833](https://github.com/linagora/twake-tasks/issues/833)), to be confirmed by Khaled Ferjani
- Why: in a profile, Drizzle building the same SQL took 18% of the main thread's busy time and 46% of its allocations.
- Scope: `roleOn`, the board route access check, `isRevoked`.

## 2026-11-24, [Tech] Large answers are serialized from their contract schema

- Decision: a route may declare its answer's contract schema; Fastify then compiles it into a serializer, which writes only the properties the contract declares. The large reads declare one; other routes keep `JSON.stringify`.
- Decided by: agent (issue [#864](https://github.com/linagora/twake-tasks/issues/864)), to be confirmed by Khaled Ferjani
- Why: in a profile under load, `JSON.stringify` of answers took 7.9% of the main thread, most of it on the whole board.
- Scope: `GET /boards/:boardId`, `/boards`, `/search`, `/my-tasks`, `/agenda`, `/notifications`.

## 2026-11-24, [Infra] Idle background work stays off the database

- Decision: the daily `retention` job deletes sent outbox events, not the relay on every run; the scheduler measures due jobs every 15 s instead of on each 5 s tick.
- Decided by: agent (issue [#832](https://github.com/linagora/twake-tasks/issues/832)), to be confirmed by Khaled Ferjani
- Why: an idle backend ran an outbox delete every 500 ms and a count per job kind every 5 s, a fixed database load whatever the traffic.
- Scope: the outbox relay, the `retention` job, the scheduler's `jobs_due` and `jobs_oldest_due_seconds` gauges and its "jobs are late" warning. Sent events may now stay up to two days.

## 2026-11-24, [Infra] A back-channel logout is kept for a set number of days

- Decision: the daily `retention` job deletes a revoked session `RETENTION_REVOKED_SESSIONS_DAYS` (default 90) after its logout. This replaces keeping every revocation for good (#805).
- Decided by: agent (issue [#848](https://github.com/linagora/twake-tasks/issues/848)), to be confirmed by Khaled Ferjani
- Why: kept for good, the table grows with every logout for as long as the product runs, and every authenticated request looks into it.
- Scope: `oidc_revoked_sessions`, the `retention` job.

## 2026-11-24, [Infra] The relay deletes the events it publishes

- Decision: the outbox relay deletes each event it publishes, in the transaction that read it, instead of marking it sent. The daily `retention` job still deletes the events a replica on the previous release marked sent. Replaces the outbox part of "Idle background work stays off the database".
- Decided by: agent (issue [#849](https://github.com/linagora/twake-tasks/issues/849)), to be confirmed by Khaled Ferjani
- Why: no code reads a sent event, yet keeping it a day held about half of the database growth per task created, and marking it sent wrote every event twice.
- Scope: the outbox relay and the `retention` job. The `sent_at` column and its index are dropped in a later release, once no release still writing them can serve.

## 2026-11-24, [Infra] A person keeps their 50 newest read notifications

- Decision: the daily `retention` job also deletes a person's read notifications past their 50 newest read ones, the number the list shows. The 180 day limit (`RETENTION_READ_NOTIFICATIONS_DAYS`) stays. Unread notifications are kept.
- Decided by: agent (issue [#847](https://github.com/linagora/twake-tasks/issues/847)), to be confirmed by Khaled Ferjani
- Why: `GET /notifications` returns the newest 50 and nothing else reads old read ones, yet they stayed 180 days, several hundred rows per active person.
- Scope: `notifications`, the `retention` job, `GET /notifications`. The ranking counts read ones on a project in the trash, which the list hides, so while it waits for its purge the list may show fewer than 50.

## 2026-11-24, [Product] A scheduled task's due date and its previous task

- Decision: a template's schedule may set when its task is due, as one of a fixed set of kinds counted from the day the run was planned for, in the schedule's zone: N days later, day D (or the last day) of that month or of N months later, or the last day of that quarter or of N quarters later, each with an optional time. With "overwrite", a run cancels the open tasks of earlier runs: it moves each to its board's canceled section, cancels it in place on a board without sections, and archives it on a board with sections but no canceled one. "Keep" is the default.
- Decided by: agent (issue [#761](https://github.com/linagora/twake-tasks/issues/761)), following the decisions posted on the issue, to be confirmed by Khaled Ferjani
- Why: a task appears when it is time to start on it, which is not tied to its deadline by a fixed offset (a report made on the 25th is due on the 5th of the next month), and some work only matters in its latest occurrence (a daily pass on open pull requests).
- Scope: `template_schedules.due` and `.previous`, the `template_schedule` job, the template dialog on Settings in the frontend. A missed run still makes one task, due from the run it was planned for, not from when it ran.

## 2026-11-24, [Architecture] The task panel opens with one details request

- Decision: `GET /boards/:boardId/tasks/:taskId/details` answers the description, comments, history, links, reminders and following of a task with one access check; the web app reads it when the panel opens, and each part reads again on its own route after a write or a board change. A failed details read fails every part of the panel at once.
- Decided by: [issue #837](https://github.com/linagora/twake-tasks/issues/837), agent (workflow wf_39bd7774-7d3), to be confirmed by Khaled Ferjani
- Why: each request pays the revocation lookup and an access check, and the panel sent five of them on opening, six with the History tab.
- Scope: backend task routes, the api-contract package, the frontend task panel queries.

## 2026-11-24, [Architecture] A request checks its session in its transaction

- Decision: every tenant transaction of a request looks its session up in `oidc_revoked_sessions` within the statement that opens it, and refuses a revoked one with 401. A board or project route, whose access check opens such a transaction before its handler, runs no lookup of its own; any other authenticated route still runs it before its handler. A logout is still seen by every replica on its next request. This replaces the revocation part of the scope of "A read checks access and answers in one transaction".
- Decided by: Khaled Ferjani (issue [#828](https://github.com/linagora/twake-tasks/issues/828)), who chose this over a per-replica cache of the lookup
- Why: the lookup ran on its own pooled connection on every request, the statement Postgres ran most often under load, although the identity behind it is cached for 60 s.
- Scope: `asTenant`, `requireIdentity`, the authenticator, which no longer reads revocations.

## 2026-11-24, [Tech] A board opens in two statements

- Decision: `getBoard` reads the board, the person's role, its sections, members, invites, labels and the person's layout in one statement, and its tasks with their assignees, labels, comment counts, template and blockers in a second one, through correlated subqueries aggregated with `json_agg`. The other task lists describe their tasks in one statement too. The postgres.js and Drizzle protocol settings stay as they are, prepared statements stay off.
- Decided by: agent (issue [#827](https://github.com/linagora/twake-tasks/issues/827)), to be confirmed by Khaled Ferjani
- Why: each statement costs two round trips to the server, and opening a board sent fifteen of them one after the other, the most frequent request of the app.
- Scope: `loadBoard`, `describeTasksOf`. Opening a board sends 8 socket writes instead of 30, BEGIN and COMMIT included.

## 2026-11-24, [Tech] A label or section name is refused past 16 times its maximum before it is folded

- Decision: `uniqueName(max)` refuses a raw name longer than `16 * max` UTF-16 units before any folding, and a printable ASCII name skips the folding. The maximum on the folded name is unchanged.
- Decided by: agent (issue [#850](https://github.com/linagora/twake-tasks/issues/850)), to be confirmed by Khaled Ferjani
- Why: the folding ran over the whole body, up to 1 MiB, so an 800 KB label name cost about 2 ms of the main thread before it was refused.
- Scope: label and section names. A name padded past the bound with invisible characters or spaces is now refused instead of cleaned.

## 2026-11-24, [Tech] A time zone is looked up in the fixed list of canonical names before a formatter is built

- Decision: `isTimeZone` accepts a name of `Intl.supportedValuesOf('timeZone')`, a set built once, and builds an `Intl.DateTimeFormat` only for a name outside it. The accepted names are unchanged, and nothing is cached per request.
- Decided by: agent (issue [#851](https://github.com/linagora/twake-tasks/issues/851)), to be confirmed by Khaled Ferjani
- Why: building the formatter was about 70% of the CPU of parsing a task edit with a zone.
- Scope: every body with a zone (task edits, reminders, templates, saved filters).

## 2026-12-06, [Tech] Request transactions run without JIT, and a list of tasks reads its extras once, keyed by task

- Decision: every tenant transaction sets `jit` to off in the statement that opens it. The extras of a list of tasks (assignees, labels, comment count, template, blockers) are each aggregated once by a subquery that depends on no row, into an object keyed by task id; the board reads them in its first statement, and its second statement reads the tasks alone. The board still opens in two statements, and its rows are described once the transaction committed. This replaces "correlated subqueries aggregated with `json_agg`" in "A board opens in two statements"; the rest of that decision holds.
- Decided by: agent (issue [#944](https://github.com/linagora/twake-tasks/issues/944)), to be confirmed by Khaled Ferjani
- Why: on a board of 12,500 tasks, the tasks statement took 2.9 s, of which 2.8 s compiling it with JIT, again on each run since statements are not prepared; without JIT the two statements take 75 ms instead of 144 ms. The aggregates are not joined to the tasks: where the planner expected one task on a board, as after an import, it ran a joined aggregate again for each task, and a board of 1,000 tasks did not open in 90 s.
- Scope: `asTenant`, `loadBoard` (now `readBoard` and `describeBoard`), `describeTasksOf`. Sending fewer tasks, such as the completed ones on demand, is a product decision left open.

## 2026-12-06, [Architecture] A board once read is read again from what changed since its version

- Decision: triggers keep, in `task_changes`, the board version at which each task of a board last changed in what the board shows: the task itself, its assignees, labels, comment count and links, and the tasks it blocks when it opens, completes or leaves, as well as the tasks of a template renamed. A blocked task on another board is stamped with that board's next version, without bumping or locking it (see "A write that bumps several boards locks them in id order first"): the write bumps only its own board, and the change would otherwise carry a version its readers already have. Its readers get it with that board's next version; one who reads that version in the moment between its bump and this write's commit misses it until a whole read. A change made before the board's version bump is stamped with the version the transaction ends at. `GET /boards/:boardId/changes?since=N` answers the board's own fields, its tasks changed after `N` with their position, and the ids of the changed tasks it no longer shows. The web app reads a board whole the first time, then from its changes on every refresh, after a write or a live version alike, and reads it whole again when its key prefix changes, a member or label comes or goes, or a task has no position. Board tasks carry their position, and the board orders them by position then id. A change made outside the task's tenant, such as a migration, is not tracked.
- Decided by: agent (issue [#945](https://github.com/linagora/twake-tasks/issues/945), and the board size issue of the load test), to be confirmed by Khaled Ferjani
- Why: every write and every live version read the whole board again, 2.7 MB on a board of 12,500 tasks, in each tab showing it: about 1,758 of the 4,035 board reads of the load test, and 28% of the Node thread in building and sending them.
- Scope: `task_changes`, its triggers, `readBoard`, the new route; on the frontend, `readBoard` in `ui/queries/boards.ts` for every board query, `withChanges` in the domain, `BoardsApi.getBoardChanges`. The tasks sent on a whole read are unchanged; sending fewer of them is still open.

## 2026-12-06, [Tech] The boards list counts its tasks from a partial index

- Decision: the partial index `tasks_listed_counts` on `(board_id, org_id, completed_at, due_date)`, over the tasks the boards list counts (top level, not canceled, archived or deleted), lets `taskCountsOf` count from the index alone, the tenant policy's column included. The counts stay exact and computed on each call; counters kept on the board were not chosen, since the late count depends on the person's day and would stay a count anyway.
- Decided by: agent (issue "GET /api/boards counts every task of every listed board", load test run 20261206-211442), to be confirmed by Khaled Ferjani
- Why: the list is polled every 60 s per open tab, and each call fetched from the heap every task of every board the person can open: 2,415 counts and 49.7 s of database time in a 5-minute hold, the 3rd statement by total time. On the 12,500-task board, the plan goes from a sequential scan to an index-only scan with no heap fetch.
- Scope: `tasks` indexes, `taskCountsOf`.

## 2026-12-07, [Tech] A board request reads its role with the statement that opens its transaction

- Decision: for a route on a board, the statement that opens the transaction of its access check reads the person's role on the board and whether its project is managed, next to the session's revocation, and the check uses it. A read shares that transaction with its handler, as before. The check reads the role again on its own only after claiming an invite, and the stores' own check of a write, in the handler's transaction, is unchanged. The select list sets the tenant settings before the role's lookup, which the policies of `boards`, `projects` and `project_members` then see.
- Decided by: agent (issue "every board request reads the person's role in a statement of its own", load test run 20261206-225736), to be confirmed by Khaled Ferjani
- Why: the role was a statement of its own on every board request, 22,093 in a 5-minute hold and the largest SQL total of the run (51.1 s), mostly round trips. It extends "A request checks its session in its transaction".
- Scope: `asTenant`, `inTenant`, `shareTransaction`, `registerRoutes`, `checkBoardAccess`.

## 2026-12-07, [Tech] A board's tasks are read with their instants as text

- Decision: the described task columns select `completedAt` and `canceledAt` as the ISO text `Date.toISOString` writes, in milliseconds and UTC, so a board read builds no `Date` per task for the serializer to format back.
- Decided by: agent (issue "GET /api/boards/:id builds and serializes every task of the board on the one Node thread", load test run 20261206-225736), to be confirmed by Khaled Ferjani
- Why: on a 12,500-task board, Drizzle's date decoding and the serializer's date formatting were about 2.5% of the Node thread.
- Scope: `describedColumns`, so the board read, its changes and the views.

## 2026-12-07, [Architecture] A write that bumps several boards locks them in id order first

- Decision: `lockBoards` takes the boards' row locks in id order before any bump; `bumpBoards` calls it for the boards it matches, and a write that bumps two boards one at a time (a move to another board, a link across two boards) calls it for both before the first bump.
- Decided by: agent (issue [#951](https://github.com/linagora/twake-tasks/issues/951)), to be confirmed by Khaled Ferjani
- Why: two moves between the same two boards in opposite directions locked them in opposite orders, deadlocked, and one answered 503 after a second.
- Scope: `transferTask`, `addLink`, `removeLink`, label changes and every `bumpBoards` caller.

## 2026-12-07, [Architecture] Task links of an organization are added one at a time

- Decision: adding a task link takes a transaction advisory lock on its organization (one shared lock for every B2C link) before any board lock, so the cycle check of one link sees the link committed before it.
- Decided by: agent (issue [#950](https://github.com/linagora/twake-tasks/issues/950)), to be confirmed by Khaled Ferjani
- Why: two links added together on two boards each passed the cycle check, and together made tasks block themselves.
- Scope: `addLink`. Link additions of one organization wait for each other, and so do all B2C ones, since a task or board moved to another project keeps its links; removals and other writes do not.

## 2026-12-07, [Architecture] A write that leaves a person's row waits for a removal in flight

- Decision: a write that does not bump the board but leaves a row for its author (follow, reminder) takes a share lock on the board row before its role check. A write that bumps the board and leaves such a row (comment, new, duplicated or imported task) checks the role again after its bump.
- Decided by: agent (issue [#949](https://github.com/linagora/twake-tasks/issues/949)), to be confirmed by Khaled Ferjani
- Why: a removal ends the person's access under the board lock, and a write that checked the role before that lock left a follow or a reminder in a project the person had left.
- Scope: `setFollowing`, `addReminder`, `addComment` and the other comment writes, `createTask`, `duplicateTask`, `importTasks`. A removal from a space is covered since it locks the boards before ending access ([#948](https://github.com/linagora/twake-tasks/issues/948)).

## 2026-12-07, [Architecture] A member removal locks the project's boards before ending the access

- Decision: removing people from a project, by hand or from a space event, bumps the project's boards before it deletes their assignments, follows, reminders and notifications and their membership.
- Decided by: agent (issue [#948](https://github.com/linagora/twake-tasks/issues/948)), to be confirmed by Khaled Ferjani
- Why: a space removal locked the boards last, so an assignment that read the members just before it committed after the cleanup and left a non-member assigned.
- Scope: `removeMembers` of the space events (`twake.space.member.removed`, `twake.space.synced`, the nightly reconciliation); `removeMember` of the sharing routes already did it.

## 2026-12-07, [Product] A reminder set before a due time already past is refused

- Decision: adding a reminder relative to the due date answers `invalid_reminder` when the time it would fire is not in the future, like a reminder at a set time in the past. It does not fire at once.
- Decided by: agent (issue [#959](https://github.com/linagora/twake-tasks/issues/959)), to be confirmed by Khaled Ferjani
- Why: such a reminder was saved without a word and waited for the due date to move, so it never fired on an overdue task.
- Scope: `addReminder`, and the new task dialog, which checks its reminders before it creates the task. A relative reminder whose time passes after it was set still waits for the next due date.

## 2026-12-07, [Tech] A label or section name keeps one space where it had a run of whitespace

- Decision: `uniqueName(max)` replaces every run of whitespace in a name with one space after the folding, ASCII names included, and the web app's `labelName` does the same. Names already stored are left as they are, as with the earlier foldings.
- Decided by: agent (issue [#960](https://github.com/linagora/twake-tasks/issues/960)), to be confirmed by Khaled Ferjani
- Why: HTML renders a run of whitespace as one space, so "To  do" passed the unique name check and showed as a second "To do".
- Scope: label and section names, from the web app and the API.

## 2026-12-07, [Architecture] A link locks the other task's board again when that task moved meanwhile

- Decision: `addLink` and `removeLink` read the other task's board, lock both boards in id order behind a savepoint, then read it again. When the task moved to another board meanwhile, they roll back to the savepoint, which releases those locks, and lock the two boards again. This completes "A write that bumps several boards locks them in id order first"; the advisory lock of "Task links of an organization are added one at a time" is still taken before.
- Decided by: agent (issue [#976](https://github.com/linagora/twake-tasks/issues/976)), to be confirmed by Khaled Ferjani
- Why: a move committed while the link waited for the task's old board, so the link bumped the new board last, out of id order, and deadlocked with a write that held that board.
- Scope: `addLink`, `removeLink`.

## 2026-12-07, [Architecture] The cycle check of a new link reads every link of the tenant

- Decision: `addLink` turns on the transaction setting `app.link_cycle_check` for its cycle check only, and the `task_links` policy lets a B2C link through while it is on, whoever can see its tasks. The tenant check of the policy stays.
- Decided by: agent (issue [#977](https://github.com/linagora/twake-tasks/issues/977)), to be confirmed by Khaled Ferjani
- Why: a B2C link is visible only to someone who sees one of its tasks, so a chain through a project the person is not in stopped the check, and the new link closed a cycle.
- Scope: the cycle check of `addLink`; listing and removing links keep the person's view.

## 2026-12-07, [Tech] A time zone is kept under the name Postgres knows for it

- Decision: a zone in a request resolves to its zone through ICU, and is kept under its current IANA name: an alias (`US/Pacific`) becomes its zone (`America/Los_Angeles`), and the old names ICU still lists (`Asia/Calcutta`) become the current ones (`Asia/Kolkata`) by a fixed table. A name that resolves to neither a listed zone, `UTC` nor `Etc/GMT±N` is refused with 400, offsets such as `+03:00` included. The zone of a person's settings, used by a schedule, goes through the same resolution. The web app shows no zone next to a time when the task's zone and the reader's resolve to the same one. This completes "A time zone is looked up in the fixed list of canonical names before a formatter is built".
- Decided by: agent (issue [#978](https://github.com/linagora/twake-tasks/issues/978)), to be confirmed by Khaled Ferjani
- Why: Postgres reads zones from Debian's tzdata, which holds no legacy links, so a name ICU accepts (`Asia/Calcutta`, the name Chrome gives in India) failed the statement with a 500, or was stored and failed the reminders and emails later. Postgres reads an offset's sign the other way, so `+03:00` ran three hours off in the other direction.
- Scope: every body or query with a zone (task edits, reminders, templates, saved filters, progress, agenda). Zones stored before this change keep their name.

## 2026-12-07, [Tech] A stored zone is renamed once by a migration, not on each read

- Decision: a migration gives every stored zone (`tasks.due_zone`, `task_reminders.zone`, `template_schedules.zone`, `user_settings.timezone`) the name a request gives it now, through a literal table of every zone ICU knows, in lower case, to the name `timeZoneName` returns for it. A zone it refuses, an offset such as `+03:00` included, becomes null, or `UTC` for a relative reminder and a template schedule, where a zone is required. The relative reminders of a task whose zone changed have their job's zone and time set again; a schedule's next run, already planned, keeps its time. The settings event consumer keeps a zone under the same name, or null. This replaces "Zones stored before this change keep their name" in "A time zone is kept under the name Postgres knows for it".
- Decided by: agent (issue [#982](https://github.com/linagora/twake-tasks/issues/982)), to be confirmed by Khaled Ferjani
- Why: Postgres reads stored zones in many statements (reminder times, the agenda, the daily email), so normalizing on read would touch each of them, while the stored names only come from requests and settings events, both now normalized. The table is generated from ICU's zone list because SQL cannot call ICU; a test checks each of its rows against `timeZoneName` and `pg_timezone_names`. `timeZoneName` maps `CST6CDT`, `EST5EDT`, `MST7MDT` and `PST8PDT` to the zone tzdata links them to, since an ICU on tzdata 2026 keeps them as zones of their own, which made the name depend on the Node release.
- Scope: the `stored_zone_names` migration, the `user.settings.updated` consumer, `timeZoneName` in the API contract; the schedule store no longer normalizes a zone it reads.

- Scope: `setFollowing`, `addReminder`, `addComment` and the other comment writes, `createTask`, `duplicateTask`, `importTasks`. A removal from a space is covered once it locks the boards before ending access ([#948](https://github.com/linagora/twake-tasks/issues/948)).

## 2026-12-07, [Architecture] Custom fields belong to a board, and their values follow a task by name

- Decision: `custom_fields`, `custom_field_options` and `task_field_values` belong to a board, not to its project as labels do. A value is stored in the column of its type (`checked`, `day`, `option_id`), and an option's values go with it. The display of built-in fields is a jsonb of the keys an admin chose, the defaults filled in on read. Spent and estimate are `numeric(7,2)` on `tasks`, logged in history like the priority. A task moved to another board keeps a value only when that board has a field of the same name, case ignored, and type, and for a select an option of the same name. Copying a board copies its fields; copying a board or duplicating a task keeps the estimate and the values but not the spent, since the copies start open again.
- Decided by: Benoit Tellier, for the board scope; agent for the rest, confirmed by Khaled Ferjani on 2026-12-08
- Why: each board chooses which fields its tasks show, so the fields are its own.
- Scope: `boards/fields.ts`, `boards/fieldCopies.ts`, `describe.ts`, copy, duplicate and transfer; the frontend's Manage dialog. Import, export, templates and the transfer preview ignore custom fields for now.

## 2026-12-07, [Architecture] A board without custom fields reads as fast as before them

- Decision: a task's answer leaves out `spent`, `estimate` and `fieldValues` when they are empty. The board statement only asks whether the board has custom fields; a board that has some reads its fields and their values in a third statement, one aggregated subquery over `task_field_values` and `task_field_options` (the options a multiple choice holds, one row each, so deleting an option takes it off the tasks by cascade). The read packs spent and estimate into one selected value, so a task row keeps 19 properties, past which V8 builds slower dictionary objects. The response schema of `fieldValues` is untyped, which fast-json-stringify serializes in half the time, byte for byte the same. The links of the `blockers` extra are read in a fenced subquery (`offset 0`). Deleting the number field the column heads sum sets them back to counting, in the same transaction.
- Decided by: agent, asked by Benoit Tellier to check the performance empirically; to be confirmed by Khaled Ferjani
- Why: on a 2,500-task board, the first version read the board 15% slower with no custom field at all (115 KB of empty values, planning of the field subqueries), 2x slower with 10 values per task. Measured after: 92.8 ms against 88.3 ms on main, 25.7 against 25.3 req/s at concurrency 10, within the noise. Without statistics, on a fresh database, the blockers extra planned a scan of the board per task (6.4 s, a 503); fenced, 35 ms.
- Scope: `describe.ts`, `store.ts`, `fields.ts`, `infra/route.ts`. A board with many values still costs about twice as much to read (3 MB for 2,500 tasks with 4 values each); reading values per field rather than per task, or lazily, is left open.

## 2026-12-08, [Infra] A 503 is counted by its cause, and a request's wait for a connection is measured

- Decision: `/metrics` adds `http_unavailable_total{cause}`, where `cause` is `pool_wait`, `connection`, `resources`, `conflict` or `statement_timeout`, and for request transactions `db_transaction_wait_seconds`, `db_transactions_refused_total{reason}` and the gauge `db_transactions_waiting`. A request that gave up waiting is a `pool_wait` when every pooled connection ran a transaction at that moment, and a `connection` otherwise, since then it waited on connecting. A transaction given up on stays in the waiting gauge until postgres.js runs or drops it, since it still holds its place in the pool's queue.
- Decided by: agent (issue [#946](https://github.com/linagora/twake-tasks/issues/946)), to be confirmed by Khaled Ferjani
- Why: a load run answered 5883 requests 503 and only the shape of the latencies told a pool wait from a statement timeout.
- Scope: `inTenant` and the HTTP error handler; jobs and events, which do not go through `inTenant`, are not measured.

## 2026-12-08, [Product] The list of saved filters counts the tasks each one finds

- Decision: each filter of `GET /filters` carries `count`, the tasks it finds as `GET /filters/:filterId/tasks` would list them. An optional `zone` query sets the today of a due or completion criterion, UTC without one. The counts of every filter are read in one statement, a `union all` of one count per filter.
- Decided by: agent (issue [#998](https://github.com/linagora/twake-tasks/issues/998), the designers' Figma file), to be confirmed by Khaled Ferjani
- Why: the design shows each saved filter's task count on its card; reading every filter's tasks for it would send all of them to the browser.
- Scope: `views/filters.ts`, `views/routes.ts`, `filtersResponse` and `filtersQuery` in the API contract. The route stays out of the heavy reads budget, as `GET /boards` with its late counts.

## 2026-12-08, [Product] Listed tasks count their sub-tasks, and My tasks returns the tasks completed lately

- Decision: a task of `/my-tasks`, `/agenda`, `/search` and a saved filter's tasks carries `subtasks: { done, total }`, counting its sub-tasks neither archived nor trashed, left out when it has none. `/my-tasks` returns the open tasks assigned to the person and those completed in the last 30 days, not the canceled ones.
- Decided by: agent (issue [#996](https://github.com/linagora/twake-tasks/issues/996)), applying the designers' Figma frames, to be confirmed by Khaled Ferjani
- Why: the lists show a sub-task count per row, and My tasks offers "Show completed" with the number of tasks it would add; 30 days bounds that list.
- Scope: `tasksOf` and `assignedTasks` in `views/store.ts`; the frontend decision of the same day.

## 2026-12-08, [Product] The boards list carries the end date and the open tasks assigned to the reader

- Decision: each board of `GET /boards` carries its `endDate` and `myOpenTasks`, its open top-level tasks, not canceled, assigned to the reader, counted as the other task counts.
- Decided by: agent (issue [#992](https://github.com/linagora/twake-tasks/issues/992), the designers' Figma file), to be confirmed by Khaled Ferjani
- Why: a board card shows its progress only against an end date, and a "N for you" chip.
- Scope: `listBoards` and `taskCountsOf` in `boards/store.ts`, `boardsResponse` in the API contract; the frontend decision of the same day.

## 2026-12-08, [Product] A deleted board waits in the Bin until an admin deletes it for good

- Decision: `DELETE /boards/:boardId` (an admin, not the Inbox) sets the board's `deleted_at`. The board then leaves every read: its members' access, the boards list, the task lists, search, notifications and their emails, templates. `GET /bin/boards` lists the deleted boards of the projects the reader administers; `POST /bin/boards/:boardId/restore` brings one back as it was, archived or not, with its tasks; `DELETE /bin/boards/:boardId` deletes it and its tasks for good. Nothing purges a deleted board on its own. The Bin routes declare `binned` access, which checks the role on a deleted board, and no other route reaches one.
- Decided by: Khaled Ferjani (issue [#999](https://github.com/linagora/twake-tasks/issues/999): board admins delete, no automatic purge); the routes and who sees the Bin by agent, to be confirmed by Khaled Ferjani
- Why: the archives page of the redesign deletes boards to the Bin, where they can be restored with their tasks.
- Scope: `boards/access.ts`, `asTenant`'s opening standing, `boards/store.ts`, the notification emails and digest, template runs; `binnedBoardsResponse` in the API contract. A cover picture is not served while its board is in the Bin. The frontend decision of the same day.

## 2026-12-08, [Product] A new board starts from a preset, and a board has an emoji icon

- Decision: `POST /boards` takes `preset`, one of `empty`, `kanban`, `sprint`, `launch`, whose sections the board starts with, named in the creator's language: none; To do, In progress, Done; Backlog, To do, In progress, Review, Done; Planning, Building, Ready, Launched. Without one it starts from `kanban`, as before; with `copyOf` the sections come from the copied board. A board carries `icon`, one emoji or null, set at creation and by an admin with `PUT /boards/:boardId/icon`, and listed by `GET /boards`.
- Decided by: agent (issue [#993](https://github.com/linagora/twake-tasks/issues/993), the designers' Figma file), to be confirmed by Khaled Ferjani
- Why: the create board dialog offers an icon and built-in starting points, shipped and kept with the app.
- Scope: `boards.icon`, `boards/presets.ts`, `createBoard` and `setIcon` in `boards/store.ts`; a board made for a Twake Space stays on `kanban`. Ready is a started section and Launched the completed one.

## 2026-12-08, [Tech] A write that bumps a board for a person checks their role in the same call

- Decision: `bumpBoardAs` (boards/access.ts) bumps the board, then checks the person's role again; duplicating a task, importing tasks and commenting use it. Creating a task keeps its own check, as its bump sits in `insertTask`, which the scheduler also calls without a person.
- Decided by: Khaled Ferjani (issue [#1004](https://github.com/linagora/twake-tasks/issues/1004))
- Why: the bump waits out a member removal in flight, and each write repeated the check after it by hand.
- Scope: the board, task and comment stores.

## 2026-12-08, [Product] Boards offer a Gantt layout

- Decision: `board_layout` gains `gantt`, placed before `calendar` (`ALTER TYPE ... ADD VALUE ... BEFORE`), as a personal pick and as a board's default. A task's bar reads the existing `due_date` and `deadline`; no column is added.
- Decided by: Benoit Tellier
- Why: see the frontend log, "A Gantt layout plans a roadmap from the board".
- Scope: the layout enum of the contract and the schema; a frontend older than this release receiving `gantt` is not expected, as both ship together.

## 2026-12-09, [Infra] CI runs on Linagora's runners

- Decision: every job of the repository's workflows runs on the `linagora` runners, not GitHub's `ubuntu-latest`. A reusable workflow from another repository keeps its own runners.
- Decided by: Khaled Ferjani in chat
- Why: GitHub's hosted runners are shared by the whole organization; when other repositories fill them, the checks and the release images wait in the queue.
- Scope: `.github/workflows`, both apps.

## 2026-12-09, [Infra] Closing a pull request cancels its runs

- Decision: when a pull request is merged or closed, the runs still queued or running on its last commit are cancelled, except those the closing itself starts.
- Decided by: Khaled Ferjani in chat
- Why: a merged pull request's checks kept the runners busy while the release images waited.
- Scope: `.github/workflows`; runs on `main` and on tags are not touched.

## 2026-12-09, [Infra] CI pulls Docker Hub images through Linagora's Harbor

- Decision: the jobs that pull Docker Hub images log in to `harbor.linagora.com` with the organization's `HARBOR_USERNAME` and `HARBOR_TOKEN` and pull through its `docker-hub-proxy` cache: image builds through a BuildKit mirror, the tests through the Testcontainers prefix, the compose stack and the smoke test through `HUB`. Without the secrets (a fork's pull request), they pull from Docker Hub.
- Decided by: Khaled Ferjani in chat
- Why: the `linagora` runners pull from Docker Hub anonymously and share one quota; once it runs out, Docker Hub refuses the pulls (429) and the checks and the release images fail.
- Scope: `.github/actions/docker-hub-proxy`, the workflows that build images or start containers, `docker-compose.yml`, `e2e/docker-compose.e2e.yml`, `apps/backend/docker/smoke-test.sh`; local runs, without `HUB`, still pull from Docker Hub.

## 2026-12-09, [Product] The calendar feed is removed

- Decision: Tasks no longer offers a calendar link. The `/calendar-feed` routes and `GET /api/calendar/:token.ics` are gone, with the Settings tab and the "Add to a calendar" button of My tasks. A link already added to a calendar answers 404. The `calendar_feeds` table stays for one release, erased with a person or an organization as before, and is dropped in the next one.
- Decided by: Khaled Ferjani in chat, after a security audit
- Why: the feed was the only route that answered a person's tasks without a session. Its rate limit counted per link, so requests with a new link each time were never limited, each one left a key in the shared Redis for an hour, and a valid link sat in that key in clear. The link also outlived a logout.
- Scope: the views module, the API contract, the web app's Settings and My tasks; this changes the tabs of the frontend decision "Settings show one tab at a time" to Notifications and Templates. Due dates in a calendar are left for a later design.

## 2026-12-09, [Infra] Image builds run without GitHub's build cache

- Decision: the image builds in CI start without a cache; they no longer read or write GitHub's Actions cache.
- Decided by: Khaled Ferjani in chat
- Why: on the `linagora` runners, restoring that cache was slower than building: the backend release spent 21 of its 41 minutes downloading one cached layer.
- Scope: `.github/workflows/reusable-image.yml`, both apps.

## 2026-12-09, [Infra] CI runs on GitHub's runners again

- Decision: every job runs on GitHub's `ubuntu-latest` again, and the image builds use GitHub's build cache again. This reverses "CI runs on Linagora's runners" and "Image builds run without GitHub's build cache". The Harbor pulls stay.
- Decided by: Khaled Ferjani in chat
- Why: the `linagora` pool is small; one pull request's seven jobs filled it, so releases queued behind our own checks, and on those runners a release took 30 to 41 minutes against 11 to 17 on GitHub's.
- Scope: `.github/workflows`, both apps.

## 2026-12-09, [Product] The pending invites a member sent go when they stop being an admin

- Decision: removing a member, or a member leaving, cancels the pending invites they sent to that project. So does a change of their role to editor or viewer, since only an admin invites. The invites other admins sent stay. An invite whose role an admin changes counts as sent by that admin from then on.
- Decided by: Khaled Ferjani in chat (security audit)
- Why: an admin could invite a second address of their own before being removed, then come back through it.
- Scope: `removeMember` and `setRole` of the sharing routes. Managed projects take no invites. Invites already pending from people who left before this change are kept.

## 2026-12-09, [Product] A deleted account's pending invites go with it

- Decision: deleting an account (`domain.user.deleted`, `user.deleted`) deletes the pending invites it sent, in the projects it still belongs to, before its memberships go.
- Decided by: Khaled Ferjani in chat (security audit)
- Why: the invites outlived the account, so a guest could still join on the word of a person who no longer exists.
- Scope: `forget` in `accounts.ts`. A deletion that names the person by email only and finds no membership leaves their invites, as it leaves the rest.

## 2026-12-09, [Architecture] A live stream checks its reader's access again before it sends a new version

- Decision: a board's live stream reads the board's version again, through the reader's membership, before it sends a new version, when its last read is older than 10 seconds. A reader who can no longer open the board (removed, board or project deleted, session revoked) gets the stream ended. Versions that arrive during that read wait for it, and only the newest is sent. A stream that receives no version reads nothing.
- Decided by: Khaled Ferjani in chat (security audit)
- Why: the stream checked access only when it opened, so a removed person kept learning when the board changed. A read per version would cost one query per open stream for every write to a busy board; reading at most once per stream every 10 seconds bounds that, and keeps the RabbitMQ live exchange as it is.
- Scope: `versionStreams` and the `/boards/:boardId/events` route, `liveBoards`. A removed reader may still get the versions of the next 10 seconds.

## 2026-12-09, [Tech] An import reads its descriptions before its transaction, within one budget

- Decision: `importTasks` reads the plain text of every description before it opens its transaction, so before it locks the board. All descriptions of one import share one budget of 1 s of parsing; a description past it keeps its markdown as its plain text, as one past its own 250 ms budget already did.
- Decided by: Khaled Ferjani in chat (security audit)
- Why: each description parsed for up to 250 ms inside the transaction that holds the board lock, so one import of 1,000 rows could hold the board and the event loop for minutes.
- Scope: `importTasks`, `plainTexts` in `tasks/markdown.ts`. Search reads the markdown of a description past the budget until it is edited.

## 2026-12-09, [Architecture] Task links are written one at a time per component of the link graph

- Decision: adding or removing a task link takes a transaction advisory lock on each component of the link graph its two tasks belong to, keyed by the smallest task id of the component. It reads the components over every link of the tenant, as the cycle check does, and reads them again once the locks are held, until it holds them all. When a component changed meanwhile, it releases its locks through a savepoint and takes them all again, so the locks are always taken in the order of their keys. It takes them after the board locks and after its checks, and takes no board lock after them. This replaces "Task links of an organization are added one at a time", and the part of "A link locks the other task's board again when that task moved meanwhile" that takes the advisory lock first.
- Decided by: Khaled Ferjani in chat (security audit)
- Why: the lock was keyed by the organization, so every B2C link shared one key, and it was taken before the board locks. A link waiting for a busy board held up every other B2C person's links until they timed out. Two links can only close a cycle together through tasks already linked to their ends, so they always share a component; a removal can split one, so it takes the lock too.
- Scope: `addLink`, `removeLink`. Links in unrelated components no longer wait for each other, in an organization or without one. A trashed task purged for good drops its links without the lock.

## 2026-12-09, [Infra] A release reuses main's check, and the frontend tests run in three parts

- Decision: a release tag skips the check when the push workflow on main passed on the same commit, and waits for that run when it is still going; without one, the release runs the check itself. The frontend check runs as three parallel jobs, each with a third of the test files (vitest `--shard`); `npm audit` and `knip` run in the first only.
- Decided by: Khaled Ferjani in chat
- Why: the check took most of a release (the frontend tests alone 7 minutes on GitHub's runners) and repeated what main had just run on the same commit.
- Scope: `.github/workflows`, `.github/actions/main-check-result`, the frontend `test` script (it reads `VITEST_SHARD`); a local `npm test` still runs every file.

## 2026-12-09, [Product] One import names at most 100 labels

- Decision: `POST /boards/:boardId/import` is refused with 400 when its rows name more than `IMPORT_LABEL_LIMIT` (100) different labels, case and runs of whitespace ignored. The web app counts them on the mapping step, says so and does not send the file.
- Decided by: Khaled Ferjani in chat (security audit)
- Why: an import created every label its rows named, up to 50 per row, outside the label edits budget, so one request could add thousands of labels to a project, which every board of it then reads.
- Scope: `boardImport` and `IMPORT_LABEL_LIMIT` in the API contract, the frontend import dialog.

## 2026-12-09, [Tech] Duplicating a task draws on the task creation budget

- Decision: `POST /boards/:boardId/tasks/:taskId/duplicate` draws on `RATE_LIMIT_TASK_CREATES`, once per request like an import, as well as on the writes budget.
- Decided by: Khaled Ferjani in chat (security audit)
- Why: a duplicate creates a task and its sub-tasks, yet only the writes budget counted it, so it got around the task creation budget.
- Scope: `budgets.ts`, `docs/configuration.md`.

## 2026-12-09, [Product] A person keeps at most 100 saved filters

- Decision: `POST /filters` is refused with 409 `too_many_filters` once the person has `RATE_LIMIT_SAVED_FILTERS` (default 100) saved filters in the organization; 0 turns the cap off. The web app says so in the filter dialog.
- Decided by: Khaled Ferjani in chat (security audit)
- Why: nothing bounded them, and `GET /filters` counts the tasks of every saved filter in one statement, which grows with each filter.
- Scope: `views/filters.ts`, `too_many_filters` in the API contract, the frontend filter dialog, `docs/configuration.md`.

## 2026-12-09, [Tech] The request log leaves out the query string

- Decision: the backend logs the path of a request without its query string, as the frontend's nginx already does.
- Decided by: Khaled Ferjani in chat (security audit)
- Why: an unsubscribe link carries its token in the query string, and anyone who reads the logs could replay it.
- Scope: the request serializer of `infra/http.ts`, for every route, and the line logged when no route answers a request. Sentry already drops query strings.

## 2026-12-09, [Tech] An unsubscribe link stops only its kind of email, and changes when that kind is turned back on

- Decision: each person has one unsubscribe token per kind of email, `all` included, in `unsubscribe_tokens`. A link works only with the kind it was made for. When the person turns a kind back on in their settings, or leaves "never" for `all`, the tokens of those kinds are dropped and the next email carries a new one. The token of `notification_preferences.unsubscribe_token`, carried by the emails sent before, still works for any kind, and changes on any such turn back on.
- Decided by: Khaled Ferjani in chat (security audit)
- Why: a token taken from one email could stop every email, and a token that leaked kept working for good. The unsubscribe page offers `all` only on the links of the daily summary and the digest, which are made for `all`.
- Scope: `settings/notificationPreferences.ts`, the notification emails, the daily summary and the digest. The old column goes in a later contract migration, which ends the links of the emails sent before.

## 2026-12-09, [Tech] An invite email names the inviter and the board in short, without links

- Decision: in the subject and the preheader of an invite email, the inviter's name, the board and the project lose any URL, `www.` text and domain name, and are cut to 32 characters. An email address stays whole. The body keeps the full names. An address gets at most one invite email a day for each project and for each inviter, and three a day in all, within the inviter's organization as row level security shows it.
- Decided by: Khaled Ferjani in chat (security audit)
- Why: anyone can name a board or themselves with a sentence and a link and send it from the app's address. The limit per address and project let one sender send one email per project they made.
- Scope: `projects/inviteEmails.ts`, `mayEmail` in `projects/sharing.ts`. A board name that holds a domain like text (`notes.md`) loses it in the subject.

## 2026-12-09, [Tech] History names a linked task only to those who can open its board

- Decision: a `blockedBy`, `blocks` or `unblocked` history entry answers with a null `name` when the reader cannot open the linked task's board now, or when that task is gone. The key stays stored in `task_history`. The frontend already shows "a task" for a null name.
- Decided by: Khaled Ferjani in chat (security audit)
- Why: the links hide a task on a board the person cannot open, but the history showed its key.
- Scope: `historyEntries` in `tasks/history.ts`, used by the history and the task details routes.

## 2026-12-09, [Architecture] A read that calls another service shares no transaction

- Decision: amends "A read checks access and answers in one transaction" (2026-11-24). A GET route marked `callsOut` runs its access check and its stores in their own transactions, and waits on the other service between them, holding no connection. The people search of the share dialog is the only one: it waits on the common contacts search.
- Decided by: Khaled Ferjani in chat (security audit)
- Why: the contacts search ran inside the shared transaction, so a slow contacts service held pooled connections for up to its timeout, and enough searches could empty the pool.
- Scope: `infra/route.ts`, `GET /boards/:boardId/sharing/people`. That route pays for two transactions instead of one.

## 2026-12-09, [Tech] A notification names a linked task only to those who can open its board

- Decision: the notification list and the notification email apply the rule of "History names a linked task only to those who can open its board" (2026-12-09): the name of a `blockedBy`, `blocks` or `unblocked` change is null for a person who cannot open the linked task's board now. The email then says the task was updated.
- Decided by: Khaled Ferjani in chat (security audit)
- Why: a follower of a task got the key of a task on a board they cannot open, in the app and by email.
- Scope: `shownName` in `tasks/history.ts`, used by `historyEntries`, `notifications/store.ts` and `notifications/notificationEmails.ts`.

## 2026-12-09, [Tech] A logged query error keeps its SQL, not its parameters

- Decision: the backend's logger writes a failed query with its SQL and its cause, without the parameters. This holds for every log line that carries an error, for the message of a request answered 500 or 503, and for the reason a parked event takes to the dead letter queue when its retry fails.
- Decided by: Khaled Ferjani in chat (security audit)
- Why: the parameters hold what people wrote and the tokens of their links, such as the unsubscribe token, and anyone who reads the logs could read them. Sentry already gets the error without them.
- Scope: `infra/logger.ts`, the logger made in `main.ts`, the error handler of `infra/http.ts`, the retries of `events/parking.ts`. A failed query is harder to replay from the logs alone.

## 2026-12-09, [Product] A task has a start date

- Decision: replaces, in "Boards offer a Gantt layout" (2026-12-08), "A task's bar reads the existing `due_date` and `deadline`; no column is added". `tasks` gains a nullable `start_date`, read and written as `startDate` by the task routes. An edit of the start date or the due date that puts the due date before the start date is refused with `invalid_dates`, as one that puts the deadline before the due date. A repeating task moves its start date with its due date, as its deadline. A duplicate and a board copied with its dates keep it. The history logs `startDate`, which notifies the followers and publishes `com.twake.tasks.task.updated.v1` with `changes.startDate`, as the deadline does.
- Decided by: Benoit Tellier in chat
- Why: see the frontend log, "A task has a start date, and the Gantt draws it to the due date".
- Scope: `tasks.ts`, `describe.ts`, `duplicate.ts`, `copy.ts`, `record_task_change`, the notification messages, the published events and the task contract. No existing date is moved; the import, the bulk edit and templates set none.

## 2026-12-10, [Product] A start date is never after the deadline

- Decision: adds to "A task has a start date" (2026-12-09): an edit of the start date or the deadline that puts the deadline before the start date is refused with `invalid_dates`, whether or not the task has a due date. The task panel's date picker shows it under the deadline and keeps Save disabled, as for a deadline before the due date.
- Decided by: Khaled Ferjani in chat, from the review of #1052
- Why: a task with only a start date could have its deadline before it. Its Gantt bar then could not be given a due date by dragging its end, as the due date stops at the deadline and never comes before the start, so the save was refused with no way out but the date picker.
- Scope: `withDates` in `tasks.ts`; on the frontend, `Dates`. With a due date, the two existing rules already imply it.

## 2026-12-10, [Architecture] Text, percent, link, people and task values

- Decision: `custom_field_type` gains `text`, `percent`, `url`, `users` and `task`. A percent is kept in `number`, a text and a link in a new `text` column, a task in a new `linked_task_id` that cascades with the task it names, through the tenant. People are rows of `task_field_people`, in their order, with the email and name they had when chosen: anyone the writer sees as a member of a project, so every member of a project of an organization, and for a B2C person the members of the projects they see. Erasing a person deletes their rows on every task, through a policy that lets a person see their own rows. The board read gives a task field the id of its task alone; `GET /boards/:boardId/tasks/:taskId/references` and the task details resolve it for the reader, with the visibility of the links. `GET /boards/:boardId/custom-fields/:fieldId/people` searches who a people field can hold. The checks of a text and a link live in the API contract, which the frontend checks itself against. A copy, a duplicate and a move keep the new values as the others.
- Decided by: Benoit Tellier in chat
- Why: see the frontend log, "Custom fields take a text, a percent, a link, people and a task". Resolving a task field with the board would cost a join and a visibility check per value on every read; the board read only adds two coalesced columns and one aggregated branch, read only on a board with custom fields. Measured on a 2,500-task board with 10 values per task, on a loaded laptop: the values statement keeps the plan it had on main (223 against 234 ms executed, the people branch 0.02 ms when the board has none) and plans in 6.6 ms against 4.0; the whole board read takes 45 ms without fields, about 160 ms with ten fields of the former types and 170 to 190 ms with ten of the new ones, whose answer is larger (3.4 MB against 2.7). The task details read in 40 ms, the references alone in 15 ms.
- Scope: `fields.ts`, `describe.ts`, `fieldCopies.ts`, `duplicate.ts`, `forgetPerson`, `tasks/references.ts`, `collaboration/details.ts`. As for a blocker, purging a task does not bump the board of a task that named it: its readers see the value gone on a whole read. Choosing people writes no history and no notification.

## 2026-12-10, [Architecture] Twake Chat reads one task by board and key

- Decision: `GET /api/boards/:boardId/task?key=` returns the title, status, done flag, assignees and due date of one task, with the same rights as the board; a trashed task is not found, an archived one is readable. The origins allowed to call it from a browser are listed in `TASK_ALLOWED_ORIGINS`; it takes the tokens of `OIDC_SEARCH_AUDIENCES` too, since Chat sends the user's token for its own audience.
- Decided by: Clément Guyon (Twake Chat), Claude Code session, 2026-12-10
- Why: a Tasks link in a Chat message shows a live card (title, status, assignees) to readers who can see the task.
- Scope: `readTask.ts`, `routes.ts`, the task contract, `config.ts`; Twake Chat is the first caller.
