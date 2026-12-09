import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type MockInstance
} from 'vitest'

import { ApiError } from '@/application/boards'
import type { Board } from '@/domain/board'
import { findEmptyState } from '@/testing/emptyState'
import { aBoard, aProject, aTask, fakeBoardsApi } from '@/testing/fakeBoardsApi'
import { renderBrowserRoute, renderRoute } from '@/testing/renderWithProviders'
import {
  connectTwakeSpace,
  disconnectTwakeSpace,
  getTwakeSpace
} from '@/ui/embed/twakeSpace'

const SPACE = 'https://space.example.com'
const roadmap = aProject({ name: 'Roadmap', managed: true })

function projectBoardsApi(boards: Board[]) {
  const boardsApi = fakeBoardsApi(boards)
  boardsApi.projects.push({ ...roadmap, role: 'editor' })
  return boardsApi
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('the embedded view', () => {
  it("lists a project's boards, without the app's navigation", async () => {
    renderRoute(`/embed/projects/${roadmap.id}`, {
      boardsApi: projectBoardsApi([
        aBoard({ name: 'Roadmap', project: roadmap }),
        aBoard({ name: 'Launch', project: roadmap }),
        aBoard({ name: 'Old roadmap', project: roadmap, archived: true }),
        aBoard({ name: 'Elsewhere', project: aProject({ managed: true }) }),
        aBoard({ name: 'Mine' })
      ])
    })

    const list = await screen.findByRole('list', { name: 'All boards' })
    expect(
      within(list)
        .getAllByRole('link')
        .map(link => link.textContent)
    ).toEqual(['Roadmap', 'Launch'])
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument()
  })

  it('says so when the project cannot be found', async () => {
    renderRoute('/embed/projects/unknown', {
      boardsApi: projectBoardsApi([aBoard({ project: roadmap })])
    })

    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: "This project doesn't exist, or you can't open it."
      })
    ).toBeVisible()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('opens the board of a project that has only one, with no way back to a list of one', async () => {
    const board = aBoard({ name: 'Roadmap', project: roadmap })
    const { router } = renderRoute(`/embed/projects/${roadmap.id}`, {
      boardsApi: projectBoardsApi([
        board,
        aBoard({ name: 'Old roadmap', project: roadmap, archived: true })
      ])
    })

    await waitFor(() => {
      expect(router.state.location.pathname).toBe(
        `/embed/projects/${roadmap.id}/boards/${board.id}`
      )
    })
    expect(router.state.historyAction).toBe('REPLACE')
    expect(
      await screen.findByRole('heading', { name: 'Roadmap' })
    ).toBeInTheDocument()
    expect(
      screen.queryByRole('link', { name: 'All boards' })
    ).not.toBeInTheDocument()
  })

  it('keeps the way back on an archived board of a project with one active board', async () => {
    const old = aBoard({
      name: 'Old roadmap',
      project: roadmap,
      archived: true
    })
    renderRoute(`/embed/projects/${roadmap.id}/boards/${old.id}`, {
      boardsApi: projectBoardsApi([
        aBoard({ name: 'Roadmap', project: roadmap }),
        old
      ])
    })

    expect(
      await screen.findByRole('link', { name: 'All boards' })
    ).toBeInTheDocument()
  })

  it("refuses a board of another project, with a way back to the project's boards", async () => {
    const elsewhere = aBoard({ name: 'Private C' })
    renderRoute(`/embed/projects/${roadmap.id}/boards/${elsewhere.id}`, {
      boardsApi: projectBoardsApi([
        aBoard({ name: 'Roadmap', project: roadmap }),
        aBoard({ name: 'Launch', project: roadmap }),
        elsewhere
      ])
    })

    expect(
      await findEmptyState("This board doesn't exist, or you can't open it.")
    ).toBeVisible()
    expect(screen.queryByRole('heading', { name: 'Private C' })).toBeNull()
    expect(screen.getByRole('link', { name: 'All boards' })).toBeInTheDocument()
  })

  it('leaves the recent boards of the app as they are', async () => {
    const elsewhere = aBoard({ name: 'Private C' })
    const roadmapBoard = aBoard({ name: 'Roadmap', project: roadmap })
    const recent = JSON.stringify([elsewhere.id])
    localStorage.setItem('twake-tasks:recent-boards', recent)
    const { router } = renderRoute(
      `/embed/projects/${roadmap.id}/boards/${elsewhere.id}`,
      {
        boardsApi: projectBoardsApi([
          roadmapBoard,
          aBoard({ name: 'Launch', project: roadmap }),
          elsewhere
        ])
      }
    )
    await findEmptyState("This board doesn't exist, or you can't open it.")

    await act(() =>
      router.navigate(`/embed/projects/${roadmap.id}/boards/${roadmapBoard.id}`)
    )
    await screen.findByRole('heading', { name: 'Roadmap' })

    expect(localStorage.getItem('twake-tasks:recent-boards')).toBe(recent)
  })

  it.each(['archived', 'trash'])(
    'refuses the %s tasks of a board of another project',
    async shelf => {
      const elsewhere = aBoard({ name: 'Private C' })
      renderRoute(
        `/embed/projects/${roadmap.id}/boards/${elsewhere.id}/${shelf}`,
        { boardsApi: projectBoardsApi([elsewhere]) }
      )

      expect(
        await findEmptyState("This board doesn't exist, or you can't open it.")
      ).toBeVisible()
      expect(screen.queryByText('Private C')).toBeNull()
    }
  )

  it('shows the board, with no way back, when the list of boards fails to load', async () => {
    const board = aBoard({ name: 'Roadmap', project: roadmap })
    const boardsApi = projectBoardsApi([board])
    boardsApi.listBoards.mockRejectedValue(new Error('down'))
    renderRoute(`/embed/projects/${roadmap.id}/boards/${board.id}`, {
      boardsApi
    })

    expect(
      await screen.findByRole('heading', { name: 'Roadmap' })
    ).toBeInTheDocument()
    expect(
      screen.queryByRole('link', { name: 'All boards' })
    ).not.toBeInTheDocument()
  })

  it('offers no way back from the only board of a project when it fails to load', async () => {
    const board = aBoard({ name: 'Roadmap', project: roadmap })
    const boardsApi = projectBoardsApi([board])
    boardsApi.getBoard.mockRejectedValue(new ApiError(403, null))
    renderRoute(`/embed/projects/${roadmap.id}/boards/${board.id}`, {
      boardsApi
    })

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The board could not be loaded.'
    )
    expect(
      screen.queryByRole('link', { name: 'All boards' })
    ).not.toBeInTheDocument()
  })

  it('offers no Share button on a board', async () => {
    const board = aBoard({ name: 'Roadmap', project: roadmap })
    renderRoute(`/embed/projects/${roadmap.id}/boards/${board.id}`, {
      boardsApi: projectBoardsApi([board])
    })

    expect(
      await screen.findByRole('heading', { name: 'Roadmap' })
    ).toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'Share' })
    ).not.toBeInTheDocument()
  })

  it("lists a shareable board's members read-only, from its avatars", async () => {
    const team = aProject({ name: 'Team' })
    const board = aBoard({
      name: 'Team',
      project: team,
      members: [
        { userId: 'alice', email: 'alice@example.com', name: 'Alice Martin' },
        { userId: 'bob', email: 'bob@example.com', name: 'Bob Durand' }
      ]
    })
    const boardsApi = fakeBoardsApi([board])
    boardsApi.projects.push({ ...team, role: 'admin' })
    renderRoute(`/embed/projects/${team.id}/boards/${board.id}`, { boardsApi })

    fireEvent.click(await screen.findByRole('button', { name: '2 members' }))

    expect(
      await screen.findByRole('dialog', { name: 'People with access' })
    ).toBeVisible()
    expect(screen.queryByRole('dialog', { name: 'Share Team' })).toBeNull()
  })

  it('pads the page once, in the frame', async () => {
    const board = aBoard({ name: 'Roadmap', project: roadmap })
    renderRoute(`/embed/projects/${roadmap.id}/boards/${board.id}`, {
      boardsApi: projectBoardsApi([board])
    })

    const main = (
      await screen.findByRole('heading', { name: 'Roadmap' })
    ).closest('main')
    expect(main).not.toHaveClass('u-p-2')
    expect(main?.parentElement).toHaveStyle({
      paddingLeft: '16px',
      paddingBottom: '16px'
    })
  })

  it('pads the trash once, in the frame', async () => {
    const board = aBoard({ name: 'Roadmap', project: roadmap })
    renderRoute(`/embed/projects/${roadmap.id}/boards/${board.id}/trash`, {
      boardsApi: projectBoardsApi([board])
    })

    const main = (await findEmptyState('The trash is empty')).closest('main')
    expect(main).not.toHaveClass('u-p-2')
    expect(main?.parentElement).toHaveStyle({ paddingLeft: '16px' })
  })

  it('opens a board inside the project embed and comes back', async () => {
    const board = aBoard({ name: 'Roadmap', project: roadmap })
    const { router } = renderRoute(`/embed/projects/${roadmap.id}`, {
      boardsApi: projectBoardsApi([
        board,
        aBoard({ name: 'Launch', project: roadmap })
      ])
    })

    fireEvent.click(await screen.findByRole('link', { name: 'Roadmap' }))
    expect(router.state.location.pathname).toBe(
      `/embed/projects/${roadmap.id}/boards/${board.id}`
    )

    fireEvent.click(await screen.findByRole('link', { name: 'All boards' }))
    expect(router.state.location.pathname).toBe(`/embed/projects/${roadmap.id}`)
  })

  it('opens a task in a drawer, which has no full page', async () => {
    const board = aBoard({ name: 'Roadmap', project: roadmap })
    board.tasks = [aTask(null, { key: 'DES-1', title: 'Logo' })]
    renderRoute(`/embed/projects/${roadmap.id}/boards/${board.id}?task=DES-1`, {
      boardsApi: projectBoardsApi([board])
    })

    const panel = within(
      await screen.findByRole('dialog', { name: 'DES-1 Logo' })
    )
    expect(panel.getByRole('button', { name: 'Close' })).toBeVisible()
    expect(
      panel.queryByRole('button', { name: 'Open as full page' })
    ).toBeNull()
  })

  it("creates a task from the new path, on the project's first board, and shows it there", async () => {
    const first = aBoard({ name: 'Roadmap', project: roadmap })
    const { router } = renderRoute(`/embed/projects/${roadmap.id}/new`, {
      boardsApi: projectBoardsApi([
        aBoard({ name: 'Mine' }),
        aBoard({ name: 'Old roadmap', project: roadmap, archived: true }),
        first,
        aBoard({ name: 'Launch', project: roadmap })
      ])
    })

    const dialog = within(
      await screen.findByRole('dialog', { name: 'Create a task' })
    )
    expect(router.state.location.pathname).toBe(
      `/embed/projects/${roadmap.id}/boards/${first.id}`
    )
    expect(router.state.historyAction).toBe('REPLACE')
    expect(dialog.getByRole('combobox', { name: 'Board' })).toHaveTextContent(
      'Roadmap'
    )

    fireEvent.change(dialog.getByRole('textbox', { name: 'Task title' }), {
      target: { value: 'Ship it' }
    })
    fireEvent.click(dialog.getByRole('button', { name: 'Create' }))
    // The toast waits for the board behind the dialog to refetch and render,
    // which takes seconds when the whole suite runs at once.
    fireEvent.click(
      await screen.findByRole(
        'button',
        { name: 'See the task' },
        { timeout: 10_000 }
      )
    )

    expect(router.state.location.pathname).toBe(
      `/embed/projects/${roadmap.id}/boards/${first.id}`
    )
    expect(first.tasks).toMatchObject([{ key: 'DES-1', title: 'Ship it' }])
    expect(router.state.location.search).toBe('?task=DES-1')
  })

  it("offers only the project's boards to a new task", async () => {
    const first = aBoard({ name: 'Roadmap', project: roadmap })
    renderRoute(`/embed/projects/${roadmap.id}/new`, {
      boardsApi: projectBoardsApi([
        aBoard({ name: 'Inbox', inbox: true }),
        aBoard({ name: 'Elsewhere', project: aProject({ managed: true }) }),
        first,
        aBoard({ name: 'Launch', project: roadmap }),
        aBoard({ name: 'Watched', project: roadmap, role: 'viewer' })
      ])
    })

    const dialog = within(
      await screen.findByRole('dialog', { name: 'Create a task' })
    )
    fireEvent.mouseDown(dialog.getByRole('combobox', { name: 'Board' }))

    const options = await screen.findAllByRole('option')
    expect(options.map(option => option.textContent)).toEqual([
      'Roadmap',
      'Launch'
    ])
  })

  it('says a task cannot be added to a project the person only views', async () => {
    const inbox = aBoard({ name: 'Inbox', inbox: true })
    renderRoute(`/embed/projects/${roadmap.id}/new`, {
      boardsApi: projectBoardsApi([
        inbox,
        aBoard({ name: 'Roadmap', project: roadmap, role: 'viewer' })
      ])
    })

    const dialog = within(
      await screen.findByRole('dialog', { name: 'Create a task' })
    )
    expect(await dialog.findByText("You can't add tasks here.")).toBeVisible()
    expect(dialog.getByRole('button', { name: 'Create' })).toBeDisabled()
    expect(dialog.queryByRole('combobox', { name: 'Board' })).toBe(null)
    fireEvent.change(dialog.getByRole('textbox', { name: 'Task title' }), {
      target: { value: 'Ship it' }
    })
    fireEvent.submit(dialog.getByRole('button', { name: 'Create' }))
    expect(inbox.tasks).toEqual([])
  })

  it('opens a new task on the first board the person can add to', async () => {
    const launch = aBoard({ name: 'Launch', project: roadmap })
    const { router } = renderRoute(`/embed/projects/${roadmap.id}/new`, {
      boardsApi: projectBoardsApi([
        aBoard({ name: 'Watched', project: roadmap, role: 'viewer' }),
        launch
      ])
    })

    await screen.findByRole('dialog', { name: 'Create a task' })
    expect(router.state.location.pathname).toBe(
      `/embed/projects/${roadmap.id}/boards/${launch.id}`
    )
  })

  it('shows the project, with no form, from the new path when it has no board', async () => {
    const { router } = renderRoute(`/embed/projects/${roadmap.id}/new`, {
      boardsApi: projectBoardsApi([aBoard({ name: 'Mine' })])
    })

    expect(await screen.findByText('No boards yet')).toBeVisible()
    expect(router.state.location.pathname).toBe(`/embed/projects/${roadmap.id}`)
    expect(screen.queryByRole('dialog')).toBe(null)
  })

  it('links an archived task to its board inside the frame', async () => {
    const board = aBoard({ name: 'Roadmap', project: roadmap })
    const logo = aTask(null, { key: 'DES-1', title: 'Logo' })
    board.tasks = [logo]
    const boardsApi = projectBoardsApi([board])
    await boardsApi.archiveTask(board.id, logo.id)
    renderRoute(
      `/embed/projects/${roadmap.id}/boards/${board.id}/archived?task=DES-1`,
      { boardsApi }
    )

    const panel = within(
      await screen.findByRole('dialog', { name: 'DES-1 Logo' })
    )
    const value = panel.getAllByRole('term')[0]?.nextElementSibling
    expect(
      within(value as HTMLElement).getByRole('link', { name: 'Roadmap' })
    ).toHaveAttribute(
      'href',
      `/embed/projects/${roadmap.id}/boards/${board.id}`
    )
  })
})

describe('the history of the embedded view', () => {
  const board = aBoard({ name: 'Roadmap', project: roadmap })
  const other = aProject({ name: 'Other', managed: true })
  const otherBoard = aBoard({ name: 'Other board', project: other })
  let frame: HTMLIFrameElement
  let space: Window
  let post: MockInstance<Window['postMessage']>

  const pathMessages = () =>
    post.mock.calls
      .map(([message]) => message as { type: string })
      .filter(message => message.type === 'twake-embed:path')
  const tell = (data: unknown, origin = SPACE) => {
    act(() => {
      window.dispatchEvent(
        new MessageEvent('message', {
          data,
          origin,
          source: space
        })
      )
    })
  }

  const greet = (origin = SPACE) => {
    tell({ type: 'twake-embed:hello' }, origin)
  }

  function renderEmbed(path: string, { greeted = true } = {}) {
    window.history.replaceState(null, '', path)
    connectTwakeSpace(space)
    const boardsApi = projectBoardsApi([
      board,
      aBoard({ name: 'Launch', project: roadmap }),
      otherBoard
    ])
    boardsApi.projects.push({ ...other, role: 'editor' })
    const { router } = renderBrowserRoute({ boardsApi })
    if (greeted) greet()
    return router
  }

  beforeEach(() => {
    // jsdom's parent is the window itself: a frame stands for TwakeSpace
    frame = document.body.appendChild(document.createElement('iframe'))
    const { contentWindow } = frame
    if (contentWindow === null) throw new Error('The frame has no window')
    space = contentWindow
    post = vi.spyOn(space, 'postMessage')
    window.TWAKE_SPACE_ORIGIN = SPACE
  })

  afterEach(() => {
    disconnectTwakeSpace()
    frame.remove()
    window.history.replaceState(null, '', '/')
    delete window.TWAKE_SPACE_ORIGIN
  })

  it('only says it is ready, to any origin, until TwakeSpace greets the frame', async () => {
    renderEmbed(`/embed/projects/${roadmap.id}/boards/${board.id}`, {
      greeted: false
    })
    await screen.findByRole('heading', { name: 'Roadmap' })

    expect(post).toHaveBeenCalled()
    for (const [message, target] of post.mock.calls) {
      expect(message).toEqual({ type: 'twake-embed:ready' })
      expect(target).toBe('*')
    }
    expect(getTwakeSpace()?.hostOrigin()).toBeNull()
  })

  it('answers the TwakeSpace of TWAKE_SPACE_ORIGIN, and no other page', async () => {
    renderEmbed(`/embed/projects/${roadmap.id}/boards/${board.id}`, {
      greeted: false
    })
    await screen.findByRole('heading', { name: 'Roadmap' })

    greet('https://other.example.com')
    expect(getTwakeSpace()?.hostOrigin()).toBeNull()
    greet()
    expect(getTwakeSpace()?.hostOrigin()).toBe(SPACE)

    delete window.TWAKE_SPACE_ORIGIN
    expect(connectTwakeSpace(space)).toBeNull()
  })

  it('answers any TwakeSpace TWAKE_SPACE_ORIGIN lists, space separated', async () => {
    window.TWAKE_SPACE_ORIGIN = ` https://space.other.example.com  ${SPACE} `
    renderEmbed(`/embed/projects/${roadmap.id}/boards/${board.id}`, {
      greeted: false
    })
    await screen.findByRole('heading', { name: 'Roadmap' })

    greet('https://other.example.com')
    expect(getTwakeSpace()?.hostOrigin()).toBeNull()
    greet()
    expect(getTwakeSpace()?.hostOrigin()).toBe(SPACE)
  })

  it('reports the first path as a replace, to the origin that greeted', async () => {
    renderEmbed(`/embed/projects/${roadmap.id}/boards/${board.id}?task=DES-1`)

    await waitFor(() => {
      expect(post).toHaveBeenCalledWith(
        {
          type: 'twake-embed:path',
          resourceId: roadmap.id,
          path: `/boards/${board.id}?task=DES-1`,
          replace: true
        },
        SPACE
      )
    })
    expect(getTwakeSpace()?.hostOrigin()).toBe(SPACE)
    const targets = post.mock.calls
      .filter(
        ([message]) =>
          (message as { type: string }).type !== 'twake-embed:ready'
      )
      .map(([, target]) => target)
    expect(new Set(targets)).toEqual(new Set([SPACE]))
  })

  it('reports a user navigation as a push that adds no entry', async () => {
    renderEmbed(`/embed/projects/${roadmap.id}`)
    const link = await screen.findByRole('link', { name: 'Roadmap' })
    const length = window.history.length
    post.mockClear()

    fireEvent.click(link)

    await waitFor(() => {
      expect(window.location.pathname).toBe(
        `/embed/projects/${roadmap.id}/boards/${board.id}`
      )
    })
    expect(window.history.length).toBe(length)
    expect(pathMessages()).toContainEqual({
      type: 'twake-embed:path',
      resourceId: roadmap.id,
      path: `/boards/${board.id}`,
      replace: false
    })
  })

  it('shows another project on load, without reporting it', async () => {
    const router = renderEmbed(`/embed/projects/${roadmap.id}`)
    await screen.findByRole('link', { name: 'Roadmap' })
    post.mockClear()

    tell({ type: 'twake-embed:load', resourceId: other.id, path: '' })

    expect(
      await screen.findByRole('heading', { name: 'Other board' })
    ).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Roadmap' })).toBeNull()
    expect(router.state.location.pathname).toMatch(
      new RegExp(`^/embed/projects/${other.id}`)
    )
    expect(pathMessages()).toEqual([])
  })

  it('goes to a board of the shown project on navigate', async () => {
    const router = renderEmbed(`/embed/projects/${roadmap.id}`)
    await screen.findByRole('link', { name: 'Roadmap' })
    post.mockClear()

    tell({
      type: 'twake-embed:navigate',
      resourceId: roadmap.id,
      path: `/boards/${board.id}?task=DES-1`
    })

    await waitFor(() => {
      expect(router.state.location.pathname).toBe(
        `/embed/projects/${roadmap.id}/boards/${board.id}`
      )
    })
    expect(router.state.location.search).toBe('?task=DES-1')
    expect(pathMessages()).toEqual([])
  })

  it('drops a navigate meant for another project', async () => {
    const router = renderEmbed(`/embed/projects/${roadmap.id}`)
    await screen.findByRole('link', { name: 'Roadmap' })

    tell({
      type: 'twake-embed:navigate',
      resourceId: other.id,
      path: `/boards/${otherBoard.id}`
    })

    expect(router.state.location.pathname).toBe(`/embed/projects/${roadmap.id}`)
  })

  it('ignores other windows, and paths that leave the embed route', async () => {
    const router = renderEmbed(`/embed/projects/${roadmap.id}`)
    await screen.findByRole('link', { name: 'Roadmap' })

    for (const path of ['//evil.test', '/../../boards', 'boards', 3]) {
      tell({ type: 'twake-embed:load', resourceId: roadmap.id, path })
    }
    tell({ type: 'twake-embed:load', resourceId: '../x', path: '' })
    act(() => {
      window.dispatchEvent(
        new MessageEvent('message', {
          data: { type: 'twake-embed:load', resourceId: other.id, path: '' },
          origin: SPACE,
          source: window
        })
      )
    })

    expect(router.state.location.pathname).toBe(`/embed/projects/${roadmap.id}`)
  })

  it('reports whether the page left its top, and its top once gone', async () => {
    window.history.replaceState(
      null,
      '',
      `/embed/projects/${roadmap.id}/boards/${board.id}`
    )
    connectTwakeSpace(space)
    const { unmount } = renderBrowserRoute({
      boardsApi: projectBoardsApi([board])
    })
    greet()
    await screen.findByRole('heading', { name: 'Roadmap' })
    const scrollTo = (y: number) => {
      vi.spyOn(window, 'scrollY', 'get').mockReturnValue(y)
      fireEvent.scroll(window)
    }

    scrollTo(120)
    expect(post).toHaveBeenLastCalledWith(
      { type: 'twake-embed:scroll', scrolled: true },
      SPACE
    )
    scrollTo(0)
    expect(post).toHaveBeenLastCalledWith(
      { type: 'twake-embed:scroll', scrolled: false },
      SPACE
    )
    scrollTo(40)
    unmount()
    expect(post).toHaveBeenLastCalledWith(
      { type: 'twake-embed:scroll', scrolled: false },
      SPACE
    )
  })
})
