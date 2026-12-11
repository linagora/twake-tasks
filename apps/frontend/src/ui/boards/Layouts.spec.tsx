import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { addDays } from '@/application/reschedule'
import { aBoard, aTask, fakeBoardsApi } from '@/testing/fakeBoardsApi'
import { renderRoute } from '@/testing/renderWithProviders'
import { formatDay, localToday } from '@/ui/boards/dueLabel'

function designBoard(overrides: Parameters<typeof aBoard>[0] = {}) {
  const board = aBoard({ name: 'Design', keyPrefix: 'DES', ...overrides })
  const [todo, doing] = board.sections
  board.tasks = [
    aTask(todo ?? null, { key: 'DES-1', title: 'Logo', dueDate: localToday() }),
    aTask(doing ?? null, { key: 'DES-2', title: 'Palette' })
  ]
  return board
}

const layouts = () => within(screen.getByRole('group', { name: 'Layout' }))

const todayCell = () =>
  screen.findByRole('group', {
    name: `${formatDay(localToday(), 'en')}, today`
  })

describe('board layouts', () => {
  it('switches to a list of sections, and keeps my pick', async () => {
    const board = designBoard()
    const boardsApi = fakeBoardsApi([board])
    renderRoute(`/boards/${board.id}`, { boardsApi })

    await screen.findByRole('heading', { level: 1, name: 'Design' })
    fireEvent.click(layouts().getByRole('button', { name: 'List' }))

    expect(
      await screen.findByRole('list', { name: 'In progress' })
    ).toHaveTextContent('Palette')
    expect(layouts().getByRole('button', { name: 'List' })).toHaveAttribute(
      'aria-pressed',
      'true'
    )
    expect(boardsApi.setLayout).toHaveBeenCalledWith(board.id, 'list')
  })

  it('does not read the board again once my layout is kept', async () => {
    const board = designBoard()
    const boardsApi = fakeBoardsApi([board])
    renderRoute(`/boards/${board.id}`, { boardsApi })
    await screen.findByRole('heading', { level: 1, name: 'Design' })
    const reads = boardsApi.getBoard.mock.calls.length

    fireEvent.click(layouts().getByRole('button', { name: 'List' }))
    await screen.findByRole('list', { name: 'In progress' })
    await act(() => new Promise(resolve => setTimeout(resolve, 20)))

    expect(boardsApi.getBoard).toHaveBeenCalledTimes(reads)
  })

  it('reads the board again when my layout could not be kept', async () => {
    const board = designBoard()
    const boardsApi = fakeBoardsApi([board])
    boardsApi.setLayout.mockRejectedValue(new Error('offline'))
    renderRoute(`/boards/${board.id}`, { boardsApi })
    await screen.findByRole('heading', { level: 1, name: 'Design' })

    fireEvent.click(layouts().getByRole('button', { name: 'List' }))

    await waitFor(() => {
      expect(layouts().getByRole('button', { name: 'Kanban' })).toHaveAttribute(
        'aria-pressed',
        'true'
      )
    })
  })

  it('keeps my pick when a board read started before it answers', async () => {
    const board = designBoard()
    const boardsApi = fakeBoardsApi([board])
    renderRoute(`/boards/${board.id}`, { boardsApi })
    await screen.findByRole('heading', { level: 1, name: 'Design' })
    const read = boardsApi.getBoardChanges.getMockImplementation()
    let answer = () => {}
    boardsApi.getBoardChanges.mockImplementationOnce(async (boardId, since) => {
      const before = await (read?.(boardId, since) ??
        Promise.reject(new Error('no board')))
      await new Promise<void>(resolve => {
        answer = resolve
      })
      return before
    })
    act(() => {
      boardsApi.changeElsewhere(board.id, () => undefined)
    })
    await waitFor(() => {
      expect(boardsApi.getBoardChanges).toHaveBeenCalled()
    })

    fireEvent.click(layouts().getByRole('button', { name: 'List' }))
    await screen.findByRole('list', { name: 'In progress' })
    await act(async () => {
      answer()
      await new Promise(resolve => setTimeout(resolve, 20))
    })

    expect(layouts().getByRole('button', { name: 'List' })).toHaveAttribute(
      'aria-pressed',
      'true'
    )
  })

  it('lists each task on one row with its facts', async () => {
    const board = designBoard({ layout: 'list', defaultLayout: 'list' })
    const ann = { userId: 'ann', email: 'ann@example.com', name: 'Ann Lee' }
    board.members = [ann]
    Object.assign(board.tasks[0] ?? {}, {
      priority: 1,
      assignees: [ann],
      labels: [{ id: 'urgent', name: 'Urgent' }]
    })
    renderRoute(`/boards/${board.id}`, { boardsApi: fakeBoardsApi([board]) })

    const row = within(
      await screen.findByRole('listitem', { name: 'DES-1 Logo' })
    )
    expect(row.getByText('DES-1')).toBeVisible()
    expect(row.getByRole('button', { name: 'Logo' })).toBeVisible()
    expect(row.getByRole('img', { name: 'Assigned to Ann Lee' })).toBeVisible()
    expect(row.getByLabelText(/^Due /)).toBeVisible()
    expect(row.getByLabelText('Priority 1')).toBeVisible()
    expect(row.getByText('Urgent')).toBeVisible()
  })

  it('collapses a section and shows its count', async () => {
    const board = designBoard({ layout: 'list', defaultLayout: 'list' })
    renderRoute(`/boards/${board.id}`, { boardsApi: fakeBoardsApi([board]) })

    const header = await screen.findByRole('button', { name: 'In progress 1' })
    expect(header).toHaveAttribute('aria-expanded', 'true')
    fireEvent.click(header)

    expect(header).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('list', { name: 'In progress' })).toBeNull()
    expect(screen.getByRole('list', { name: 'To do' })).toBeVisible()
  })

  describe('sorting the list', () => {
    function sortableBoard() {
      const board = aBoard({
        name: 'Design',
        keyPrefix: 'DES',
        layout: 'list',
        defaultLayout: 'list'
      })
      const [todo, doing] = board.sections
      const today = localToday()
      board.tasks = [
        aTask(todo ?? null, { key: 'DES-1', title: 'logo', priority: 3 }),
        aTask(todo ?? null, {
          key: 'DES-2',
          title: 'Brief',
          dueDate: addDays(today, 5)
        }),
        aTask(todo ?? null, {
          key: 'DES-3',
          title: 'Icons',
          dueDate: addDays(today, 1),
          priority: 1
        }),
        aTask(doing ?? null, {
          key: 'DES-4',
          title: 'Palette',
          dueDate: addDays(today, 2)
        })
      ]
      return board
    }
    const rows = (section: string) =>
      within(screen.getByRole('list', { name: section }))
        .getAllByRole('listitem')
        .map(row => row.getAttribute('aria-label')?.split(' ')[0])
    const header = (name: string) => screen.getByRole('columnheader', { name })
    const sortBy = (name: string) => {
      fireEvent.click(within(header(name)).getByRole('button', { name }))
    }

    it('sorts each section by due date, then backwards, then as on the board', async () => {
      const board = sortableBoard()
      renderRoute(`/boards/${board.id}`, { boardsApi: fakeBoardsApi([board]) })
      await screen.findByRole('list', { name: 'To do' })
      expect(header('Due')).toHaveAttribute('aria-sort', 'none')

      sortBy('Due')
      expect(header('Due')).toHaveAttribute('aria-sort', 'ascending')
      expect(rows('To do')).toEqual(['DES-3', 'DES-2', 'DES-1'])
      expect(rows('In progress')).toEqual(['DES-4'])

      sortBy('Due')
      expect(header('Due')).toHaveAttribute('aria-sort', 'descending')
      expect(rows('To do')).toEqual(['DES-2', 'DES-3', 'DES-1'])

      sortBy('Due')
      expect(header('Due')).toHaveAttribute('aria-sort', 'none')
      expect(rows('To do')).toEqual(['DES-1', 'DES-2', 'DES-3'])
    })

    it('sorts by title and by priority, tasks without one last', async () => {
      const board = sortableBoard()
      renderRoute(`/boards/${board.id}`, { boardsApi: fakeBoardsApi([board]) })
      await screen.findByRole('list', { name: 'To do' })

      sortBy('Task')
      expect(rows('To do')).toEqual(['DES-2', 'DES-3', 'DES-1'])

      sortBy('Priority')
      expect(header('Task')).toHaveAttribute('aria-sort', 'none')
      expect(header('Priority')).toHaveAttribute('aria-sort', 'ascending')
      expect(rows('To do')).toEqual(['DES-3', 'DES-1', 'DES-2'])
      sortBy('Priority')
      expect(rows('To do')).toEqual(['DES-1', 'DES-3', 'DES-2'])
    })

    it('keeps folded sections and the focus when the sort changes', async () => {
      const board = sortableBoard()
      renderRoute(`/boards/${board.id}`, { boardsApi: fakeBoardsApi([board]) })
      fireEvent.click(
        await screen.findByRole('button', { name: 'In progress 1' })
      )
      const due = within(header('Due')).getByRole('button', { name: 'Due' })
      due.focus()

      sortBy('Due')
      sortBy('Due')
      sortBy('Due')
      expect(due).toHaveFocus()
      expect(screen.queryByRole('list', { name: 'In progress' })).toBeNull()
    })

    it('keeps the sort after a reload, with no row to drag', async () => {
      const board = sortableBoard()
      const boardsApi = fakeBoardsApi([board])
      const first = renderRoute(`/boards/${board.id}`, { boardsApi })
      await screen.findByRole('list', { name: 'To do' })
      sortBy('Due')
      first.unmount()

      renderRoute(`/boards/${board.id}`, { boardsApi })
      await screen.findByRole('list', { name: 'To do' })
      expect(header('Due')).toHaveAttribute('aria-sort', 'ascending')
      expect(rows('To do')).toEqual(['DES-3', 'DES-2', 'DES-1'])
      for (const row of screen.getAllByRole('listitem')) {
        expect(row).not.toHaveAttribute('aria-roledescription')
      }
    })
  })

  it('opens a task from its row, which has no done checkbox', async () => {
    const board = designBoard({ layout: 'list', defaultLayout: 'list' })
    renderRoute(`/boards/${board.id}`, { boardsApi: fakeBoardsApi([board]) })

    const row = within(
      await screen.findByRole('listitem', { name: 'DES-2 Palette' })
    )
    expect(
      row.getAllByRole('checkbox').map(box => box.getAttribute('aria-label'))
    ).toEqual(['Select DES-2'])

    fireEvent.click(row.getByRole('button', { name: 'Palette' }))
    expect(
      await screen.findByRole('dialog', { name: 'DES-2 Palette' })
    ).toBeVisible()
  })

  it('places dated tasks on a month calendar, undated ones aside', async () => {
    const board = designBoard({ layout: 'calendar', defaultLayout: 'calendar' })
    renderRoute(`/boards/${board.id}`, { boardsApi: fakeBoardsApi([board]) })

    const today = await todayCell()
    expect(within(today).getByText('Logo')).toBeVisible()
    expect(
      within(screen.getByRole('list', { name: 'No date' })).getByText('Palette')
    ).toBeVisible()
  })

  it('adds a task due on a day from its +', async () => {
    const board = designBoard({ layout: 'calendar', defaultLayout: 'calendar' })
    const { router } = renderRoute(`/boards/${board.id}`, {
      boardsApi: fakeBoardsApi([board])
    })
    const day = formatDay(localToday(), 'en')

    fireEvent.click(
      await screen.findByRole('button', { name: `Add a task due on ${day}` })
    )
    const dialog = within(
      await screen.findByRole('dialog', { name: 'Create a task' })
    )
    expect(router.state.location.search).toBe(`?new=task&due=${localToday()}`)
    expect(dialog.getByRole('button', { name: 'Dates: Today' })).toBeVisible()
    fireEvent.change(dialog.getByRole('textbox', { name: 'Task title' }), {
      target: { value: 'Moodboard' }
    })
    fireEvent.click(dialog.getByRole('button', { name: 'Create' }))

    await waitFor(() => {
      expect(board.tasks).toContainEqual(
        expect.objectContaining({ title: 'Moodboard', dueDate: localToday() })
      )
    })
    expect(router.state.location.search).toBe('')
  })

  it('adds a task due on a day from a click on its empty part', async () => {
    const board = designBoard({ layout: 'calendar', defaultLayout: 'calendar' })
    renderRoute(`/boards/${board.id}`, { boardsApi: fakeBoardsApi([board]) })

    fireEvent.click(await todayCell())

    const dialog = within(
      await screen.findByRole('dialog', { name: 'Create a task' })
    )
    expect(dialog.getByRole('button', { name: 'Dates: Today' })).toBeVisible()
  })

  it('opens a task rather than adding one when its chip in a day is clicked', async () => {
    const board = designBoard({ layout: 'calendar', defaultLayout: 'calendar' })
    renderRoute(`/boards/${board.id}`, { boardsApi: fakeBoardsApi([board]) })
    const today = await todayCell()

    fireEvent.click(within(today).getByRole('button', { name: 'Logo' }))

    expect(
      await screen.findByRole('dialog', { name: 'DES-1 Logo' })
    ).toBeVisible()
    expect(screen.queryByRole('dialog', { name: 'Create a task' })).toBe(null)
  })

  it('adds a task without a date from the + of No date', async () => {
    const board = designBoard({ layout: 'calendar', defaultLayout: 'calendar' })
    board.tasks = board.tasks.filter(task => task.dueDate !== null)
    renderRoute(`/boards/${board.id}`, { boardsApi: fakeBoardsApi([board]) })

    fireEvent.click(
      await screen.findByRole('button', { name: 'Add a task without a date' })
    )

    const dialog = within(
      await screen.findByRole('dialog', { name: 'Create a task' })
    )
    expect(dialog.getByRole('button', { name: 'Dates: None' })).toBeVisible()
  })

  it('offers no way to add a task to a read only board', async () => {
    const board = designBoard({
      layout: 'calendar',
      defaultLayout: 'calendar',
      role: 'viewer'
    })
    renderRoute(`/boards/${board.id}`, { boardsApi: fakeBoardsApi([board]) })

    await todayCell()
    expect(screen.queryByRole('button', { name: /^Add a task/ })).toBe(null)
  })

  it('offers no row to drag on a read only list', async () => {
    const board = designBoard({
      layout: 'list',
      defaultLayout: 'list',
      role: 'viewer'
    })
    const [todo] = board.sections
    board.tasks.push(aTask(todo ?? null, { key: 'DES-3', title: 'Icons' }))
    renderRoute(`/boards/${board.id}`, { boardsApi: fakeBoardsApi([board]) })

    await screen.findByRole('listitem', { name: 'DES-3 Icons' })
    for (const row of screen.getAllByRole('listitem')) {
      expect(row).not.toHaveAttribute('aria-roledescription')
    }
  })

  it('names the weekdays, marks today and comes back to it', async () => {
    const board = designBoard({ layout: 'calendar', defaultLayout: 'calendar' })
    renderRoute(`/boards/${board.id}`, { boardsApi: fakeBoardsApi([board]) })

    const today = await todayCell()
    expect(today).toHaveAttribute('aria-current', 'date')
    expect(screen.queryAllByRole('region')).toEqual([])
    expect(screen.getByText('Mon')).toBeVisible()
    const month = new Intl.DateTimeFormat('en', {
      month: 'long',
      year: 'numeric'
    }).format(new Date())
    expect(screen.getByRole('heading', { name: month })).toBeVisible()

    fireEvent.click(screen.getByRole('button', { name: 'Next month' }))
    expect(screen.queryByRole('heading', { name: month })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Today' }))
    expect(screen.getByRole('heading', { name: month })).toBeVisible()
  })

  it.each([
    ['en', 'Sun'],
    ['fr', 'lun.']
  ] as const)(
    'starts the calendar weeks on the first day of the %s locale',
    async (lang, first) => {
      const board = designBoard({
        layout: 'calendar',
        defaultLayout: 'calendar'
      })
      renderRoute(`/boards/${board.id}`, {
        boardsApi: fakeBoardsApi([board]),
        lang
      })

      const header = (await screen.findByText(first)).parentElement
      expect(header?.firstElementChild).toHaveTextContent(first)
    }
  )

  it('opens a task from its day', async () => {
    const board = designBoard({ layout: 'calendar', defaultLayout: 'calendar' })
    renderRoute(`/boards/${board.id}`, { boardsApi: fakeBoardsApi([board]) })

    const today = await todayCell()
    fireEvent.click(within(today).getByRole('button', { name: 'Logo' }))

    expect(
      await screen.findByRole('dialog', { name: 'DES-1 Logo' })
    ).toBeVisible()
  })

  describe('the week', () => {
    const periods = () => within(screen.getByRole('group', { name: 'Period' }))
    const weekBoard = () => {
      const board = designBoard({
        layout: 'calendar',
        defaultLayout: 'calendar'
      })
      const [todo] = board.sections
      board.tasks.push(
        aTask(todo ?? null, {
          key: 'DES-3',
          title: 'Kickoff',
          dueDate: localToday(),
          dueTime: '09:30'
        })
      )
      return board
    }
    const days = () =>
      screen
        .getAllByRole('group')
        .filter(group => /\d{4}/.test(group.getAttribute('aria-label') ?? ''))

    it('shows the seven days of this week, each task with its time', async () => {
      const board = weekBoard()
      renderRoute(`/boards/${board.id}`, { boardsApi: fakeBoardsApi([board]) })
      await todayCell()

      fireEvent.click(periods().getByRole('button', { name: 'Week' }))

      expect(days()).toHaveLength(7)
      const today = within(await todayCell())
      expect(today.getByRole('button', { name: 'Logo' })).toBeVisible()
      expect(today.getByRole('button', { name: '09:30 Kickoff' })).toBeVisible()
      expect(
        within(screen.getByRole('list', { name: 'No date' })).getByText(
          'Palette'
        )
      ).toBeVisible()
    })

    it('goes to the next week and back to today', async () => {
      const board = weekBoard()
      renderRoute(`/boards/${board.id}`, { boardsApi: fakeBoardsApi([board]) })
      await todayCell()
      fireEvent.click(periods().getByRole('button', { name: 'Week' }))
      const later = formatDay(addDays(localToday(), 7), 'en')

      fireEvent.click(screen.getByRole('button', { name: 'Next week' }))
      expect(screen.getByRole('group', { name: later })).toBeVisible()
      expect(days()).toHaveLength(7)
      fireEvent.click(screen.getByRole('button', { name: 'Previous week' }))
      fireEvent.click(screen.getByRole('button', { name: 'Previous week' }))
      expect(screen.queryByRole('group', { name: later })).toBeNull()
      fireEvent.click(screen.getByRole('button', { name: 'Today' }))
      expect(await todayCell()).toBeVisible()
    })

    it('keeps the week after a reload', async () => {
      const board = weekBoard()
      const boardsApi = fakeBoardsApi([board])
      const first = renderRoute(`/boards/${board.id}`, { boardsApi })
      await todayCell()
      fireEvent.click(periods().getByRole('button', { name: 'Week' }))
      first.unmount()

      renderRoute(`/boards/${board.id}`, { boardsApi })
      await todayCell()
      expect(periods().getByRole('button', { name: 'Week' })).toHaveAttribute(
        'aria-pressed',
        'true'
      )
      expect(days()).toHaveLength(7)
    })
  })

  describe('rescheduling from the keyboard', () => {
    const calendarBoard = (role: 'admin' | 'viewer' = 'admin') =>
      designBoard({ layout: 'calendar', defaultLayout: 'calendar', role })
    const press = async (chip: Element, ...codes: string[]) => {
      for (const code of codes) {
        // A chip whose day the month no longer shows takes its focus along.
        fireEvent.keyDown(chip.isConnected ? chip : document.body, {
          key: code === 'Space' ? ' ' : code,
          code
        })
        // dnd-kit listens for the keys that follow a pick up on a timer.
        await act(() => new Promise(resolve => setTimeout(resolve, 20)))
      }
    }
    const announced = () =>
      document.querySelector('[id^="DndLiveRegion"]')?.textContent
    const longDay = (day: string) =>
      new Intl.DateTimeFormat('en', {
        dateStyle: 'full',
        timeZone: 'UTC'
      }).format(new Date(`${day}T00:00:00Z`))
    const cellOf = (day: string) =>
      screen.getByRole('group', {
        name: new RegExp(`^${formatDay(day, 'en')}`)
      })

    it('moves a task two days later and says where it went', async () => {
      const board = calendarBoard()
      const boardsApi = fakeBoardsApi([board])
      renderRoute(`/boards/${board.id}`, { boardsApi })
      const later = addDays(localToday(), 2)

      const chip = within(await todayCell()).getByRole('button', {
        name: 'Logo'
      })
      await press(chip, 'Space', 'ArrowRight', 'ArrowRight', 'Space')

      expect(announced()).toBe(`DES-1 Logo dropped in ${longDay(later)}.`)
      expect(boardsApi.editTask).toHaveBeenCalledWith(
        board.id,
        board.tasks[0]?.id,
        { dueDate: later }
      )
      expect(
        await within(cellOf(later)).findByRole('button', { name: 'Logo' })
      ).toBeVisible()
    })

    it('keeps the gap to the deadline', async () => {
      const board = calendarBoard()
      Object.assign(board.tasks[0] ?? {}, {
        dueTime: '15:00',
        deadline: addDays(localToday(), 2)
      })
      const boardsApi = fakeBoardsApi([board])
      renderRoute(`/boards/${board.id}`, { boardsApi })

      const chip = within(await todayCell()).getByRole('button', {
        name: 'Logo'
      })
      await press(chip, 'Space', 'ArrowDown', 'Space')

      expect(boardsApi.editTask).toHaveBeenCalledWith(
        board.id,
        board.tasks[0]?.id,
        {
          dueDate: addDays(localToday(), 7),
          deadline: addDays(localToday(), 9)
        }
      )
    })

    it('gives a task of No date the day it is dropped on', async () => {
      const board = calendarBoard()
      const boardsApi = fakeBoardsApi([board])
      renderRoute(`/boards/${board.id}`, { boardsApi })
      await todayCell()

      const chip = within(
        screen.getByRole('list', { name: 'No date' })
      ).getByRole('button', { name: 'Palette' })
      await press(chip, 'Space', 'ArrowRight', 'Space')

      expect(boardsApi.editTask).toHaveBeenCalledWith(
        board.id,
        board.tasks[1]?.id,
        { dueDate: localToday() }
      )
      expect(
        await within(await todayCell()).findByRole('button', {
          name: 'Palette'
        })
      ).toBeVisible()
    })

    it('shows the next month when a move leaves this one', async () => {
      const board = calendarBoard()
      renderRoute(`/boards/${board.id}`, { boardsApi: fakeBoardsApi([board]) })
      const month = (day: string) =>
        new Intl.DateTimeFormat('en', {
          month: 'long',
          year: 'numeric',
          timeZone: 'UTC'
        }).format(new Date(`${day}T00:00:00Z`))

      const chip = within(await todayCell()).getByRole('button', {
        name: 'Logo'
      })
      await press(chip, 'Space', ...Array<string>(5).fill('ArrowDown'))

      expect(
        screen.getByRole('heading', {
          name: month(addDays(localToday(), 35))
        })
      ).toBeVisible()
      await press(chip, 'Escape')
      expect(announced()).toBe('Moving DES-1 Logo was canceled.')
      expect(
        screen.getByRole('heading', { name: month(localToday()) })
      ).toBeVisible()
    })

    it('puts the task back and says so when the change fails', async () => {
      const board = calendarBoard()
      const boardsApi = fakeBoardsApi([board])
      boardsApi.editTask.mockRejectedValue(new Error('offline'))
      renderRoute(`/boards/${board.id}`, { boardsApi })

      const chip = within(await todayCell()).getByRole('button', {
        name: 'Logo'
      })
      await press(chip, 'Space', 'ArrowRight', 'Space')

      expect(
        await screen.findByText('The change could not be saved.')
      ).toBeVisible()
      expect(
        within(await todayCell()).getByRole('button', { name: 'Logo' })
      ).toBeVisible()
    })

    it('moves a task to another day of the week, keeping its time', async () => {
      const board = calendarBoard()
      Object.assign(board.tasks[0] ?? {}, { dueTime: '15:00' })
      const boardsApi = fakeBoardsApi([board])
      renderRoute(`/boards/${board.id}`, { boardsApi })
      await todayCell()
      fireEvent.click(
        within(screen.getByRole('group', { name: 'Period' })).getByRole(
          'button',
          { name: 'Week' }
        )
      )
      const later = addDays(localToday(), 1)

      const chip = within(await todayCell()).getByRole('button', {
        name: '15:00 Logo'
      })
      await press(chip, 'Space', 'ArrowRight', 'Space')

      expect(boardsApi.editTask).toHaveBeenCalledWith(
        board.id,
        board.tasks[0]?.id,
        { dueDate: later }
      )
      expect(
        await within(cellOf(later)).findByRole('button', {
          name: '15:00 Logo'
        })
      ).toBeVisible()
    })

    it('opens the task on Enter', async () => {
      const board = calendarBoard()
      renderRoute(`/boards/${board.id}`, { boardsApi: fakeBoardsApi([board]) })

      const chip = within(await todayCell()).getByRole('button', {
        name: 'Logo'
      })
      await press(chip, 'Enter')
      fireEvent.click(chip)

      expect(
        await screen.findByRole('dialog', { name: 'DES-1 Logo' })
      ).toBeVisible()
      expect(announced() ?? '').toBe('')
    })

    it('lets a viewer open tasks but not move them', async () => {
      const board = calendarBoard('viewer')
      const boardsApi = fakeBoardsApi([board])
      renderRoute(`/boards/${board.id}`, { boardsApi })

      const chip = within(await todayCell()).getByRole('button', {
        name: 'Logo'
      })
      expect(chip).not.toHaveAttribute('aria-roledescription')
      await press(chip, 'Space', 'ArrowRight', 'Space')

      expect(boardsApi.editTask).not.toHaveBeenCalled()
    })
  })

  it('lets an admin make the current layout the board default', async () => {
    const board = designBoard()
    const boardsApi = fakeBoardsApi([board])
    renderRoute(`/boards/${board.id}`, { boardsApi })

    await screen.findByRole('heading', { level: 1, name: 'Design' })
    fireEvent.click(screen.getByRole('button', { name: 'Board options' }))
    expect(
      within(await screen.findByRole('menu')).queryByRole('menuitem', {
        name: 'Use as default layout'
      })
    ).toBeNull()
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
    await waitFor(() => {
      expect(screen.queryByRole('menu')).toBeNull()
    })
    fireEvent.click(layouts().getByRole('button', { name: 'Calendar' }))
    await screen.findByRole('list', { name: 'No date' })
    fireEvent.click(screen.getByRole('button', { name: 'Board options' }))
    fireEvent.click(
      await screen.findByRole('menuitem', { name: 'Use as default layout' })
    )

    await screen.findByRole('list', { name: 'No date' })
    expect(boardsApi.setDefaultLayout).toHaveBeenCalledWith(
      board.id,
      'calendar'
    )
  })

  describe('task panel', () => {
    const panel = () => screen.queryByRole('dialog', { name: 'DES-1 Logo' })

    it('stays closed when the view changes after closing a deep-linked task', async () => {
      const board = designBoard()
      const { router } = renderRoute(`/boards/${board.id}?task=DES-1`, {
        boardsApi: fakeBoardsApi([board])
      })

      const open = await screen.findByRole('dialog', { name: 'DES-1 Logo' })
      fireEvent.click(within(open).getByRole('button', { name: 'Close' }))
      await waitFor(() => {
        expect(panel()).toBeNull()
      })
      expect(router.state.location.search).toBe('')

      fireEvent.click(layouts().getByRole('button', { name: 'List' }))
      await screen.findByRole('list', { name: 'In progress' })
      expect(panel()).toBeNull()

      fireEvent.click(layouts().getByRole('button', { name: 'Calendar' }))
      await screen.findByRole('button', { name: 'Logo' })
      expect(panel()).toBeNull()
      expect(router.state.location.search).toBe('')
    })

    it.each(['board', 'list', 'calendar'] as const)(
      'opens a deep-linked task in the %s view',
      async layout => {
        const board = designBoard({ layout, defaultLayout: layout })
        renderRoute(`/boards/${board.id}?task=DES-1`, {
          boardsApi: fakeBoardsApi([board])
        })

        expect(
          await screen.findByRole('dialog', { name: 'DES-1 Logo' })
        ).toBeInTheDocument()
      }
    )
  })
})
