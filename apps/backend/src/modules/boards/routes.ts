import {
  backgroundChoice,
  backgroundImageParams,
  binnedBoardsResponse,
  boardFieldSettings,
  boardParams,
  boardRename,
  boardChangesQuery,
  boardEndDate,
  boardIcon,
  boardChangesResponse,
  boardResponse,
  boardsQuery,
  boardsResponse,
  customField,
  customFieldChanges,
  customFieldParams,
  fieldPeopleQuery,
  fieldPeopleResponse,
  fieldUsageResponse,
  fieldValueChange,
  keyPrefixParams,
  labelChanges,
  labeling,
  labelParams,
  layoutChoice,
  newBoard,
  newCustomField,
  newLabel,
  newSection,
  sectionChanges,
  sectionDeletion,
  sectionMove,
  sectionParams,
  taskFieldParams,
  taskParams,
  zoneQuery
} from '@twake-tasks/api-contract'
import type * as wire from '@twake-tasks/api-contract'
import type { FastifyRequest } from 'fastify'
import type { Db } from '../../infra/db.ts'
import type { HttpServer } from '../../infra/http.ts'
import {
  defineRoute,
  registerRoutes,
  type DeclaredRoute
} from '../../infra/route.ts'
import type { Identity, RequireIdentity } from '../auth/index.ts'
import { REFUSAL_STATUS } from '../../refusalStatus.ts'
import type { Refusal } from '../kernel/index.ts'
import { accessChecks } from './access.ts'
import {
  BACKGROUND_TYPES,
  createBackgroundStore,
  MAX_BACKGROUND_BYTES
} from './backgrounds.ts'
import { createFieldStore } from './fields.ts'
import { createLabelStore } from './labels.ts'
import { createLayoutStore } from './layouts.ts'
import { completionsOf } from './progress.ts'
import type * as db from './schema.ts'
import { createSectionStore } from './sections.ts'
import { INBOX_KEY_PREFIX } from './keyPrefixes.ts'
import { createBoardStore } from './store.ts'

type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false
type Assert<T extends true> = T
type Values<T extends readonly string[]> = T[number]

// The contract declares its own enums, so tsc fails here when they drift.
/** @public */
export type ContractMatchesBackend = [
  Assert<
    Same<
      Values<typeof wire.MEMBER_ROLES>,
      (typeof db.memberRole.enumValues)[number]
    >
  >,
  Assert<
    Same<
      Values<typeof wire.SECTION_CATEGORIES>,
      (typeof db.sectionCategory.enumValues)[number]
    >
  >,
  Assert<
    Same<
      Values<typeof wire.DURATION_UNITS>,
      (typeof db.durationUnit.enumValues)[number]
    >
  >,
  Assert<
    Same<
      Values<typeof wire.RECURRENCE_UNITS>,
      (typeof db.recurrenceUnit.enumValues)[number]
    >
  >,
  Assert<Same<Values<typeof wire.LAYOUTS>, Values<typeof db.LAYOUTS>>>,
  Assert<Same<Values<typeof wire.BACKGROUNDS>, Values<typeof db.BACKGROUNDS>>>,
  Assert<
    Same<Values<typeof wire.FIELD_DISPLAYS>, Values<typeof db.FIELD_DISPLAYS>>
  >,
  Assert<
    Same<
      Values<typeof wire.COLUMN_AGGREGATES>,
      Values<typeof db.COLUMN_AGGREGATES>
    >
  >,
  Assert<
    Same<
      Values<typeof wire.CUSTOM_FIELD_TYPES>,
      Values<typeof db.CUSTOM_FIELD_TYPES>
    >
  >,
  Assert<
    Same<
      Exclude<
        (typeof wire.REFUSALS)['options'][number],
        'invalid_request' | 'unavailable' | 'server_error'
      >,
      Refusal
    >
  >
]

type BoardRoute = DeclaredRoute<Identity, Refusal | 'invalid_request'>

const self = { on: 'self' } as const
const viewer = { on: 'board', role: 'viewer' } as const
const editor = { on: 'board', role: 'editor' } as const
const admin = { on: 'board', role: 'admin' } as const
const binnedAdmin = { ...admin, binned: true } as const

export function registerBoards(
  app: HttpServer,
  deps: {
    db: Db
    requireIdentity: RequireIdentity
  }
): BoardRoute[] {
  const store = createBoardStore(deps.db)
  const sectionStore = createSectionStore(deps.db)
  const labelStore = createLabelStore(deps.db)
  const layoutStore = createLayoutStore(deps.db)
  const backgroundStore = createBackgroundStore(deps.db)
  const fieldStore = createFieldStore(deps.db)

  // The picture comes as is, its type in the content type.
  app.addContentTypeParser(
    BACKGROUND_TYPES,
    { parseAs: 'buffer', bodyLimit: MAX_BACKGROUND_BYTES },
    (_request, body, done) => {
      done(null, body)
    }
  )
  const routing = {
    requireIdentity: deps.requireIdentity,
    identify: (request: FastifyRequest) => request.identity,
    refusalStatus: REFUSAL_STATUS,
    ...accessChecks(deps.db)
  }

  const routes: BoardRoute[] = [
    ...(
      [
        ['archive', true],
        ['unarchive', false]
      ] as const
    ).map(([path, archived]): BoardRoute =>
      defineRoute({
        method: 'POST',
        url: `/boards/:boardId/${path}`,
        access: admin,
        params: boardParams,
        status: 204,
        handler: ({ identity, params }) =>
          store.setBoardArchived(identity, params.boardId, archived)
      })
    ),
    defineRoute({
      method: 'DELETE',
      url: '/boards/:boardId',
      access: admin,
      params: boardParams,
      status: 204,
      handler: ({ identity, params }) =>
        store.setBoardBinned(identity, params.boardId, true)
    }),
    defineRoute({
      method: 'GET',
      url: '/bin/boards',
      access: self,
      response: binnedBoardsResponse,
      handler: async ({ identity }) => ({
        ok: true,
        value: { boards: await store.listBinnedBoards(identity) }
      })
    }),
    defineRoute({
      method: 'POST',
      url: '/bin/boards/:boardId/restore',
      access: binnedAdmin,
      params: boardParams,
      status: 204,
      handler: ({ identity, params }) =>
        store.setBoardBinned(identity, params.boardId, false)
    }),
    defineRoute({
      method: 'DELETE',
      url: '/bin/boards/:boardId',
      access: binnedAdmin,
      params: boardParams,
      status: 204,
      handler: ({ identity, params }) =>
        store.deleteBoardForGood(identity, params.boardId)
    }),
    defineRoute({
      method: 'GET',
      url: '/boards',
      access: self,
      query: boardsQuery,
      response: boardsResponse,
      handler: async ({ identity, query }) => ({
        ok: true,
        value: { boards: await store.listBoards(identity, query.zone ?? null) }
      })
    }),
    defineRoute({
      method: 'GET',
      url: '/boards/:boardId',
      access: viewer,
      params: boardParams,
      response: boardResponse,
      handler: async ({ identity, params }) => {
        const board = await store.getBoard(identity, params.boardId)
        return board
          ? { ok: true, value: board }
          : { ok: false, error: 'not_found' }
      }
    }),
    defineRoute({
      method: 'GET',
      url: '/boards/:boardId/changes',
      access: viewer,
      params: boardParams,
      query: boardChangesQuery,
      response: boardChangesResponse,
      handler: async ({ identity, params, query }) => {
        const changes = await store.getBoardChanges(
          identity,
          params.boardId,
          query.since
        )
        return changes
          ? { ok: true, value: changes }
          : { ok: false, error: 'not_found' }
      }
    }),
    defineRoute({
      method: 'GET',
      url: '/boards/:boardId/progress',
      access: viewer,
      params: boardParams,
      query: zoneQuery,
      handler: ({ identity, params, query }) =>
        completionsOf(deps.db, identity, params.boardId, query.zone)
    }),
    defineRoute({
      method: 'GET',
      url: '/key-prefixes/:keyPrefix',
      access: self,
      params: keyPrefixParams,
      handler: async ({ identity, params }) => ({
        ok: true,
        value: await store.keyPrefixFor(identity, params.keyPrefix)
      })
    }),
    defineRoute({
      method: 'POST',
      url: '/boards',
      // An admin of the project it is made in, if any.
      access: self,
      body: newBoard,
      status: 201,
      handler: ({ identity, body }) =>
        body.keyPrefix === INBOX_KEY_PREFIX
          ? Promise.resolve({ ok: false, error: 'key_prefix_taken' })
          : store.createBoard(identity, body)
    }),
    defineRoute({
      method: 'PATCH',
      url: '/boards/:boardId',
      access: admin,
      params: boardParams,
      body: boardRename,
      status: 204,
      handler: ({ identity, params, body }) =>
        store.renameBoard(identity, params.boardId, body.name)
    }),
    ...(
      [
        ['PUT', true],
        ['DELETE', false]
      ] as const
    ).map(([method, favorite]): BoardRoute =>
      defineRoute({
        method,
        url: '/boards/:boardId/favorite',
        access: viewer,
        params: boardParams,
        status: 204,
        handler: async ({ identity, params }) =>
          (await store.setFavorite(identity, params.boardId, favorite))
            ? { ok: true, value: null }
            : { ok: false, error: 'not_found' }
      })
    ),
    ...(
      [
        ['PUT', true],
        ['DELETE', false]
      ] as const
    ).map(([method, on]): BoardRoute =>
      defineRoute({
        method,
        url: '/boards/:boardId/board-template',
        access: admin,
        params: boardParams,
        status: 204,
        handler: ({ identity, params }) =>
          store.setBoardTemplate(identity, params.boardId, on)
      })
    ),
    defineRoute({
      method: 'PUT',
      url: '/boards/:boardId/end-date',
      access: admin,
      params: boardParams,
      body: boardEndDate,
      status: 204,
      handler: ({ identity, params, body }) =>
        store.setEndDate(identity, params.boardId, body.endDate)
    }),
    defineRoute({
      method: 'PUT',
      url: '/boards/:boardId/icon',
      access: admin,
      params: boardParams,
      body: boardIcon,
      status: 204,
      handler: ({ identity, params, body }) =>
        store.setIcon(identity, params.boardId, body.icon)
    }),
    ...(
      [
        ['/boards/:boardId/layout', 'setLayout', viewer],
        ['/boards/:boardId/default-layout', 'setDefaultLayout', admin]
      ] as const
    ).map(([url, set, access]): BoardRoute =>
      defineRoute({
        method: 'PUT',
        url,
        access,
        params: boardParams,
        body: layoutChoice,
        status: 204,
        handler: ({ identity, params, body }) =>
          layoutStore[set](identity, params.boardId, body.layout)
      })
    ),
    defineRoute({
      method: 'POST',
      url: '/boards/:boardId/labels',
      access: editor,
      params: boardParams,
      body: newLabel,
      status: 201,
      handler: ({ identity, params, body }) =>
        labelStore.createLabel(identity, params.boardId, body)
    }),
    defineRoute({
      method: 'PATCH',
      url: '/boards/:boardId/labels/:labelId',
      access: editor,
      params: labelParams,
      body: labelChanges,
      handler: ({ identity, params, body }) =>
        labelStore.editLabel(identity, params.boardId, params.labelId, body)
    }),
    defineRoute({
      method: 'DELETE',
      url: '/boards/:boardId/labels/:labelId',
      access: editor,
      params: labelParams,
      status: 204,
      handler: ({ identity, params }) =>
        labelStore.deleteLabel(identity, params.boardId, params.labelId)
    }),
    defineRoute({
      method: 'PUT',
      url: '/boards/:boardId/tasks/:taskId/labels',
      access: editor,
      params: taskParams,
      body: labeling,
      status: 204,
      handler: ({ identity, params, body }) =>
        labelStore.setLabels(
          identity,
          params.boardId,
          params.taskId,
          body.labelIds
        )
    }),
    defineRoute({
      method: 'PATCH',
      url: '/boards/:boardId/fields',
      access: admin,
      params: boardParams,
      body: boardFieldSettings,
      status: 204,
      handler: ({ identity, params, body }) =>
        fieldStore.setFieldSettings(identity, params.boardId, body)
    }),
    defineRoute({
      method: 'POST',
      url: '/boards/:boardId/custom-fields',
      access: admin,
      params: boardParams,
      body: newCustomField,
      status: 201,
      response: customField,
      handler: ({ identity, params, body }) =>
        fieldStore.createField(identity, params.boardId, body)
    }),
    defineRoute({
      method: 'PATCH',
      url: '/boards/:boardId/custom-fields/:fieldId',
      access: admin,
      params: customFieldParams,
      body: customFieldChanges,
      response: customField,
      handler: ({ identity, params, body }) =>
        fieldStore.editField(identity, params.boardId, params.fieldId, body)
    }),
    defineRoute({
      method: 'DELETE',
      url: '/boards/:boardId/custom-fields/:fieldId',
      access: admin,
      params: customFieldParams,
      status: 204,
      handler: ({ identity, params }) =>
        fieldStore.deleteField(identity, params.boardId, params.fieldId)
    }),
    defineRoute({
      method: 'GET',
      url: '/boards/:boardId/custom-fields/:fieldId/usage',
      access: admin,
      params: customFieldParams,
      response: fieldUsageResponse,
      handler: ({ identity, params }) =>
        fieldStore.fieldUsage(identity, params.boardId, params.fieldId)
    }),
    defineRoute({
      method: 'GET',
      url: '/boards/:boardId/custom-fields/:fieldId/people',
      access: editor,
      params: customFieldParams,
      query: fieldPeopleQuery,
      response: fieldPeopleResponse,
      handler: ({ identity, params, query }) =>
        fieldStore.fieldPeople(
          identity,
          params.boardId,
          params.fieldId,
          query.q
        )
    }),
    defineRoute({
      method: 'PUT',
      url: '/boards/:boardId/tasks/:taskId/fields/:fieldId',
      access: editor,
      params: taskFieldParams,
      body: fieldValueChange,
      status: 204,
      handler: ({ identity, params, body }) =>
        fieldStore.setFieldValue(
          identity,
          params.boardId,
          params.taskId,
          params.fieldId,
          body.value
        )
    }),
    defineRoute({
      method: 'POST',
      url: '/boards/:boardId/sections',
      access: admin,
      params: boardParams,
      body: newSection,
      status: 201,
      handler: ({ identity, params, body }) =>
        sectionStore.createSection(identity, params.boardId, body)
    }),
    defineRoute({
      method: 'PATCH',
      url: '/boards/:boardId/sections/:sectionId',
      access: admin,
      params: sectionParams,
      body: sectionChanges,
      status: 204,
      handler: ({ identity, params, body }) =>
        sectionStore.editSection(
          identity,
          params.boardId,
          params.sectionId,
          body
        )
    }),
    defineRoute({
      method: 'POST',
      url: '/boards/:boardId/sections/:sectionId/move',
      access: admin,
      params: sectionParams,
      body: sectionMove,
      status: 204,
      handler: ({ identity, params, body }) =>
        sectionStore.moveSection(
          identity,
          params.boardId,
          params.sectionId,
          body
        )
    }),
    defineRoute({
      method: 'DELETE',
      url: '/boards/:boardId/sections/:sectionId',
      access: admin,
      params: sectionParams,
      // A delete may come without a body.
      body: sectionDeletion.nullish(),
      status: 204,
      handler: ({ identity, params, body }) =>
        sectionStore.deleteSection(
          identity,
          params.boardId,
          params.sectionId,
          body?.tasksTo
        )
    }),
    defineRoute({
      method: 'PUT',
      url: '/boards/:boardId/background',
      access: admin,
      params: boardParams,
      body: backgroundChoice,
      status: 204,
      handler: ({ identity, params, body }) =>
        'color' in body
          ? backgroundStore.setBackgroundColor(
              identity,
              params.boardId,
              body.color
            )
          : backgroundStore.setBackground(
              identity,
              params.boardId,
              body.background
            )
    }),
    defineRoute({
      method: 'PUT',
      url: '/boards/:boardId/background/image',
      access: admin,
      params: boardParams,
      status: 201,
      handler: async ({ identity, params, http: { request } }) => {
        const contentType = request.headers['content-type'] ?? ''
        if (
          !BACKGROUND_TYPES.includes(contentType) ||
          !Buffer.isBuffer(request.body) ||
          request.body.length === 0
        ) {
          return { ok: false, error: 'invalid_request' }
        }
        return backgroundStore.setBackgroundImage(
          identity,
          params.boardId,
          contentType,
          request.body
        )
      }
    }),
    // Each picture has its own id, so it never changes once fetched.
    defineRoute({
      method: 'GET',
      url: '/boards/:boardId/background/:imageId',
      access: viewer,
      params: backgroundImageParams,
      handler: async ({ identity, params, http: { reply } }) => {
        const image = await backgroundStore.backgroundImage(
          identity,
          params.boardId,
          params.imageId
        )
        if (!image) return { ok: false, error: 'not_found' }
        await reply
          .header('cache-control', 'private, max-age=31536000, immutable')
          .header('x-content-type-options', 'nosniff')
          .type(image.contentType)
          .send(image.body)
        return { ok: true, value: null }
      }
    })
  ]
  registerRoutes(app, routing, routes)
  return routes
}
