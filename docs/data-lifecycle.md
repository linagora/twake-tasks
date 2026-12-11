# Data lifecycle

When a row goes, for every table in the database. A row ends in one of four ways:

- Cascade: a foreign key deletes it with the row it belongs to.
- Removal path: code deletes it when something ends, such as a person losing access to a project or an account being deleted. When a person's access, a person or an organization ends, the removal path calls the function for that end in [`lifecycle.ts`](../apps/backend/src/modules/boards/lifecycle.ts) rather than deleting on its own. The tables that the boards module cannot import are the exception: the account handlers in [`accounts.ts`](../apps/backend/src/modules/accounts/accounts.ts) delete a deleted person's jobs, saved filters, calendar feed, comment reactions and invitation emails, and a deleted organization's jobs, saved filters and calendar feeds.
- Retention: it is deleted once it is older than a fixed period.
- Kept: it stays forever.

Five things end:

- A task, purged 30 days after it is trashed.
- A person's access to a project: removed by hand or by a space event (`endAccess`). Their access to a task also ends when the task, or its board, moves to a project they are not in (`endAccessOutside`).
- A person, deleted by a platform event (`forgetPerson`).
- An organization, deleted by a platform event (`eraseOrganization`).
- A project: deleted with its space, or erased with its organization.

A test fails when a table is missing from this page, and the backend test suite fails when a row outlives what it belongs to (`apps/backend/src/testing/invariants.ts`).

## Projects

- `projects`: deleted with their organization, or with their creator for a personal project. A project deleted with its space is marked deleted, then purged 30 days later. A project left without boards, when its last board moves to another project, is marked deleted and kept.
- `project_members`: cascade with the project. Removed when the person leaves, is removed, or their account is deleted.
- `project_invites`: cascade with the project. Removed when the invite is claimed or canceled.
- `invite_emails`: cascade with the project. Removed with the person who sent or got them. Retention: one day, pruned when the next invitation email is sent, since it only rate limits them.
- `boards`: cascade with the project.
- `board_covers`: cascade with the board. Deleted when the board takes another cover.
- `sections`: cascade with the board, or deleted by hand.
- `labels`: cascade with the project.
- `custom_fields`: cascade with their board, or deleted by an admin.
- `custom_field_options`: cascade with their field, or deleted when an admin leaves them out of the field's options.
- `board_favorites`: cascade with the board, or deleted by hand.
- `board_layouts`: cascade with the board.
- `saved_filters`: deleted by hand, or removed with the person or their organization. No board cascades to them.
- `spaces`: cascade with the project of the space.
- `task_templates`: cascade with the project, or deleted by hand. The tasks made from a template keep existing without it, and leave it when they or their board move to another project.
- `template_schedules`: cascade with the template or its board, or deleted by hand. Its `template_schedule` job goes with it, and a job left behind drops itself on its next run.
- `task_template_labels`: cascade with the template or the label, or deleted by hand.
- `task_template_assignees`: cascade with the template, or deleted by hand. Removed when the person leaves the project, or with the person.

## Tasks

- `tasks`: cascade with the board. A trashed task is purged by a `purge-task` job 30 days later, and its sub-tasks with it.
- `task_assignees`: cascade with the task, or deleted by hand. Removed when the person loses access to the task, or with the person.
- `task_followers`: cascade with the task, or deleted by hand. Removed when the person loses access to the task, or with the person.
- `task_reminders`: cascade with the task, or deleted by hand. Removed when the person loses access to the task, or with the person.
- `task_labels`: cascade with the task or the label, or deleted by hand. Removed when the task or its board moves to a project without the label.
- `task_field_values`: cascade with the task, the field, the option, or the task a task field names, or cleared by hand. Dropped when the task moves to a board without a matching field.
- `task_field_options`: the options a task picked in a multiselect field. Cascade with the task, the field or the option, or cleared by hand. Dropped when the task moves to a board without a matching field and option.
- `task_field_people`: the people a task holds in a people field, with their email and name as they were when chosen. Cascade with the task or the field, or cleared by hand. Deleted with a person's account, on every task, whether they were members of its board or not. Dropped when the task moves to a board without a matching field.
- `task_links`: one task blocking another. Cascade with either task, or deleted by hand. Kept while either task is archived or trashed, and hidden until it is restored.
- `comments`: cascade with the task. Kept after their author's account is deleted, with the author's name as it was.
- `comment_reactions`: cascade with the comment, or deleted by hand. Removed with the person.
- `comment_edits`: the earlier bodies of an edited comment. Cascade with the comment, and kept as long as it is.
- `task_changes`: the board version at which each task of a board last changed, kept by triggers so that a reader asks only for what changed since its version. Cascade with the board. One row per task and board, kept after the task leaves the board or is purged, so that readers drop it.
- `task_history`: cascade with the task. Kept as long as the task, with the actor's name as it was.
- `notifications`: cascade with the task. Removed when the person loses access to the task, or with the person. Retention: 180 days after it is read (`RETENTION_READ_NOTIFICATIONS_DAYS`), or once the person has 50 newer read ones, since the list shows the newest 50. Deleted by the daily `retention` job.
- `notification_email_budgets`: one row per person who got a notification email. Kept, even after the person is deleted.

## Jobs and events

- `jobs`: deleted once done, or after the 10th failed attempt. A job about a task cascades with it through `task_id`, a reminder job goes with its reminder, and the jobs of an organization go with it. A job about a person (reminder, notification email, digest) names them in `user_id` and is removed with them.
- `outbox`: deleted by the relay once the event is published. An event a replica on the previous release marked sent is deleted by the daily `retention` job, one to two days later.
- `processed_events`: retention: 30 days (`RETENTION_PROCESSED_EVENTS_DAYS`), far longer than any redelivery, deleted by the daily `retention` job.
- `parked_events`: deleted once the event is handled, or once it is sent to the dead letter queue after waiting 30 minutes for its space.
- `last_changes`: kept, so a late event cannot bring back a deleted organization, space or person.

## People

- `user_settings`: removed with the person, by email.
- `notification_preferences`: removed with the person.
- `unsubscribe_tokens`: deleted when the person turns that kind of email back on, and removed with their `notification_preferences` row.
- `calendar_feeds`: left from the calendar feed, which is removed; no row is added. Removed with the person or their organization, until the table is dropped.
- `oidc_revoked_sessions`: retention: 90 days after the logout (`RETENTION_REVOKED_SESSIONS_DAYS`), deleted by the daily `retention` job.
