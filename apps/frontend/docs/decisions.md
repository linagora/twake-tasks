# Decisions

Decisions taken on @twake-tasks/frontend, oldest first. Append only: a decision that changes gets a new entry that replaces the old one and cites it. Entry format: the `twake-decisions` skill of [linagora/twake-guidelines](https://github.com/linagora/twake-guidelines/blob/main/skills/twake-decisions/SKILL.md).

Categories: UX, UI, Product, Architecture, Infra, Tech.

## 2026-11-24, [UX] My tasks offers quick actions on each task

- Decision: each task of My tasks, on a board the person can edit, offers to mark it done, push its due date by a day, and, once late, move it to today. A task in a section is done by moving to its board's first completed section; a board without one says so.
- Decided by: agent (issue [#856](https://github.com/linagora/twake-tasks/issues/856)), to be confirmed by Khaled Ferjani
- Why: asked through user feedback, to close or reschedule a task without opening it.
- Scope: My tasks only, not Today, Upcoming, filters or search. Moving a due date keeps its time and the gap to the deadline, as a drag on the calendar does.

## 2026-11-24, [Infra] Hidden source maps go to Sentry, not to browsers

- Decision: the build writes hidden source maps and Sentry debug ids. The release workflow uploads the maps to Sentry for the release, and the image leaves them out. The upload is skipped when the `SENTRY_AUTH_TOKEN` secret is absent.
- Decided by: Khaled Ferjani (issue [#913](https://github.com/linagora/twake-tasks/issues/913))
- Why: an event with minified frames only cannot be traced to a component.
- Scope: frontend releases only; pushes to main and pull requests upload nothing.

## 2026-11-24, [Architecture] Decisions log at the root for an app

- Decision: The app keeps one `docs/decisions.md` at the repo root for all its workspaces (`apps/backend`, `apps/frontend`, `packages/api-contract`, `e2e`); only a library monorepo, whose packages are published on their own, keeps one log per package.
- Decided by: Crash-- (CTO), comment on [linagora/twake-contacts-frontend#688](https://github.com/linagora/twake-contacts-frontend/pull/688), 2026-11-24
- Why: the workspaces of an app ship together as one product, so its decisions belong in one log.
- Scope: the whole repository.

## 2026-11-24, [Tech] Rslint lints and rs fmt formats, from the root rstack.config.mjs

- Decision: every workspace lints with `rs lint` and formats with `rs fmt` (rstack), both reading the root `rstack.config.mjs` through `--config`; ESLint and Prettier are gone, and the rules ESLint ran stay on, the React Compiler, TanStack Query and Vitest ones through their ESLint plugins.
- Decided by: agent, asked by Théo, to be confirmed by the maintainer.
- Why: the frontend lint drops from 38 s to 5 s and the backend one from 12 s to 1 s, with the same rules.
- Scope: every workspace; the frontend, @twake-tasks/backend, @twake-tasks/e2e and @twake-tasks/api-contract.

## 2026-11-26, [Architecture] One decisions log per side

- Decision: Replaces the decision of 2026-11-24, "Decisions log at the root for an app". The frontend keeps its decisions in `apps/frontend/docs/decisions.md` and the backend in `apps/backend/docs/decisions.md`, none at the repo root; a decision that touches both sides is written once, in the log of the main one, and names the other in its Scope line.
- Decided by: Crash-- (CTO), [linagora/twake-guidelines#89](https://github.com/linagora/twake-guidelines/pull/89)
- Why: the `twake-decisions` skill keeps one log per side in an app with a frontend and a backend.
- Scope: the whole repository, the backend included.

## 2026-11-27, [Product] Other apps create a task with the intent CREATE com.twake.tasks

- Decision: the frontend serves the cozy-stack intent `CREATE com.twake.tasks` on `/intents`: the data `{ title?, description? }` fills the new task form, and the client gets `{ id, key, title, url }` once the task is saved, or `null`. A text over the API's limit is cut to it. A task saved without all its details, then closed, is given to the client, never `null`. Closing a filled form still asks to confirm.
- Decided by: agent (ToM-Private#13, manual task creation from Twake Chat), to be confirmed by Khaled Ferjani; the doctype name `com.twake.tasks` by Khaled Ferjani on 2026-12-08
- Why: the person creates the task where the request was written, with the whole form; a `null` for a task that exists would make a duplicate.
- Scope: the manifest, the frontend's `/intents` page; no backend change. Twake Chat asks for `io.cozy.tasks` and has to move to `com.twake.tasks`.

## 2026-11-27, [Infra] Any app may frame the intents page unless a list narrows it

- Decision: `/intents` and `/intents/callback` answer `frame-ancestors *` by default, and `'self'` plus the hosts of `CSP_INTENT_FRAME_ANCESTORS` when it is set. The page itself refuses a frame the intent does not allow. It signs in with `prompt=none` in a hidden frame and never redirects to the SSO.
- Decided by: agent (ToM-Private#13), following Twake Calendar's intents page, confirmed by Khaled Ferjani on 2026-12-08
- Why: the apps that may ask differ by workplace, and cozy-stack states them in each intent.
- Scope: the frontend's nginx headers and sign-in.

## 2026-12-06, [Architecture] Sections are not learned by reading the whole board

- Decision: marking a task in a section done from My tasks sends `POST .../tasks/:taskId/complete`, and the server moves it to its board's first completed section in the transaction that locks the board, or answers `no_done_section`; the behaviour of "My tasks offers quick actions on each task" is unchanged. The New task dialog reads its board from the cache, which the live version keeps fresh, and passes the section it shows, `null` for none, so creating a task reads the board only when the dialog had not loaded it.
- Decided by: agent (issue "the web app reads a whole board to learn its sections", follow-up of [#944](https://github.com/linagora/twake-tasks/issues/944)), to be confirmed by Khaled Ferjani
- Why: each of these read every task of the board, 2.38 MB on average in the load test, to use only its sections, members and labels; the quick action also raced the board between its read and its move.
- Scope: My tasks quick actions, the New task dialog, `createTask`; on the backend, `completeTask` and the `no_done_section` refusal.

## 2026-12-06, [Architecture] The unread badge is counted by the server, not read from the list

- Decision: the navigation's unread badge reads `GET /notifications/unread-count`, the number of unread notifications among those the list shows, its 50 newest, so what the badge shows is unchanged. The list is read only by the notifications screen.
- Decided by: agent (issue "the web app counts unread notifications by reading the whole 50-item list", load test run 20261206-211442), to be confirmed by Khaled Ferjani
- Why: the badge, polled every 60 s in every tab and refreshed after each mark-read, read the whole list with its joins and quotes to count it: 2,332 of the 4,310 list reads of the run, and the list's statement was the largest SQL cost of the run (66 s).
- Scope: `useUnreadNotifications`, `BoardsApi.unreadCount`; on the backend, the `unread-count` route and `unreadCount` in the notifications store. Counting every unread notification, past the 50 listed, would change what the badge shows and is left open.

## 2026-12-07, [UX] A sub-task opened from a list closes back to the list

- Decision: a list (Today, Upcoming, My tasks, a search, a saved filter) draws the panel of the open task from the row of its outermost parent the list shows, and the task's sub-tasks open over it as on a board. A sub-task listed without its parent opens alone, and closing it goes back to the list with `?task=` removed.
- Decided by: agent (issue [#955](https://github.com/linagora/twake-tasks/issues/955)), to be confirmed by Khaled Ferjani
- Why: closing such a sub-task set `?task=` to a parent the list has no row for, so no panel showed and the URL kept it; a sub-task listed with its parent also opened twice.
- Scope: the panels of the lists only. Drawing the parents a list does not show, as a board does, is left open.

## 2026-12-07, [Product] Boards choose the fields of their tasks from Manage

- Decision: a Manage entry, first in the board's options menu (…), opens to its admins a dialog with three tabs; a header button was tried and dropped, to keep the header light. General holds the cover, moved out of the board menu (the boards list keeps its own cover entry). Fields sets, for each built-in field (assignees, labels, priority, dates, time tracking, dependencies, reminders), whether it is hidden, shown in the task details, or in the details and on the card; reminders never show on a card. It also creates custom fields of five types, checkbox, date, number (with an optional unit, like pts or €), single choice and multiple choice, each with the same display choice. The board filter offers every custom field that is not hidden: checked or not, any of the chosen options, or set or empty for dates and numbers; the URL keeps it. A hidden built-in field leaves the filter too. Columns picks what the head of a Kanban column shows: the number of tasks (the default), the total estimate, the total spent, the total of a number field (a buyer's budget per type of supply, story points), or nothing. Every task gets a Time tracking row, Spent and Estimate in days with at most two decimals. A hidden field keeps its values.
- Decided by: Benoit Tellier
- Why: teams track their own data on tasks and faked it with labels (issue FEAT-2 of the software factory); each board shows what its team uses.
- Scope: board header, task panel, cards, Kanban column heads, list cells; the Progress layout is left as it is until its own design is decided. In an embed, Manage opens on Fields, without the cover. Saved filters across boards ignore custom fields for now. On the backend, the routes of `boards/fields.ts`, see the backend log.

## 2026-12-07, [UX] A task nobody is assigned offers to assign yourself

- Decision: in the task panel, the Assignees row of a task nobody is assigned reads "Nobody — assign yourself", as GitHub does; the link assigns the reader in one click. It shows only to a member of the board who may edit the task, and goes away as soon as anyone is assigned.
- Decided by: Benoit Tellier
- Why: taking a task is the most frequent assignment, and the picker needed two clicks and a search for it.
- Scope: the task panel's Assignees row only; cards, lists and the New task dialog are unchanged.

## 2026-12-08, [Architecture] The task panel opens with its details request

- Decision: opening a task panel reads `GET /boards/:boardId/tasks/:taskId/details` once, and its description, comments, history, links, reminders and following come from that answer, the History tab included. Once it is read, a part reads again on its own route after a write or a board change. Each opening of a panel reads the details again.
- Decided by: agent (issue [#953](https://github.com/linagora/twake-tasks/issues/953)), applying "The task panel opens with one details request" of the backend log, to be confirmed by Khaled Ferjani
- Why: the panel sent five requests on opening, each its own transaction and pooled connection, and under load it failed when any one of them did.
- Scope: the task panel queries; the backend decision of 2026-11-24 in `apps/backend/docs/decisions.md`.

## 2026-12-08, [UI] The board page and the task panel follow the designers' layout

- Decision: the board's cover sits on the left of its header and fades out to the right; on a phone it spans the header. The text over it turns dark or light, whichever keeps 4.5:1 over the colors right behind it. Boards get an optional end date, set by an admin in Manage, General (in an embed too, without the cover); the progress bar shows in the header and the collapsed header only with one. The filter is an icon beside the view icons. The task panel's header has a "Mark as completed" toggle, which moves a task in a section to the first completed one and back to the first open one. The panel spans the window's height, over the top bar, and expanded it covers the whole window. The date picker shows the quick days, the calendar, "Add an hour", a repeat select (every day, week, month, year, or custom), "From the completion date", then the deadline and the duration behind "More options"; the New task dialog shares it. The Time tracking row reads its days as text, edited in a popover saved on Enter or on close, and shows on a board that hides the field once the task has days.
- Decided by: agent (issue [#994](https://github.com/linagora/twake-tasks/issues/994), the designers' Figma file), to be confirmed by Khaled Ferjani
- Why: the header, the panel and the picker match the design of the redesign epic; the end date says when a progress bar means something.
- Scope: board header, Manage, task panel, date picker, New task dialog. On the backend, `boards.end_date` and `PUT /boards/:boardId/end-date`, admins only.

## 2026-12-08, [UI] The New task dialog shows every property at once

- Decision: the New task dialog follows the designers' frame: Board and Section pickers in its header with Template and the close button at the other end, then the title, the description editor and the Assignees, Labels, Dates, Reminders and Priority rows, all visible with no "Add details" step. Each row shows its value as text with an add or edit button that opens its picker; Priority, which the design leaves out, takes the same shape. The footer holds a "Create another" switch, Cancel and Create. The section reads as text when the board offers no choice, and the "In board · section" summary is gone, the header saying it.
- Decided by: agent (issue [#995](https://github.com/linagora/twake-tasks/issues/995)), applying the designers' Figma frame, to be confirmed by Khaled Ferjani
- Why: the design shows the destination and every property at once, so a task is set up without unfolding a second step.
- Scope: `NewTaskDialog`, in the app, the embed and the intents page.

## 2026-12-08, [UI] The notifications page follows the designers' layout

- Decision: the notifications list keeps to 780 px and groups by the day it was received, "Today" and "Earlier", each folded and unfolded from its header. A blue dot marks an unread notification, in place of the bold title and the tinted avatar. A row reads the sentence, then the task's title, the quoted comment of a mention, then the task key and the time. The board name and the reason badge on the avatar leave the row: the key names the board, and the sentence the reason. "Mark all as read" is a tonal button, with the settings gear beside it.
- Decided by: agent (issue [#997](https://github.com/linagora/twake-tasks/issues/997), the designers' Figma file), to be confirmed by Khaled Ferjani
- Why: the page matches the design of the redesign epic.
- Scope: the notifications page only; the navigation's unread badge is unchanged.

## 2026-12-08, [UI] Saved filters show as cards and are edited in a dialog

- Decision: the Filters page lists saved filters as cards, three a row on a wide screen, each with the number of tasks it finds and one chip per criterion (the criterion's name read to a screen reader only). Edit and delete show on hover or focus, the star too until the filter is pinned. New filter and Edit open a dialog: the name as a title field, the text search, then one property row per criterion, as in the task panel: Status, Completed (once Done), Assignee, Priority, Label, Due, then the Board, Section and Created by rows the design leaves out. The dialog gives the focus back to the button that opened it, a new or edited filter's link takes it once saved. The search placeholder reads "The task contains…", since the criterion also matches the key, the description and comments.
- Decided by: agent (issue [#998](https://github.com/linagora/twake-tasks/issues/998), the designers' Figma file), to be confirmed by Khaled Ferjani
- Why: the page and the form match the design of the redesign epic.
- Scope: the Filters page and the Edit filter button of a filter's page. The count comes with the list of filters, see the backend log.

## 2026-12-08, [UI] Today, Upcoming and My tasks list their tasks as a table

- Decision: Today, Upcoming, My tasks and a saved filter's list show each task as a table row: title, key, board, sub-tasks done out of all, priority, due date and assignees, with labels and "Sub-task of" after the title. On a phone the facts wrap under the title. Groups fold, and are named "Late", then "Today · 8 Dec" or "Thursday · 10 Dec", then "No date"; a day group has a "+" that opens the New task dialog due that day (assigned to me on My tasks). Upcoming and My tasks have a "New task" button at the top right. My tasks shows four cards (open, late, today, this week, the week ending on Sunday, a late task counted only as late), groups by due date, board or priority, the choice kept on the device, and "Show completed (n)" adds the tasks completed in the last 30 days. Its quick actions show on hover or focus, and always on a screen without hover. Search keeps its list.
- Decided by: agent (issue [#996](https://github.com/linagora/twake-tasks/issues/996)), applying the designers' Figma frames, to be confirmed by Khaled Ferjani
- Why: the design shows these lists as tables with day groups and summary cards, so a task's facts line up from one row to the next.
- Scope: `AgendaScreen`, `ds/TaskTable`. On the backend, `subtasks` on listed tasks and the completed tasks of `/my-tasks`, see the backend log.

## 2026-12-08, [UI] Settings show one tab at a time

- Decision: the settings page shows Notifications, Calendar feed and Templates as tabs, one at a time; the address hash names the tab, so `/settings#notifications` from the emails still opens it. Notifications is a table of events with an "In app" and an "Email" switch and a line describing each event; one email frequency for every email sits under it. The calendar feed keeps its name until the designers confirm "Agenda stream". With no template, quick starts (Monthly report, New member arrival, Meeting preparation) open a new template with that title. A template's schedule picks its repeat in a row of pills (every day, week, month, or year, which the design leaves out), the weekdays as toggles with "Business days" and "All" shortcuts, and its end as "Never" or "On a date", which then needs a date. The due date rule, "If the previous task is still open", "Working days only" and "Paused" fold under "Advanced", open when one of them is set.
- Decided by: agent (issue [#1000](https://github.com/linagora/twake-tasks/issues/1000), the designers' Figma file), to be confirmed by Khaled Ferjani
- Why: the settings and the template schedule match the design of the redesign epic.
- Scope: the settings page and the schedule of the template dialog; the template cards are unchanged.

## 2026-12-08, [UI] The boards list has Favorites and All boards, and a phone's board header fits one line

- Decision: the boards page lists the starred boards under "Favorites", then the others under "All boards", led by the create card; Favorites shows only once a board is starred. Archives leaves the phone's page header and stays in the drawer. On a phone, the board header reads back (to where the board was opened from), the board's icon, its name over its project, then star, search, Share and the board menu; search opens the filter bar on its text field. The view icons sit under it at the left, the filter at the right. The members and the role chip leave the phone header, Share listing the members. An embed keeps its header.
- Decided by: agent (issue [#1001](https://github.com/linagora/twake-tasks/issues/1001), the designers' Figma frames), to be confirmed by Khaled Ferjani
- Why: the boards list and the phone board header match the design of the redesign epic.
- Scope: `BoardsScreen`, `BoardHeader` and `ds/BoardHero` below the `sm` breakpoint; the board menu, which the design leaves out, stays after Share.

## 2026-12-08, [UI] The boards home has sections, and the sidebar a Recent list and a Bin

- Decision: the boards page has a subtitle, a "Create" button beside the title, and two sections, "Favorites" then "All boards", the create card leading the second. A card draws its progress bar only when the board has an end date, and a "N for you" chip after its open count. With no board, the empty state reads "Create your first board". The sidebar lists Filters above Notifications, then "Recent", the last 5 boards opened on this device, then the favorites with the board icon, then Archives, Settings and Bin in one group. Bin lists the trash of every active board the person can edit, grouped by board, each task with Restore; deleting a task for good stays in the board's own trash.
- Decided by: agent (issue [#992](https://github.com/linagora/twake-tasks/issues/992), the designers' Figma file), to be confirmed by Khaled Ferjani
- Why: the boards page and the sidebar match the design of the redesign epic.
- Scope: `BoardsScreen`, `AppShell`, the `/bin` page. Recent is kept in the browser, like the boards marked new. Deleted boards join the Bin with #999. The counts and end date come with the boards list, see the backend log. Archives keeps one grid until #999.

## 2026-12-08, [UX] The embedded view tells Twake Space when its page has scrolled

- Decision: framed in Twake Space, the embedded view reports whether its page has left its top, from the window, and reports its top again when it goes away. Space folds its header on a phone while it has.
- Decided by: agent (issue [#1003](https://github.com/linagora/twake-tasks/issues/1003)), to be confirmed by Khaled Ferjani
- Why: the embedded view grows the frame's page rather than scrolling in an element of its own, so the window's scroll is the one the person sees.
- Scope: the embed layout, its project and board pages. A task panel or a dialog scrolls in its own drawer over the page and is not reported.

## 2026-12-08, [UX] The board page redesign keeps what the page offered

- Decision: replaces, in "The board page and the task panel follow the designers' layout" (2026-12-08), the sentence "The panel spans the window's height, over the top bar, and expanded it covers the whole window", an agent choice issue [#994](https://github.com/linagora/twake-tasks/issues/994) did not ask for. An open task spans from the top bar to the bottom of the window; expanded, it stops at the sidebar. The account menu, the search, the app switcher and the sidebar stay in reach while a task is open. The board header counts the tasks in progress beside the open ones, with or without an end date. The filter icon shows the number of criteria in use as a badge, and its tooltip names it even while it is disabled. "From the completion date" can be ticked as soon as the task has a due date, before a repeat is picked, as before #994.
- Decided by: Khaled Ferjani (epic [#1002](https://github.com/linagora/twake-tasks/issues/1002)): the redesign improves the design without removing features; the account, search and app switcher stay in reach, the expanded panel stops at the sidebar, and the in-progress count stays visible without an end date. Starting the peek under the top bar, so that the account on the right stays in reach, is the agent's reading, to be confirmed by Khaled Ferjani.
- Why: the redesign hid the number of active filters, the in-progress count of boards without an end date, and the top bar and sidebar while a task was open.
- Scope: `AppFrame`, `SidePanel`, `FilterBar`, the board header numbers and the repeat fields of the date picker.

## 2026-12-08, [UI] The New task dialog says what the old summary said, in its rows

- Decision: amends the decision of 2026-12-08, "The New task dialog shows every property at once", which stays in force but for this. Every property shows at once, with no "Add details" step. A section that cannot be picked shows as a Section row with its folder icon, the first of the properties; a section picker in the header carries the same icon. The Dates row says "Today" or "Tomorrow" for those days, and its button, the date popover and the row all say "Dates". The person creating the task reads "(you)" after their name in Assignees. The Priority button says the priority set, and its menu checks it. The title field is named "Task title", as its placeholder reads. The dialog keeps no visible title, as in the designers' frame, and is named "Create a task".
- Decided by: Khaled Ferjani for every property at once and for keeping every feature of the dialog; agent for where each one now shows, to be confirmed by Khaled Ferjani
- Why: the redesign improves the dialog without dropping what it said before: the relative due day, that the task is assigned to you, and what the section and priority values are.
- Scope: `NewTaskDialog`, in the app, the embed and the intents page.

## 2026-12-08, [UX] The notifications redesign keeps what the page offered

- Decision: replaces, in "The notifications page follows the designers' layout" (2026-12-08), the sentence "The board name and the reason badge on the avatar leave the row: the key names the board, and the sentence the reason", an agent choice issue [#997](https://github.com/linagora/twake-tasks/issues/997) did not ask for. The key is the board's short code, not its name, and the sentence of a followed task's change does not say it is followed. A row's last line reads the task key, the board name and the time. The actor's avatar carries the reason badge again, named for screen readers. Within Today and Earlier, unread notifications come first, and the page header says how many are unread beside "Mark all as read". Each group is a region named by its heading, as are the sections of a board's list view.
- Decided by: Khaled Ferjani (epic [#1002](https://github.com/linagora/twake-tasks/issues/1002)): the redesign improves the design without removing features. Listing unread first within a day and the "N unread" text in the header, in place of the former "New" group, are the agent's reading, to be confirmed by Khaled Ferjani.
- Why: the redesign dropped the board name, the reason badge, the unread group with its count and the named regions of the groups.
- Scope: the notifications page and `ListSection`.

## 2026-12-08, [UI] The create board dialog follows the Figma layout

- Decision: the dialog opens with an intro line, a round icon button beside the board name, the task prefix in a short field under it, and "Starting point": Empty, Kanban, Sprint and Launch, each with its sections as a hint, then the board templates. Kanban is picked first, so a board made without a choice keeps To do, In progress and Done. Labels sit above their fields, and Cancel and "Create board" close it in a footer. There is no "Who can see it" choice: a board stays visible to its project's members. A board's emoji takes the place of its initials or cover on its card and phone header, and an admin changes or removes it under General in the board's settings.
- Decided by: agent (issue [#993](https://github.com/linagora/twake-tasks/issues/993), the designers' Figma file), to be confirmed by Khaled Ferjani
- Why: the dialog matches the design of the redesign epic; the presets and the icon come with the backend decision of the same day.
- Scope: `NewBoardDialog`, the copy dialog sharing it, `BoardIcon`, `ManageBoardDialog`.

## 2026-12-08, [UX] The saved filters redesign keeps what the page offered

- Decision: replaces, in "Saved filters show as cards and are edited in a dialog" (2026-12-08), "the criterion's name read to a screen reader only" and "the name as a title field, the text search, then one property row per criterion", agent choices issue [#998](https://github.com/linagora/twake-tasks/issues/998) did not ask for. Each chip shows its criterion's name, muted, before the value ("Assignee: Me"). The cards sit under a "Saved filters" heading with their number. The text criterion is a "Contains" property row, the first of the rows. Closing the dialog with changes, by Escape, a click outside, Close or Cancel, asks before throwing them away. Cancelling the form a board's "Save as filter" opened gives the focus to New filter.
- Decided by: Khaled Ferjani (epic [#1002](https://github.com/linagora/twake-tasks/issues/1002)): the redesign improves the design without removing features. Asking before discarding, as the New task dialog does, and the "Contains" row are the agent's reading, to be confirmed by Khaled Ferjani.
- Why: the redesign hid the criterion names, the count of saved filters and the label of the text field, and a click outside the dialog lost the criteria picked.
- Scope: `FiltersScreen`, `ds/FilterCard`, and the Edit filter dialog of a filter's page.

## 2026-12-08, [UI] Archives restores or deletes its boards in bulk, and the Bin lists deleted boards

- Decision: Archives shows its breadcrumb from Boards, and "Restore all" and "Delete all" beside it, each asking first in a dialog with an icon over its title; both act on the archived boards the person administers and hide when there are none. The menu of an archived card offers Restore and Delete; Delete asks, then moves the board to the Bin. The menu of an archived board's page says Restore too, in place of "Unarchive board". The Bin lists "Deleted boards" above the trashed tasks, the boards of the projects the person administers, each with its emoji or cover, Restore and Delete for good, the latter asking first.
- Decided by: agent (issue [#999](https://github.com/linagora/twake-tasks/issues/999), the designers' Figma frames), to be confirmed by Khaled Ferjani
- Why: the archives page and its dialogs match the design of the redesign epic. The design's "delete permanently" wording is replaced by a move to the Bin, as the issue decides.
- Scope: `BoardsScreen` on `/archives`, `BoardCardMenu`, the `/bin` page, `ConfirmDialog` (an optional icon and primary tone). The routes are in the backend log of the same day.

## 2026-12-08, [UX] The settings redesign keeps what the schedule offered

- Decision: replaces, in "Settings show one tab at a time" (2026-12-08), the sentence "The due date rule, "If the previous task is still open", "Working days only" and "Paused" fold under "Advanced", open when one of them is set", an agent choice issue [#1000](https://github.com/linagora/twake-tasks/issues/1000) did not ask for. Only the due date rule and "If the previous task is still open" fold under "Advanced", open when one of them is set. "Working days only" shows after the repeat fields, and "Paused" after the end, before "Advanced", as before #1000. Clicking the "Automatic creation" title turns the schedule on or off. The repeat and the end are rows of toggle buttons, one pressed, not tabs. The assignment notification is named "Assigned to me or unassigned" again, as the unsubscribe page shows it without its description.
- Decided by: Khaled Ferjani (epic [#1002](https://github.com/linagora/twake-tasks/issues/1002)): the redesign improves the design without removing features. Where each control now sits is the agent's reading, to be confirmed by Khaled Ferjani.
- Why: the fold hid working days and pausing, so saving a schedule paused by its author or board resumed it with no visible way to keep it paused.
- Scope: the schedule of the template dialog, `ds/ScheduleBox`, the notification kind names in English.

## 2026-12-09, [UI] The filter icon says its count beside it, not in a badge

- Decision: replaces, in "The board page redesign keeps what the page offered" (2026-12-08), the sentence "The filter icon shows the number of criteria in use as a badge". While criteria are in use, the filter button widens into a tinted pill with the icon and their number, in the button's own color; no badge sits on the icon.
- Decided by: Khaled Ferjani, in chat, 2026-12-09: the badge was a questionable choice the designers' frame does not show.
- Why: the designers' frame shows a tinted filter icon with no badge, and the number stays visible while the filter bar is closed.
- Scope: `FilterButton` in `ds/FilterBar`, on board pages.

## 2026-12-09, [UX] The phone board header redesign keeps what the header offered

- Decision: replaces, in "The boards list has Favorites and All boards, and a phone's board header fits one line" (2026-12-08), "Archives leaves the phone's page header and stays in the drawer" and "The members and the role chip leave the phone header, Share listing the members", agent choices issue [#1001](https://github.com/linagora/twake-tasks/issues/1001) did not ask for. Below the `lg` breakpoint, the boards page header has an Archives button beside Create. On a phone, the role chip, with its hint, and the member avatars follow the board's numbers, over the views. The phone's title row is the page's breadcrumb, a navigation landmark, and shows the same back, icon and name while the board loads. The star keeps its place while the boards list loads.
- Decided by: Khaled Ferjani (epic [#1002](https://github.com/linagora/twake-tasks/issues/1002)): the redesign improves the design without removing features. Placing the people beside the numbers is the agent's reading, to be confirmed by Khaled Ferjani.
- Why: the redesign hid the person's role, its hint and the members on a phone, the Archives shortcut on tablets and phones, and the breadcrumb landmark of the phone header.
- Scope: `BoardsScreen`, `BoardHeader`, `BoardScreen`, `ds/BoardHero` and `ds/PhoneTitle`.

## 2026-12-09, [UX] The boards home redesign keeps what the cards and the sidebar offered

- Decision: replaces, in "The boards home has sections, and the sidebar a Recent list and a Bin" (2026-12-08), "Archives, Settings and Bin in one group", an agent choice issue [#992](https://github.com/linagora/twake-tasks/issues/992) did not ask for. A card with tasks and no end date shows its done count as text in the bar's place ("5 of 8 tasks done"); the bar still shows only with an end date. Archives, Settings and Bin stay under one divider, each in its own named list ("Archived boards", "Settings", "Bin"). A board opened in the embed neither joins nor leaves Recent.
- Decided by: Khaled Ferjani (epic [#1002](https://github.com/linagora/twake-tasks/issues/1002)): the redesign improves the design without removing features. The done count as text in the bar's place is the agent's reading, to be confirmed by Khaled Ferjani.
- Why: without an end date a card no longer said how many tasks were done, the sidebar lists lost their names, and a board of another project opened in the embed dropped out of Recent although the app still opens it.
- Scope: `BoardsScreen` (and Archives), `AppShell`, `ds/AppFrame` `SidebarShelves`, `BoardScreen`.

## 2026-12-09, [UI] A visual pass against the Figma frames

- Decision: a page's subtitle sits right under its title, in the header beside its actions. The create task dialog draws its title as plain text, its description without a frame, the formatting toolbar under the text with Write and Markdown at its end, and Template as a select like the board and section ones. A board card's footer keeps its open count whole. The sidebar scrolls without a scrollbar, so its buttons keep their width. On a phone, the task panel's "Mark as completed" shows its check alone, its name kept for screen readers. A deleted board's row in the Bin says when it was deleted once, as "Deleted … ago".
- Decided by: Khaled Ferjani in chat (every redesigned screen is checked against its Figma frame; no widget the design does not have).
- Why: the subtitle stood a strip below its title, the dialog's boxed title, framed editor and blue Template button were not the design's, the card cut "10 open" short, the sidebar's scrollbar narrowed it on long pages, the phone panel's button covered the task key, and the Bin row showed the same date twice.
- Scope: `PageCrumbs` and the pages that had a subtitle, `NewTaskDialog`, `TemplatePicker`, `ds/RichText`, `ds/TileGrid`, `ds/AppFrame`, `ds/SidePanel` `DoneToggle`, `ds/BoardRows`, `BinnedBoards`.

## 2026-12-09, [UX] The Bin deletes trashed tasks for good

- Decision: replaces, in "The boards home has sections, and the sidebar a Recent list and a Bin" (2026-12-08), "deleting a task for good stays in the board's own trash". On the Bin, the admins of a board get Delete for good on each of its tasks and Empty trash beside its name, each asking first, as in the board's own trash.
- Decided by: Khaled Ferjani in chat, keeping this change (epic [#1002](https://github.com/linagora/twake-tasks/issues/1002))
- Why: the Bin gathers every board's trash, so it offers what each trash offers.
- Scope: the `/bin` page. The action column of `ds/ShelfList` widens so Restore and Delete for good fit side by side, on each board's trash too.

## 2026-12-09, [UI] Board cards show no progress

- Decision: replaces, in "The boards home has sections, and the sidebar a Recent list and a Bin" (2026-12-08), "A card draws its progress bar only when the board has an end date", and, in "The boards home redesign keeps what the cards and the sidebar offered" (2026-12-09), the done count shown as text in the bar's place. A board card shows no progress, neither bar nor count; it keeps its open and late counts.
- Decided by: Khaled Ferjani in chat, keeping the product owner's pull request [#1006](https://github.com/linagora/twake-tasks/pull/1006)
- Why: the product owner asked for cards without progress; a board's progress stays in its own header and Progress layout.
- Scope: `BoardsScreen`, `ds/TileGrid` `BoardCard`.

## 2026-12-08, [Product] A Gantt layout plans a roadmap from the board

- Decision: a Gantt layout comes between List and Calendar, as GitHub Projects' roadmap. Its rows are the board's tasks, grouped by column in the board's order (done tasks after the open ones of their column), each a bar from its due date to its deadline; a task with only one of them covers that day, one with none has an empty row. The toolbar offers Earlier, Today and Later, and a scale, Month, Quarter or Year, which each person keeps per board on their device. Dragging a bar moves its due date and its deadline together; dragging an edge moves only the due date or the deadline, never past the other; drawing a range along an empty row gives the task both. From the keyboard, the arrows move a bar by a day, with Shift its deadline and with Alt its due date. A bar shows, in one line, the title then the facts the board shows on its cards: blocked, labels as dots, priority, assignees; a short bar shows them after it. No start date is added: the due date is when the work is planned, the deadline when it must be over, as the calendar already moves them together.
- Decided by: Benoit Tellier
- Why: to plan a roadmap directly in Twake Tasks rather than in another tool.
- Scope: board layouts only, not saved filters or My tasks. Dependencies drawn as arrows, working days and moving the tasks that depend on a moved one are left for later. On the backend, `board_layout` gains `gantt`, before `calendar`.

## 2026-12-08, [UX] A task is added to a column from the Gantt, with its dates drawn

- Decision: on a board the person can edit, the title row of each column of the Gantt layout ends with a + that opens a row at the end of the column: its title is typed on the start side, and its dates drawn along the row, before or after. Enter creates the task in that column, with the drawn range as its due date and deadline, then empties the row and keeps it open for the next task; Escape closes it. A folded column unfolds. Without a range, the task is created without dates and its row can be drawn on later.
- Decided by: Benoit Tellier
- Why: to fill a roadmap without leaving the Gantt layout.
- Scope: the Gantt layout only; the other details of the task (assignees, labels, priority) are set from its panel, as for a task added from a Kanban column.

## 2026-12-09, [UI] The sidebar takes the designers' icons and names, and a page title keeps its place

- Decision: the sidebar's Boards entry is named "All boards" and Upcoming "Future", as are their page titles, breadcrumbs and shortcut help; the URLs stay `/` and `/upcoming`. All boards and every board the sidebar lists (under All boards, in Recent and in Favorites) show the designers' board icon, a check circle in a rounded square, which twake-icons lacks and the app draws from the frame; Future shows twake-icons' calendar with its grid of days, and Settings its outlined gear. The Recent and Favorites titles take the caption type in the secondary text colour, with 16px around them as in the frame, and the divider before Archives 24px. A page's title row has the same padding with or without actions, so that the title sits at the same height on every page; from md up, in the frame, a title alone fills the 72px strip as one with a subtitle does, while phones and the embed keep their compact headers. The boards page, now titled "All boards", names the section of the boards that are not favorites "Boards", and the embed names its list of boards "All boards", as its breadcrumb. All boards keeps its fold arrow beside the +, which the frame does not show.
- Decided by: agent, from the designers' feedback on the sidebar (Figma frame 84:5736 of the TwakeProject file), to be confirmed by Khaled Ferjani. Keeping the fold arrow follows the rule that the redesign removes no feature (epic [#1002](https://github.com/linagora/twake-tasks/issues/1002)). The frame's "All Board" and "Favorite" are read as "All boards" and "Favorites".
- Why: the sidebar's icons, names and section titles did not match the design, and the title moved down by 8px on pages with actions, such as Upcoming next to Today.
- Scope: `AppShell`, `ds/AppFrame` (`SidebarNav`, `SidebarSection`, `SidebarShelves`), `ds/CrumbBar` `CrumbRow` (every page header, the embed's too), `Crumbs`, `Shortcuts`, `BoardsScreen`, `Embed`, the name of Upcoming in every locale. The board search results keep "Boards"; the toasts saying a board is "back in Boards" keep their wording.

## 2026-12-09, [UI] The page keeps room for its scrollbar, so switching a board's layout moves nothing

- Decision: the frame's scrolling area always keeps the room of its scrollbar, scrolled or not. A Gantt or a calendar that fits the window, and a page that runs past it, put the header, the layout buttons and the content at the same place.
- Decided by: agent, from Khaled Ferjani's report on dev, to be confirmed by Khaled Ferjani
- Why: the Gantt, and the calendar on a tall window, fit the window and scroll inside their own box, so the page's scrollbar went away and everything on the right moved by its width when switching from Kanban or List.
- Scope: `ds/AppFrame`, every page of the frame. With scrollbars that overlay the content, as on phones and in macOS by default, the room is nil and nothing changes. A page that fits shows an empty strip where the bar would be. The embed grows its frame's page and is unchanged.

## 2026-12-09, [Product] A task has a start date, and the Gantt draws it to the due date

- Decision: replaces, in "A Gantt layout plans a roadmap from the board" (2026-12-08), the bar "from its due date to its deadline", the drags and keys on the due date and the deadline, and "No start date is added", and, in "A task is added to a column from the Gantt, with its dates drawn" (2026-12-08), "its due date and deadline". A task gets an optional start date, never after its due date. A Gantt bar runs from the start date to the due date; a task with only one of them covers that day. The deadline is a diamond on its own day, red once past while the task is open, and widens the timeline; the due date never goes past it. Dragging a bar, its arrow keys, and moving a task on the calendar or from My tasks move the start date, the due date and the deadline together; an edge or Shift moves only the due date, stopping at the deadline, and the other edge or Alt only the start date. A range drawn on an empty row, or for a task added from a column, sets the start date and the due date. The task panel's date picker shows the start date first under "More options", the date summary reads "Starts …", the history logs it, and the CSV export has a Start date column. A bar is late, red, once its due date is past. Tasks planned before this change keep their dates: no migration turns their due date into a start date.
- Decided by: Benoit Tellier in chat
- Why: with the due date as a bar's start, a task under way since a past day counted as late everywhere else (the board's late count, Today, My tasks), as the due date is when a task must be done.
- Scope: `application/timeline`, `application/reschedule`, the Gantt layout, `Dates`, `History`, `boardCsv`. Bulk edits and the import set no start date; a bulk due date before a task's start date is refused for that task, as one past its deadline. On the backend, `tasks.start_date`, see its log.

## 2026-12-09, [UX] The rows of the Gantt are moved by a grip, as the cards of the board

- Decision: on a board the person can edit, each open task's row of the Gantt layout has a grip before its name, shown on hover or focus and always on a screen without hover. Dragging the grip moves the task among the rows of its column, or into another column, in the board's order the Kanban and the List show too; a folded column takes the tasks dropped on its title. From the keyboard, Space or Enter on the grip picks the row up, the arrows move it, Space or Enter drops it and Escape gives up, as for a card. The bar keeps its own drags for the dates. A done task outside any section stays after the others, and a viewer gets no grip.
- Decided by: Benoit Tellier in chat
- Why: the rows were in the board's order with no way to change it from the Gantt, so a roadmap could not be laid out as a cascade once tasks were planned or shifted.
- Scope: `GanttLayout`, `GanttTaskRow`, `ds/Gantt` (`GanttRow`, `GanttGrip`, `GanttSection`), `ds/Sortable` (`SortableGanttRow`, `DropGanttSection`), and `BoardColumns`, which drags the Gantt's rows with the same `BoardDrag` as the board and the list. Alt with the up and down arrows, proposed in chat, was left for dnd-kit's own pick up, drop and arrows on the grip, as the other layouts do.

## 2026-12-09, [UX] A task added while the board is filtered takes what the filter names

- Decision: a task added from a column of the board, the list or the Gantt while the board's filter is on gets, once created, every criterion of the filter that names one value it can take: that label, that person (`me` too), that priority, due today for "Today", that option of a single or multiple choice field, a ticked checkbox. A criterion with several values ("Calendar or Mail") leaves the choice to the person, and the text, "Nobody", "No date", "Late", "This week", and "set" or "empty" give nothing, nor does a value the board no longer has. When they cannot be set, the task stays, without them, and an alert says so. A task drawn on the Gantt gets its dates with them.
- Decided by: Benoit Tellier in chat
- Why: a task added under the "Calendar" filter came without the Calendar label, so it had to be labelled by hand right after, though it stayed in sight.
- Scope: `filterDetails` (the rule), `useShownTasks`, `useCreateTask` and `AddTask`, `BoardGantt`. The New task dialog, quick add, sub-tasks and the saved filters' pages are left as they were. A task still stays in sight until the filter changes, matching or not.

## 2026-12-09, [UI] The Gantt fills the page down to its bottom, so the page shows one scrollbar

- Decision: the Gantt's box is as tall as the room from its top to the bottom of the page's scrolling area, less what the page holds under it, measured in the page and measured again when the window, the header above it or the page's scroll change. A long board scrolls in the Gantt alone; the page does not scroll too. Under 320px of room the Gantt keeps 320px and the page scrolls, as before.
- Decided by: Benoit Tellier in chat, from a report on production (two scrollbars on the right of a Gantt with many tasks)
- Why: the box's height was the window's less a fixed 308px, which only held for the header it was measured with: opening the filter bar, or a taller header, pushed the Gantt past the page, which then scrolled with a second bar beside the Gantt's.
- Scope: `ds/Gantt` `GanttFrame` and the new `ds/useRoomToBottom`. The embed, which has no scrolling area of its own, keeps the window's height less 308px.

## 2026-12-10, [Product] Custom fields take a text, a percent, a link, people and a task

- Decision: adds to "Boards choose the fields of their tasks" five types of custom field, offered from the plainest: text, one line of 200 characters at most, without control characters or marks that turn the text around; percent, a whole number from 0 to 100 shown with a bar; link, an https address with a host (an IP address or a single-label host included: nothing fetches it), without credentials or spaces, kept with its host in punycode and opened in a new tab without referrer, checked again before it becomes a link; people, up to 20 people who need not be on the board, picked among those the person can see, each removable; task, one task of any board the writer can open, other than itself. A task field never shows on a card, and the panel shows its task as the dependencies do, without key or title for a reader who cannot open its board, or once it is archived or in the bin. On a card, a text shows its first 40 characters, a link its host, people their names. The filter offers set or empty for each. Choosing people notifies no one and does not make them follow the task.
- Decided by: Benoit Tellier in chat
- Why: boards asked for fields such as reviewers, a related task across projects, or a link to a specification, which the five first types could not hold. "Blocked by" stays a dependency: a task field blocks nothing, draws nothing in the Gantt, and checks no cycle.
- Scope: `CustomFieldDialog`, `FieldSettings`, `CustomFields`, `CustomFieldTexts`, `CustomFieldPickers`, `CustomFieldChips`, the task panel; on the backend, see "Text, percent, link, people and task values", which this entry is the main one of. The column heads sum number fields only; saved filters across boards still ignore custom fields.

## 2026-12-11, [UI] The board header shows its progress bar without an end date

- Decision: replaces, in "The board page and the task panel follow the designers' layout" (2026-12-08), "the progress bar shows in the header and the collapsed header only with one". A board with counted tasks shows its progress bar in the header, and the bar with its done share in the collapsed header, with or without an end date.
- Decided by: Khaled Ferjani in chat (Claude Code session), 2026-12-11, from epic [#1002](https://github.com/linagora/twake-tasks/issues/1002): the redesign improves the design without removing features
- Why: before the redesign every board with tasks showed its bar; the end date only gated it through an agent choice.
- Scope: the board header and its collapsed header. Board cards still show no progress ("Board cards show no progress", 2026-12-09).
