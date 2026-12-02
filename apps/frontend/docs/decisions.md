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

## 2026-11-27, [Product] Other apps create a task with the intent CREATE io.cozy.tasks

- Decision: the frontend serves the cozy-stack intent `CREATE io.cozy.tasks` on `/intents`: the data `{ title?, description? }` fills the new task form, and the client gets `{ id, key, title, url }` once the task is saved, or `null`. A text over the API's limit is cut to it. A task saved without all its details, then closed, is given to the client, never `null`. Closing a filled form still asks to confirm.
- Decided by: agent (ToM-Private#13, manual task creation from Twake Chat), to be confirmed by Khaled Ferjani
- Why: the person creates the task where the request was written, with the whole form; a `null` for a task that exists would make a duplicate.
- Scope: the manifest, the frontend's `/intents` page; no backend change. The doctype name is to be confirmed.

## 2026-11-27, [Infra] Any app may frame the intents page unless a list narrows it

- Decision: `/intents` and `/intents/callback` answer `frame-ancestors *` by default, and `'self'` plus the hosts of `CSP_INTENT_FRAME_ANCESTORS` when it is set. The page itself refuses a frame the intent does not allow. It signs in with `prompt=none` in a hidden frame and never redirects to the SSO.
- Decided by: agent (ToM-Private#13), following Twake Calendar's intents page, to be confirmed by Khaled Ferjani
- Why: the apps that may ask differ by workplace, and cozy-stack states them in each intent.
- Scope: the frontend's nginx headers and sign-in.
