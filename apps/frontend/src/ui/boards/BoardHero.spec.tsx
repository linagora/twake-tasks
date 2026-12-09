import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { aBoard, aProject, aTask, fakeBoardsApi } from '@/testing/fakeBoardsApi'
import { phoneScreen } from '@/testing/phoneScreen'
import { renderRoute } from '@/testing/renderWithProviders'
import { localToday } from '@/ui/boards/dueLabel'

function daysFromToday(days: number): string {
  const day = new Date(`${localToday()}T12:00:00`)
  day.setDate(day.getDate() + days)
  return day.toLocaleDateString('en-CA')
}

const alice = { userId: 'u-alice', email: 'alice@example.com', name: 'Alice' }
const bob = { userId: 'u-bob', email: 'bob@example.com', name: 'Bob' }

function launchBoard() {
  const board = aBoard({
    name: 'Launch',
    background: 'dawn',
    endDate: daysFromToday(30)
  })
  const [todo, started, done] = board.sections
  board.tasks = [
    aTask(todo ?? null, { key: 'LAU-1', dueDate: daysFromToday(-2) }),
    aTask(todo ?? null, { key: 'LAU-2', dueDate: daysFromToday(3) }),
    aTask(started ?? null, { key: 'LAU-3' }),
    aTask(done ?? null, { key: 'LAU-4' })
  ]
  return board
}

function reducedMotion(): void {
  vi.stubGlobal('matchMedia', (media: string) => ({
    media,
    matches: media.includes('prefers-reduced-motion: reduce'),
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined
  }))
}

function scrollTo(top: number): void {
  const host = document.getElementById('content')?.children[1]
  if (!(host instanceof HTMLElement)) throw new Error('No scroll host')
  Object.defineProperties(host, {
    scrollTop: { configurable: true, value: top },
    scrollHeight: { configurable: true, value: 2000 },
    clientHeight: { configurable: true, value: 800 }
  })
  fireEvent.scroll(host)
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('the board hero', () => {
  it('shows the numbers of the board, live', async () => {
    reducedMotion()
    const board = launchBoard()
    const boardsApi = fakeBoardsApi([board])
    renderRoute(`/boards/${board.id}`, { boardsApi })

    const numbers = within(
      await screen.findByRole('list', { name: 'The board at a glance' })
    )
    expect(
      numbers.getAllByRole('listitem').map(item => item.textContent)
    ).toEqual([
      '25% done',
      '3 open',
      '1 in progress',
      '1 late',
      expect.stringMatching(/^Next due /)
    ])
    expect(
      screen.getByRole('progressbar', { name: 'Progress' })
    ).toHaveAttribute('aria-valuetext', '1 done, 1 in progress, 1 late')

    act(() => {
      boardsApi.changeElsewhere(board.id, changed => {
        const late = changed.tasks.find(task => task.key === 'LAU-1')
        if (late) late.sectionId = changed.sections[2]?.id ?? null
      })
    })

    expect(await numbers.findByText('50%')).toBeInTheDocument()
    expect(
      numbers.getAllByRole('listitem').map(item => item.textContent)
    ).toEqual([
      '50% done',
      '2 open',
      '1 in progress',
      '0 late',
      expect.stringMatching(/^Next due /)
    ])
  })

  it('shows the progress bar only on a board with an end date', async () => {
    const board = launchBoard()
    board.endDate = null
    const boardsApi = fakeBoardsApi([board])
    renderRoute(`/boards/${board.id}`, { boardsApi })

    const numbers = within(
      await screen.findByRole('list', { name: 'The board at a glance' })
    )
    expect(screen.queryByRole('progressbar', { name: 'Progress' })).toBeNull()
    expect(
      numbers.getAllByRole('listitem').map(item => item.textContent)
    ).toContain('1 in progress')

    act(() => {
      boardsApi.changeElsewhere(board.id, changed => {
        changed.endDate = daysFromToday(10)
      })
    })

    expect(
      await screen.findByRole('progressbar', { name: 'Progress' })
    ).toBeVisible()
  })

  it.each([
    ['light', '#1B1B1F'],
    ['dark', '#FFF4D6']
  ])('writes %s text over a %s cover', async (tone, color) => {
    const board = launchBoard()
    Object.assign(board, { background: null, backgroundColor: color })
    renderRoute(`/boards/${board.id}`, { boardsApi: fakeBoardsApi([board]) })

    await screen.findByRole('list', { name: 'The board at a glance' })
    await waitFor(() => {
      expect(screen.getByTestId('board-hero')).toHaveAttribute(
        'data-tone',
        tone
      )
    })
  })

  it.each([
    ['counts up to a new number', false, '3'],
    ['shows a new number at once when motion is reduced', true, '5']
  ])('%s', async (_name, reduced, first) => {
    if (reduced) reducedMotion()
    const frames: FrameRequestCallback[] = []
    vi.stubGlobal('requestAnimationFrame', (frame: FrameRequestCallback) =>
      frames.push(frame)
    )
    const board = launchBoard()
    const boardsApi = fakeBoardsApi([board])
    renderRoute(`/boards/${board.id}`, { boardsApi })
    const numbers = within(
      await screen.findByRole('list', { name: 'The board at a glance' })
    )
    const open = () =>
      numbers.getAllByRole('listitem')[1]?.querySelector('strong')?.textContent

    act(() => {
      boardsApi.changeElsewhere(board.id, changed => {
        changed.tasks.push(aTask(changed.sections[0] ?? null))
        changed.tasks.push(aTask(changed.sections[0] ?? null))
      })
    })
    await waitFor(() => {
      expect(screen.getByRole('progressbar')).toHaveAttribute(
        'aria-valuenow',
        '17'
      )
    })
    expect(open()).toBe(first)

    act(() => {
      for (const now of [0, 100, 200]) {
        for (const frame of frames.splice(0)) frame(now)
      }
    })
    expect(open()).toBe('5')
  })

  it('collapses into a bar while the page scrolls, and expands at the top', async () => {
    const board = launchBoard()
    renderRoute(`/boards/${board.id}`, { boardsApi: fakeBoardsApi([board]) })
    const numbers = await screen.findByRole('list', {
      name: 'The board at a glance'
    })
    expect(numbers).toBeVisible()
    const hero = screen.getByTestId('board-hero')
    expect(hero).toHaveAttribute('data-collapsed', 'false')

    act(() => {
      scrollTo(400)
    })

    expect(hero).toHaveAttribute('data-collapsed', 'true')
    expect(
      within(hero).getByText('1', { selector: 'p > strong' }).parentElement
    ).toHaveTextContent('1 late')
    expect(
      screen.queryByRole('list', { name: 'The board at a glance' })
    ).toBeNull()
    expect(within(hero).getByRole('button', { name: 'Share' })).toBeVisible()

    act(() => {
      scrollTo(0)
    })

    expect(hero).toHaveAttribute('data-collapsed', 'false')
    expect(
      screen.getByRole('list', { name: 'The board at a glance' })
    ).toBeVisible()
  })

  it('keeps the focus on the filter as it moves into the collapsed bar', async () => {
    const board = launchBoard()
    renderRoute(`/boards/${board.id}`, { boardsApi: fakeBoardsApi([board]) })
    await screen.findByRole('list', { name: 'The board at a glance' })
    const hero = screen.getByTestId('board-hero')
    within(hero).getByRole('button', { name: 'Filter' }).focus()

    act(() => {
      scrollTo(400)
    })
    await act(() => Promise.resolve())

    expect(hero).toHaveAttribute('data-collapsed', 'true')
    expect(within(hero).getByRole('button', { name: 'Filter' })).toHaveFocus()
  })

  it('keeps its room in the page while it collapses, for the cards not to move', async () => {
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(
      function (this: HTMLElement) {
        if (this.dataset.testid !== 'board-hero') return 0
        return this.dataset.collapsed === 'true' ? 44 : 150
      }
    )
    const board = launchBoard()
    renderRoute(`/boards/${board.id}`, { boardsApi: fakeBoardsApi([board]) })
    await screen.findByRole('list', { name: 'The board at a glance' })
    const room = screen.getByTestId('board-hero-room')
    const host = document.getElementById('content')?.children[1]
    expect(host).toContainElement(room)
    expect(host).not.toContainElement(screen.getByTestId('board-hero'))
    expect(room).toHaveStyle({ height: '150px' })

    act(() => {
      scrollTo(400)
    })

    expect(screen.getByTestId('board-hero')).toHaveAttribute(
      'data-collapsed',
      'true'
    )
    expect(room).toHaveStyle({ height: '150px' })
  })

  it('keeps the same buttons in every layout, the filter beside the views', async () => {
    const board = launchBoard()
    const boardsApi = fakeBoardsApi([board])
    renderRoute(`/boards/${board.id}`, { boardsApi })
    const layouts = within(await screen.findByRole('group', { name: 'Layout' }))
    const hero = screen.getByTestId('board-hero')
    const buttons = () =>
      within(hero)
        .getAllByRole('button')
        .map(button => button.getAttribute('aria-label') ?? button.textContent)

    const kanban = buttons()
    const filter = kanban.indexOf('Filter')
    expect(kanban.slice(filter, filter + 2)).toEqual(['Filter', 'Kanban'])
    for (const layout of ['List', 'Calendar', 'Progress']) {
      fireEvent.click(layouts.getByRole('button', { name: layout }))
      await waitFor(() => {
        expect(layouts.getByRole('button', { name: layout })).toHaveAttribute(
          'aria-pressed',
          'true'
        )
      })
      expect(buttons()).toEqual(kanban)
    }
    expect(within(hero).getByRole('button', { name: 'Filter' })).toBeDisabled()
  })

  it('shows back, the board, its star, search and share on one line on a phone', async () => {
    phoneScreen()
    const board = launchBoard()
    board.project = aProject({ name: 'Marketing' })
    board.members = [alice, bob]
    const boardsApi = fakeBoardsApi([board])
    const { router } = renderRoute(`/boards/${board.id}`, { boardsApi })

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Launch' })
    ).toBeVisible()
    const hero = within(screen.getByTestId('board-hero'))
    expect(hero.getByText('Marketing')).toBeVisible()
    const crumbs = within(
      hero.getByRole('navigation', { name: 'Where the page is' })
    )
    expect(crumbs.getByRole('link', { name: 'All boards' })).toBeInTheDocument()
    expect(
      crumbs.getByRole('heading', { level: 1, name: 'Launch' })
    ).toHaveAttribute('aria-current', 'page')
    const labels = hero
      .getAllByRole('button')
      .map(button => button.getAttribute('aria-label') ?? button.textContent)
    expect(labels.slice(labels.indexOf('Add Launch to favorites'))).toEqual([
      'Add Launch to favorites',
      'Search the board',
      'Share',
      'Board options',
      '2 members',
      'Kanban',
      'List',
      'Gantt',
      'Calendar',
      'Progress',
      'Filter'
    ])

    fireEvent.click(
      hero.getByRole('button', { name: 'Add Launch to favorites' })
    )
    expect(
      await hero.findByRole('button', { name: 'Remove Launch from favorites' })
    ).toBeInTheDocument()

    fireEvent.click(hero.getByRole('button', { name: 'Search the board' }))
    await waitFor(() => {
      expect(
        screen.getByRole('textbox', { name: 'Filter by title or key' })
      ).toHaveFocus()
    })

    fireEvent.click(hero.getByRole('link', { name: 'All boards' }))
    expect(router.state.location.pathname).toBe('/')
  })

  it('tells a viewer their role on a phone, and lists the members', async () => {
    phoneScreen()
    const board = { ...launchBoard(), role: 'viewer' as const }
    board.members = [alice, bob]
    renderRoute(`/boards/${board.id}`, { boardsApi: fakeBoardsApi([board]) })

    const chip = await screen.findByRole('button', { name: 'Viewer' })
    const hero = within(screen.getByTestId('board-hero'))
    expect(hero.getByRole('button', { name: 'Viewer' })).toBe(chip)
    expect(chip).toHaveAccessibleDescription(
      'You can view tasks, comment and set your own reminders.'
    )
    fireEvent.click(chip)
    expect(
      await screen.findByRole('dialog', { name: 'People with access' })
    ).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))

    fireEvent.click(hero.getByRole('button', { name: '2 members' }))
    expect(
      await screen.findByRole('dialog', { name: 'People with access' })
    ).toBeVisible()
  })

  it('holds the place of the star on a phone until the boards list loads', async () => {
    phoneScreen()
    const board = launchBoard()
    const boardsApi = fakeBoardsApi([board])
    boardsApi.listBoards.mockImplementation(() => new Promise(() => undefined))
    renderRoute(`/boards/${board.id}`, { boardsApi })

    const search = await screen.findByRole('button', {
      name: 'Search the board'
    })
    expect(search.parentElement?.previousElementSibling).toBe(
      screen.getByTestId('board-star-placeholder')
    )
  })

  it('holds the place of the phone header while the board loads', async () => {
    phoneScreen()
    const board = launchBoard()
    const boardsApi = fakeBoardsApi([board])
    boardsApi.getBoard.mockImplementation(() => new Promise(() => undefined))
    // Opened from the boards, whose list knows its name.
    renderRoute('/', { boardsApi })
    fireEvent.click(await screen.findByRole('link', { name: 'Launch' }))

    const hero = within(await screen.findByTestId('board-hero'))
    const crumbs = within(
      hero.getByRole('navigation', { name: 'Where the page is' })
    )
    expect(
      await crumbs.findByRole('heading', { level: 1, name: 'Launch' })
    ).toBeInTheDocument()
    expect(crumbs.getByRole('link', { name: 'All boards' })).toBeInTheDocument()
    expect(hero.getByTestId('board-icon')).toBeInTheDocument()
  })

  it('holds the place of the header and its numbers while the board loads', async () => {
    const board = launchBoard()
    const boardsApi = fakeBoardsApi([board])
    boardsApi.getBoard.mockImplementation(() => new Promise(() => undefined))
    renderRoute(`/boards/${board.id}`, { boardsApi })

    const hero = await screen.findByTestId('board-hero')
    expect(
      await within(hero).findByRole('heading', { name: 'Launch' })
    ).toBeInTheDocument()
    expect(within(hero).getByTestId('board-hero-numbers')).toBeInTheDocument()
    expect(
      screen.getByRole('progressbar', { name: 'Loading' })
    ).not.toContainElement(hero)
  })

  it('keeps a gap under the header of an empty board in an embed', async () => {
    const board = aBoard({ name: 'Launch' })
    renderRoute(`/embed/projects/${board.project.id}/boards/${board.id}`, {
      boardsApi: fakeBoardsApi([board])
    })

    const hero = (
      await screen.findByRole('heading', { name: 'Launch' })
    ).closest('[data-testid="board-hero"]')
    expect(
      screen.queryByRole('list', { name: 'The board at a glance' })
    ).toBeNull()
    expect(hero).toHaveStyle({ marginBottom: 'var(--twake-spacing)' })
  })
})
