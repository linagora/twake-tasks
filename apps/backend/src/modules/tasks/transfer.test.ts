import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest'
import { createDb } from '../../infra/db.ts'
import {
  aUser,
  followersOf,
  joinBoard,
  startApp,
  type TestUser
} from '../../testing/app.ts'

interface Label {
  id: string
  name: string
}

interface Board {
  id: string
  project: { id: string }
  labels: Label[]
  sections: { id: string; name: string }[]
  tasks: {
    id: string
    key: string
    title: string
    sectionId: string | null
    parentId: string | null
    labels: Label[]
  }[]
}

let api: Awaited<ReturnType<typeof startApp>>
const { sql, db } = createDb(inject('databaseUrl'))

beforeAll(async () => {
  api = await startApp()
})

afterAll(async () => {
  await api.close()
  await sql.end()
})

async function aBoard(owner: TestUser, keyPrefix: string) {
  return (
    await api.as(owner).post('/boards', { name: keyPrefix, keyPrefix })
  ).json<Board>()
}

const load = async (user: TestUser, boardId: string) =>
  (await api.as(user).get(`/boards/${boardId}`)).json<Board>()

async function aTask(owner: TestUser, boardId: string, title: string) {
  return (
    await api
      .as(owner)
      .post(`/boards/${boardId}/tasks`, { sectionId: null, title })
  ).json<{ id: string }>().id
}

async function aLabel(owner: TestUser, boardId: string, name: string) {
  return (
    await api.as(owner).post(`/boards/${boardId}/labels`, { name })
  ).json<Label>().id
}

const labelTask = (
  owner: TestUser,
  boardId: string,
  taskId: string,
  labelIds: string[]
) =>
  api.as(owner).put(`/boards/${boardId}/tasks/${taskId}/labels`, { labelIds })

const names = (labels: Label[]) => labels.map(label => label.name).sort()

describe('moving a task to another board', () => {
  it('gives the task and its sub-tasks new keys, and finds them by the old ones', async () => {
    const owner = aUser()
    const design = await aBoard(owner, 'DES')
    const ops = await aBoard(owner, 'OPS')
    await aTask(owner, ops.id, 'Deploy')
    const logo = await aTask(owner, design.id, 'Logo')
    await api
      .as(owner)
      .post(`/boards/${design.id}/tasks`, { parentId: logo, title: 'Sketch' })
    const inProgress = ops.sections.find(
      section => section.name === 'In progress'
    )

    const moved = await api
      .as(owner)
      .post(`/boards/${design.id}/tasks/${logo}/transfer`, {
        boardId: ops.id,
        sectionId: inProgress?.id ?? null
      })

    expect(moved.statusCode).toBe(200)
    expect(moved.json()).toEqual({
      key: 'OPS-2',
      droppedAssignees: [],
      createdLabels: []
    })
    expect((await load(owner, design.id)).tasks).toEqual([])
    expect((await load(owner, ops.id)).tasks).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: logo,
          key: 'OPS-2',
          sectionId: inProgress?.id
        }),
        expect.objectContaining({ key: 'OPS-3', parentId: logo })
      ])
    )
    const found = await api.as(owner).get('/search?q=DES-1')
    expect(
      found.json<{ tasks: { id: string; key: string }[] }>().tasks
    ).toEqual([expect.objectContaining({ id: logo, key: 'OPS-2' })])
  })

  it('unassigns people who are not on the target board', async () => {
    const owner = aUser()
    const bob = aUser({ organizationId: owner.organizationId })
    const design = await aBoard(owner, 'DES')
    const ops = await aBoard(owner, 'OPS')
    const logo = await aTask(owner, design.id, 'Logo')
    await api.as(owner).post(`/boards/${design.id}/invites`, {
      email: bob.email,
      role: 'editor'
    })
    await api.as(bob).get('/boards')
    await api.as(owner).put(`/boards/${design.id}/tasks/${logo}/assignees`, {
      userIds: [owner.userId, bob.userId]
    })

    await api.as(owner).post(`/boards/${design.id}/tasks/${logo}/transfer`, {
      boardId: ops.id,
      sectionId: null
    })

    expect((await load(owner, ops.id)).tasks).toEqual([
      expect.objectContaining({
        assignees: [
          { userId: owner.userId, email: owner.email, name: null, avatar: null }
        ]
      })
    ])
  })

  it('names the people it unassigns in the history', async () => {
    const owner = aUser()
    const bob = aUser({
      organizationId: owner.organizationId,
      name: 'Bob Durand'
    })
    const design = await aBoard(owner, 'DES')
    const ops = await aBoard(owner, 'OPS')
    const logo = await aTask(owner, design.id, 'Logo')
    await joinBoard(db, owner, design.id, bob, 'editor')
    await api.as(bob).get('/boards')
    await api.as(owner).put(`/boards/${design.id}/tasks/${logo}/assignees`, {
      userIds: [bob.userId]
    })

    await api.as(owner).post(`/boards/${design.id}/tasks/${logo}/transfer`, {
      boardId: ops.id,
      sectionId: null
    })

    const { entries } = (
      await api.as(owner).get(`/boards/${ops.id}/tasks/${logo}/history`)
    ).json<{ entries: { field: string; to: unknown; name: string | null }[] }>()
    expect(
      entries
        .filter(entry => entry.field === 'assignees')
        .map(entry => [
          entry.to === null ? 'unassigned' : 'assigned',
          entry.name
        ])
    ).toEqual([
      ['unassigned', 'Bob Durand'],
      ['assigned', 'Bob Durand']
    ])
  })

  it('names who edited and commented on it, once they are not on the board', async () => {
    const owner = aUser()
    const bob = aUser({
      organizationId: owner.organizationId,
      name: 'Bob Durand'
    })
    const design = await aBoard(owner, 'DES')
    const ops = await aBoard(owner, 'OPS')
    const logo = await aTask(owner, design.id, 'Logo')
    await joinBoard(db, owner, design.id, bob, 'editor')
    await api.as(bob).get('/boards')
    await api
      .as(bob)
      .patch(`/boards/${design.id}/tasks/${logo}`, { title: 'New logo' })
    await api
      .as(bob)
      .post(`/boards/${design.id}/tasks/${logo}/comments`, { body: 'Done' })

    await api.as(owner).post(`/boards/${design.id}/tasks/${logo}/transfer`, {
      boardId: ops.id,
      sectionId: null
    })

    const task = `/boards/${ops.id}/tasks/${logo}`
    const { entries } = (await api.as(owner).get(`${task}/history`)).json<{
      entries: { field: string; actor: { name: string | null } }[]
    }>()
    const { comments } = (await api.as(owner).get(`${task}/comments`)).json<{
      comments: { author: { name: string | null } }[]
    }>()
    expect(
      entries
        .filter(entry => entry.field === 'title')
        .map(entry => entry.actor.name)
    ).toEqual(['Bob Durand'])
    expect(comments.map(comment => comment.author.name)).toEqual(['Bob Durand'])
  })

  describe('followers', () => {
    async function aFollowedTree() {
      const owner = aUser()
      const bob = aUser({ organizationId: owner.organizationId })
      const carol = aUser({ organizationId: owner.organizationId })
      const design = await aBoard(owner, 'DES')
      const ops = await aBoard(owner, 'OPS')
      await joinBoard(db, owner, design.id, bob, 'editor')
      await joinBoard(db, owner, design.id, carol, 'editor')
      await joinBoard(db, owner, ops.id, carol, 'viewer')
      // In a section, so that leaving it for the other board is a change
      // the followers are notified of.
      const section = design.sections[0]
      if (!section) throw new Error('no section')
      const logo = (
        await api.as(owner).post(`/boards/${design.id}/tasks`, {
          sectionId: section.id,
          title: 'Logo'
        })
      ).json<{ id: string }>().id
      const sketch = (
        await api.as(owner).post(`/boards/${design.id}/tasks`, {
          title: 'Sketch',
          parentId: logo
        })
      ).json<{ id: string }>().id
      for (const task of [logo, sketch]) {
        for (const user of [bob, carol]) {
          await api.as(user).put(`/boards/${design.id}/tasks/${task}/follow`)
        }
      }
      return { owner, bob, carol, design, ops, logo, sketch }
    }

    it('stops people without access to the target following the task and its sub-tasks', async () => {
      const { owner, bob, carol, design, ops, logo, sketch } =
        await aFollowedTree()

      await api.as(owner).post(`/boards/${design.id}/tasks/${logo}/transfer`, {
        boardId: ops.id,
        sectionId: null
      })

      expect(await followersOf(db, owner, logo)).toEqual(
        [owner.userId, carol.userId].sort()
      )
      expect(await followersOf(db, owner, sketch)).toEqual(
        [owner.userId, carol.userId].sort()
      )
      expect(await followersOf(db, owner, logo)).not.toContain(bob.userId)
    })

    it('keeps everyone following when the boards share a project', async () => {
      const { owner, bob, design, logo } = await aFollowedTree()
      const sister = (
        await api.as(owner).post('/boards', {
          name: 'Ops',
          keyPrefix: 'SIS',
          projectId: design.project.id
        })
      ).json<Board>()

      await api.as(owner).post(`/boards/${design.id}/tasks/${logo}/transfer`, {
        boardId: sister.id,
        sectionId: null
      })

      expect(await followersOf(db, owner, logo)).toContain(bob.userId)
    })

    it('does not notify the people it stopped following of later changes', async () => {
      const { owner, bob, carol, design, ops, logo } = await aFollowedTree()
      await api.as(owner).post(`/boards/${design.id}/tasks/${logo}/transfer`, {
        boardId: ops.id,
        sectionId: null
      })

      await api.as(owner).patch(`/boards/${ops.id}/tasks/${logo}`, {
        title: 'New logo'
      })

      const inboxOf = async (user: TestUser) =>
        (await api.as(user).get('/notifications')).json<{
          notifications: { taskId: string; reason: string }[]
        }>().notifications
      expect(await inboxOf(carol)).toContainEqual(
        expect.objectContaining({ taskId: logo, reason: 'following' })
      )
      expect(
        (await inboxOf(bob)).filter(entry => entry.taskId === logo)
      ).toEqual([])
    })
  })

  describe('labels', () => {
    async function aLabeledTask(owner: TestUser) {
      const design = await aBoard(owner, 'DES')
      const ops = await aBoard(owner, 'OPS')
      const logo = await aTask(owner, design.id, 'Logo')
      const sketch = (
        await api.as(owner).post(`/boards/${design.id}/tasks`, {
          parentId: logo,
          title: 'Sketch'
        })
      ).json<{ id: string }>().id
      const urgent = await aLabel(owner, design.id, 'Urgent')
      const brand = await aLabel(owner, design.id, 'Brand')
      await labelTask(owner, design.id, logo, [urgent, brand])
      await labelTask(owner, design.id, sketch, [brand])
      return { design, ops, logo, sketch }
    }

    it('attaches a label to the one of the same name in the other project, and creates the missing ones', async () => {
      const owner = aUser()
      const { design, ops, logo, sketch } = await aLabeledTask(owner)
      const existing = await aLabel(owner, ops.id, 'Urgent')

      const moved = await api
        .as(owner)
        .post(`/boards/${design.id}/tasks/${logo}/transfer`, {
          boardId: ops.id,
          sectionId: null
        })

      expect(moved.json()).toMatchObject({ createdLabels: ['Brand'] })
      const board = await load(owner, ops.id)
      expect(names(board.labels)).toEqual(['Brand', 'Urgent'])
      expect(board.labels.find(label => label.name === 'Urgent')?.id).toBe(
        existing
      )
      const byId = (id: string) => board.tasks.find(task => task.id === id)
      expect(names(byId(logo)?.labels ?? [])).toEqual(['Brand', 'Urgent'])
      expect(names(byId(sketch)?.labels ?? [])).toEqual(['Brand'])
      expect(byId(logo)?.labels.map(label => label.id)).toEqual(
        expect.arrayContaining(board.labels.map(label => label.id))
      )
      expect(names((await load(owner, design.id)).labels)).toEqual([
        'Brand',
        'Urgent'
      ])
    })

    it('creates a missing label in the colour it had', async () => {
      const owner = aUser()
      const design = await aBoard(owner, 'DES')
      const ops = await aBoard(owner, 'OPS')
      const logo = await aTask(owner, design.id, 'Logo')
      const brand = (
        await api.as(owner).post(`/boards/${design.id}/labels`, {
          name: 'Brand',
          color: '#7E57E3'
        })
      ).json<Label>().id
      await labelTask(owner, design.id, logo, [brand])

      await api.as(owner).post(`/boards/${design.id}/tasks/${logo}/transfer`, {
        boardId: ops.id,
        sectionId: null
      })

      expect((await load(owner, ops.id)).labels).toMatchObject([
        { name: 'Brand', color: '#7E57E3' }
      ])
    })

    it('attaches a label to the one whose name differs only by case', async () => {
      const owner = aUser()
      const { design, ops, logo } = await aLabeledTask(owner)
      const existing = await aLabel(owner, ops.id, 'urgent')
      const target = { boardId: ops.id, sectionId: null }

      const preview = await api
        .as(owner)
        .post(`/boards/${design.id}/tasks/${logo}/transfer/preview`, target)
      await api
        .as(owner)
        .post(`/boards/${design.id}/tasks/${logo}/transfer`, target)

      expect(preview.json()).toMatchObject({ createdLabels: ['Brand'] })
      const board = await load(owner, ops.id)
      expect(names(board.labels)).toEqual(['Brand', 'urgent'])
      expect(
        board.tasks
          .find(task => task.id === logo)
          ?.labels.find(label => label.name === 'urgent')?.id
      ).toBe(existing)
    })

    it('records the move once, on the task moved, and not the labels that follow it', async () => {
      const owner = aUser()
      const { design, ops, logo, sketch } = await aLabeledTask(owner)
      const inProgress = ops.sections.find(
        section => section.name === 'In progress'
      )

      await api.as(owner).post(`/boards/${design.id}/tasks/${logo}/transfer`, {
        boardId: ops.id,
        sectionId: inProgress?.id ?? null
      })

      const historyOf = async (taskId: string) =>
        (
          await api.as(owner).get(`/boards/${ops.id}/tasks/${taskId}/history`)
        ).json<{ entries: { field: string; from: unknown; to: unknown }[] }>()
          .entries
      const move = {
        field: 'board',
        from: { id: design.id, name: 'DES' },
        to: { id: ops.id, name: 'OPS' }
      }
      const logoHistory = await historyOf(logo)
      expect(logoHistory[0]).toMatchObject(move)
      expect(logoHistory.map(entry => entry.field)).toEqual([
        'board',
        'labels',
        'labels',
        'created'
      ])
      expect((await historyOf(sketch)).map(entry => entry.field)).toEqual([
        'labels',
        'created'
      ])
    })

    it('keeps the labels when the other board is in the same project', async () => {
      const owner = aUser()
      const design = await aBoard(owner, 'DES')
      const ops = (
        await api.as(owner).post('/boards', {
          name: 'Ops',
          keyPrefix: 'OPS',
          projectId: design.project.id
        })
      ).json<Board>()
      const logo = await aTask(owner, design.id, 'Logo')
      const urgent = await aLabel(owner, design.id, 'Urgent')
      await labelTask(owner, design.id, logo, [urgent])

      const moved = await api
        .as(owner)
        .post(`/boards/${design.id}/tasks/${logo}/transfer`, {
          boardId: ops.id,
          sectionId: null
        })

      expect(moved.json()).toMatchObject({ createdLabels: [] })
      expect((await load(owner, ops.id)).tasks[0]?.labels).toEqual([
        { id: urgent, name: 'Urgent', color: null }
      ])
    })

    it('previews exactly what the move then does', async () => {
      const owner = aUser()
      const bob = aUser({ organizationId: owner.organizationId })
      const { design, ops, logo, sketch } = await aLabeledTask(owner)
      await aLabel(owner, ops.id, 'Urgent')
      await api.as(owner).post(`/boards/${design.id}/invites`, {
        email: bob.email,
        role: 'editor'
      })
      await api.as(bob).get('/boards')
      await api
        .as(owner)
        .put(`/boards/${design.id}/tasks/${sketch}/assignees`, {
          userIds: [owner.userId, bob.userId]
        })
      const target = { boardId: ops.id, sectionId: null }

      const preview = await api
        .as(owner)
        .post(`/boards/${design.id}/tasks/${logo}/transfer/preview`, target)
      const unchanged = await load(owner, design.id)
      const opsBefore = await load(owner, ops.id)
      const moved = await api
        .as(owner)
        .post(`/boards/${design.id}/tasks/${logo}/transfer`, target)

      expect(preview.statusCode).toBe(200)
      expect(preview.json()).toEqual({
        droppedAssignees: [
          { userId: bob.userId, email: bob.email, name: null }
        ],
        createdLabels: ['Brand']
      })
      expect(unchanged.tasks).toHaveLength(2)
      expect(names(unchanged.tasks[0]?.labels ?? [])).not.toEqual([])
      expect(opsBefore.tasks).toEqual([])
      expect(names(opsBefore.labels)).toEqual(['Urgent'])
      expect(moved.json()).toMatchObject(preview.json())
      const after = await load(owner, ops.id)
      expect(after.tasks).toHaveLength(2)
      expect(names(after.labels)).toEqual(['Brand', 'Urgent'])
    })

    it('previews nothing to lose when the boards share a project', async () => {
      const owner = aUser()
      const design = await aBoard(owner, 'DES')
      const ops = (
        await api.as(owner).post('/boards', {
          name: 'Ops',
          keyPrefix: 'OPS',
          projectId: design.project.id
        })
      ).json<Board>()
      const logo = await aTask(owner, design.id, 'Logo')
      await labelTask(owner, design.id, logo, [
        await aLabel(owner, design.id, 'Urgent')
      ])

      const preview = await api
        .as(owner)
        .post(`/boards/${design.id}/tasks/${logo}/transfer/preview`, {
          boardId: ops.id,
          sectionId: null
        })

      expect(preview.json()).toEqual({
        droppedAssignees: [],
        createdLabels: []
      })
    })

    it('refuses the preview as it refuses the move', async () => {
      const owner = aUser()
      const stranger = aUser({ organizationId: owner.organizationId })
      const design = await aBoard(owner, 'DES')
      const theirs = await aBoard(stranger, 'OPS')
      const logo = await aTask(owner, design.id, 'Logo')
      const preview = (user: TestUser, boardId: string) =>
        api
          .as(user)
          .post(`/boards/${design.id}/tasks/${logo}/transfer/preview`, {
            boardId,
            sectionId: null
          })

      expect((await preview(owner, theirs.id)).statusCode).toBe(404)
      expect((await preview(owner, design.id)).statusCode).toBe(400)
      expect((await preview(stranger, theirs.id)).statusCode).toBe(404)
    })

    it('refuses the preview to someone who only views the target', async () => {
      const owner = aUser()
      const viewer = aUser({ organizationId: owner.organizationId })
      const design = await aBoard(viewer, 'DES')
      const ops = await aBoard(owner, 'OPS')
      await joinBoard(db, owner, ops.id, viewer, 'viewer')
      const logo = await aTask(viewer, design.id, 'Logo')
      await labelTask(viewer, design.id, logo, [
        await aLabel(viewer, design.id, 'Urgent')
      ])

      const preview = await api
        .as(viewer)
        .post(`/boards/${design.id}/tasks/${logo}/transfer/preview`, {
          boardId: ops.id,
          sectionId: null
        })

      expect(preview.statusCode).toBe(403)
      expect((await load(owner, ops.id)).labels).toEqual([])
    })

    it('does not create labels in a project the mover only views', async () => {
      const owner = aUser()
      const viewer = aUser({ organizationId: owner.organizationId })
      const design = await aBoard(viewer, 'DES')
      const ops = await aBoard(owner, 'OPS')
      await joinBoard(db, owner, ops.id, viewer, 'viewer')
      const logo = await aTask(viewer, design.id, 'Logo')
      await labelTask(viewer, design.id, logo, [
        await aLabel(viewer, design.id, 'Urgent')
      ])

      const moved = await api
        .as(viewer)
        .post(`/boards/${design.id}/tasks/${logo}/transfer`, {
          boardId: ops.id,
          sectionId: null
        })

      expect(moved.statusCode).toBe(403)
      expect((await load(owner, ops.id)).labels).toEqual([])
    })
  })

  it('needs editor rights on both boards', async () => {
    const owner = aUser()
    const stranger = aUser({ organizationId: owner.organizationId })
    const design = await aBoard(owner, 'DES')
    const theirs = await aBoard(stranger, 'OPS')
    const logo = await aTask(owner, design.id, 'Logo')

    const moved = await api
      .as(owner)
      .post(`/boards/${design.id}/tasks/${logo}/transfer`, {
        boardId: theirs.id,
        sectionId: null
      })

    expect(moved.statusCode).toBe(404)
    expect((await load(owner, design.id)).tasks).toHaveLength(1)
  })

  it('refuses a sub-task, the same board and a section of another board', async () => {
    const owner = aUser()
    const design = await aBoard(owner, 'DES')
    const ops = await aBoard(owner, 'OPS')
    const logo = await aTask(owner, design.id, 'Logo')
    const sketch = (
      await api
        .as(owner)
        .post(`/boards/${design.id}/tasks`, { parentId: logo, title: 'Sketch' })
    ).json<{ id: string }>().id
    const transfer = (taskId: string, body: object) =>
      api.as(owner).post(`/boards/${design.id}/tasks/${taskId}/transfer`, body)

    expect(
      (await transfer(sketch, { boardId: ops.id, sectionId: null })).statusCode
    ).toBe(400)
    expect(
      (await transfer(logo, { boardId: design.id, sectionId: null })).statusCode
    ).toBe(400)
    expect(
      (
        await transfer(logo, {
          boardId: ops.id,
          sectionId: design.sections[0]?.id
        })
      ).statusCode
    ).toBe(400)
  })

  it('moves tasks between two boards in opposite directions at once', async () => {
    const owner = aUser()
    const design = await aBoard(owner, 'DES')
    const ops = await aBoard(owner, 'OPS')
    const transfer = (from: string, to: string, taskId: string) =>
      api.as(owner).post(`/boards/${from}/tasks/${taskId}/transfer`, {
        boardId: to,
        sectionId: null
      })

    for (let round = 0; round < 5; round++) {
      const logo = await aTask(owner, design.id, 'Logo')
      const deploy = await aTask(owner, ops.id, 'Deploy')
      const moves = await Promise.all([
        transfer(design.id, ops.id, logo),
        transfer(ops.id, design.id, deploy)
      ])
      expect(moves.map(move => move.statusCode)).toEqual([200, 200])
    }
  })
})
