import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { addDays } from '@/application/reschedule'
import { aBoard, aTask, fakeBoardsApi } from '@/testing/fakeBoardsApi'
import { renderRoute } from '@/testing/renderWithProviders'
import { localToday } from '@/ui/boards/dueLabel'

const today = localToday()

function roadmap(role: 'admin' | 'viewer' = 'admin') {
  const board = aBoard({
    name: 'Roadmap',
    keyPrefix: 'RM',
    layout: 'gantt',
    defaultLayout: 'gantt',
    role
  })
  const [todo, doing] = board.sections
  board.tasks = [
    aTask(todo ?? null, {
      key: 'RM-1',
      title: 'Discovery',
      startDate: today,
      dueDate: addDays(today, 4)
    }),
    aTask(todo ?? null, { key: 'RM-2', title: 'Unplanned' }),
    aTask(doing ?? null, {
      key: 'RM-3',
      title: 'Beta',
      dueDate: addDays(today, 10),
      deadline: addDays(today, 11)
    })
  ]
  return board
}

const bar = (name: RegExp) => screen.findByRole('button', { name })

describe('the Gantt layout', () => {
  it('groups the tasks by column, in the board order, each on a bar', async () => {
    const board = roadmap()
    renderRoute(`/boards/${board.id}`, { boardsApi: fakeBoardsApi([board]) })

    const todo = await screen.findByRole('list', { name: 'To do' })
    expect(
      within(todo)
        .getAllByRole('listitem')
        .map(item => item.textContent)
    ).toEqual([
      expect.stringContaining('Discovery'),
      expect.stringContaining('Unplanned')
    ])
    expect(await bar(/^RM-1 Discovery, /)).toBeInTheDocument()
    expect(
      within(screen.getByRole('list', { name: 'In progress' })).getByRole(
        'button',
        { name: /^RM-3 Beta, / }
      )
    ).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^RM-2 Unplanned, / })).toBe(
      null
    )
  })

  it('never shows a task with a past start date and no due date as late', async () => {
    const board = roadmap()
    const [, unplanned] = board.tasks
    if (unplanned) unplanned.startDate = addDays(today, -3)
    renderRoute(`/boards/${board.id}`, { boardsApi: fakeBoardsApi([board]) })

    expect(await bar(/^RM-2 Unplanned/)).toHaveAttribute('data-tone', 'neutral')
  })

  it('marks a deadline on its day, apart from the bar', async () => {
    const board = roadmap()
    renderRoute(`/boards/${board.id}`, { boardsApi: fakeBoardsApi([board]) })

    const row = (await bar(/^RM-3 Beta/)).closest('li')
    if (!row) throw new Error('no row')

    expect(within(row).getByRole('img', { name: /^Deadline / })).toBeVisible()
  })

  it('lets editors pick a row up by its grip, from the keyboard too', async () => {
    const board = roadmap()
    renderRoute(`/boards/${board.id}`, { boardsApi: fakeBoardsApi([board]) })

    const grip = await screen.findByLabelText('Move RM-1 Discovery')
    expect(grip).toHaveAttribute('aria-roledescription', 'draggable task')
    expect(grip).toHaveAttribute('tabindex', '0')
    expect(
      document.getElementById(grip.getAttribute('aria-describedby') ?? '')
    ).toHaveTextContent('To move a task, press space or enter.')
    fireEvent.keyDown(grip, { key: ' ', code: 'Space' })
    await waitFor(() => {
      expect(document.querySelector('[id^="DndLiveRegion"]')?.textContent).toBe(
        'Picked up RM-1 Discovery.'
      )
    })
    fireEvent.keyDown(grip, { key: 'Escape', code: 'Escape' })
  })

  it('keeps the rows in place for a viewer', async () => {
    const board = roadmap('viewer')
    renderRoute(`/boards/${board.id}`, { boardsApi: fakeBoardsApi([board]) })

    expect(await bar(/^RM-1 Discovery/)).toBeInTheDocument()
    expect(screen.queryByLabelText('Move RM-1 Discovery')).toBeNull()
  })

  it('folds a column', async () => {
    const board = roadmap()
    renderRoute(`/boards/${board.id}`, { boardsApi: fakeBoardsApi([board]) })

    fireEvent.click(await screen.findByRole('button', { name: /^To do/ }))

    expect(screen.queryByRole('list', { name: 'To do' })).toBeNull()
  })

  it('keeps the scale picked for the board', async () => {
    const board = roadmap()
    renderRoute(`/boards/${board.id}`, { boardsApi: fakeBoardsApi([board]) })
    const scale = within(await screen.findByRole('group', { name: 'Scale' }))

    fireEvent.click(scale.getByRole('button', { name: 'Quarter' }))

    expect(scale.getByRole('button', { name: 'Quarter' })).toHaveAttribute(
      'aria-pressed',
      'true'
    )
    expect(localStorage.getItem(`twake-tasks.ganttScale.${board.id}`)).toBe(
      'quarter'
    )
  })

  it('moves a task a day later from the keyboard, with its start and due dates', async () => {
    const board = roadmap()
    const boardsApi = fakeBoardsApi([board])
    renderRoute(`/boards/${board.id}`, { boardsApi })

    fireEvent.keyDown(await bar(/^RM-1 Discovery/), { key: 'ArrowRight' })

    await waitFor(() => {
      expect(boardsApi.editTask).toHaveBeenCalledWith(
        board.id,
        board.tasks[0]?.id,
        { startDate: addDays(today, 1), dueDate: addDays(today, 5) }
      )
    })
  })

  it('moves only the due date with Shift, up to the deadline, and the start date with Alt', async () => {
    const board = roadmap()
    const boardsApi = fakeBoardsApi([board])
    renderRoute(`/boards/${board.id}`, { boardsApi })

    const beta = await bar(/^RM-3 Beta/)
    fireEvent.keyDown(beta, { key: 'ArrowRight', shiftKey: true })
    await waitFor(() => {
      expect(boardsApi.editTask).toHaveBeenCalledWith(
        board.id,
        board.tasks[2]?.id,
        { dueDate: addDays(today, 11) }
      )
    })
    fireEvent.keyDown(beta, { key: 'ArrowRight', shiftKey: true })
    await waitFor(() => {
      expect(boardsApi.editTask).toHaveBeenLastCalledWith(
        board.id,
        board.tasks[2]?.id,
        { dueDate: addDays(today, 11) }
      )
    })
    fireEvent.keyDown(await bar(/^RM-1 Discovery/), {
      key: 'ArrowLeft',
      altKey: true
    })
    await waitFor(() => {
      expect(boardsApi.editTask).toHaveBeenCalledWith(
        board.id,
        board.tasks[0]?.id,
        { startDate: addDays(today, -1) }
      )
    })
  })

  it('drags a bar two days later', async () => {
    const board = roadmap()
    const boardsApi = fakeBoardsApi([board])
    renderRoute(`/boards/${board.id}`, { boardsApi })

    const discovery = await bar(/^RM-1 Discovery/)
    fireEvent.pointerDown(discovery, { button: 0, clientX: 400 })
    fireEvent.pointerMove(window, { clientX: 400 + 2 * 36 })
    fireEvent.pointerUp(window, { clientX: 400 + 2 * 36 })

    await waitFor(() => {
      expect(boardsApi.editTask).toHaveBeenCalledWith(
        board.id,
        board.tasks[0]?.id,
        { startDate: addDays(today, 2), dueDate: addDays(today, 6) }
      )
    })
  })

  it('gives no dates when the browser takes a touch over to scroll', async () => {
    const board = roadmap()
    const boardsApi = fakeBoardsApi([board])
    renderRoute(`/boards/${board.id}`, { boardsApi })

    const row = (await screen.findByText('Unplanned')).closest('li')
    const track = row?.querySelector('[data-gantt-track]')
    if (!track) throw new Error('no track')
    fireEvent.pointerDown(track, { button: 0, clientX: 36 * 10 })
    fireEvent.pointerCancel(window)

    await new Promise(resolve => setTimeout(resolve, 50))
    expect(boardsApi.editTask).not.toHaveBeenCalled()
  })

  it('opens a task from its bar after a drag that ended off it', async () => {
    const board = roadmap()
    renderRoute(`/boards/${board.id}`, { boardsApi: fakeBoardsApi([board]) })

    const discovery = await bar(/^RM-1 Discovery/)
    fireEvent.pointerDown(discovery, { button: 0, clientX: 400 })
    fireEvent.pointerMove(window, { clientX: 400 + 2 * 36 })
    fireEvent.pointerUp(window, { clientX: 400 + 2 * 36 })
    await new Promise(resolve => setTimeout(resolve))
    fireEvent.click(await bar(/^RM-1 Discovery/))

    expect(
      await screen.findByRole('dialog', { name: 'RM-1 Discovery' })
    ).toBeVisible()
  })

  it('opens a task from its bar', async () => {
    const board = roadmap()
    renderRoute(`/boards/${board.id}`, { boardsApi: fakeBoardsApi([board]) })

    fireEvent.click(await bar(/^RM-1 Discovery/))

    expect(
      await screen.findByRole('dialog', { name: 'RM-1 Discovery' })
    ).toBeVisible()
  })

  it('lets a viewer look but not move', async () => {
    const board = roadmap('viewer')
    const boardsApi = fakeBoardsApi([board])
    renderRoute(`/boards/${board.id}`, { boardsApi })

    fireEvent.keyDown(await bar(/^RM-1 Discovery/), { key: 'ArrowRight' })

    expect(boardsApi.editTask).not.toHaveBeenCalled()
  })

  describe('adding a task from a column', () => {
    const open = async () => {
      fireEvent.click(
        await screen.findByRole('button', { name: 'Add a task to To do' })
      )
      return screen.getByRole('textbox', { name: 'Add a task to To do' })
    }

    it('adds it to the column on Enter, and stays open for the next', async () => {
      const board = roadmap()
      const boardsApi = fakeBoardsApi([board])
      renderRoute(`/boards/${board.id}`, { boardsApi })

      const title = await open()
      fireEvent.change(title, { target: { value: 'Pilot' } })
      fireEvent.keyDown(title, { key: 'Enter' })

      await waitFor(() => {
        expect(boardsApi.createTask).toHaveBeenCalledWith(board.id, {
          sectionId: board.sections[0]?.id,
          title: 'Pilot'
        })
      })
      await waitFor(() => {
        expect(title).toHaveValue('')
      })
      expect(title).toHaveFocus()
      expect(boardsApi.editTask).not.toHaveBeenCalled()
    })

    it('gives it, with its dates, the priority the board is filtered on', async () => {
      const board = roadmap()
      const boardsApi = fakeBoardsApi([board])
      renderRoute(`/boards/${board.id}?priority=2`, { boardsApi })

      const title = await open()
      const track = title.closest('li')?.querySelector('[data-gantt-track]')
      if (!track) throw new Error('no track')
      fireEvent.pointerDown(track, { button: 0, clientX: 36 * 10 })
      fireEvent.pointerMove(window, { clientX: 36 * 11 })
      fireEvent.pointerUp(window, { clientX: 36 * 11 })
      fireEvent.change(title, { target: { value: 'Pilot' } })
      fireEvent.keyDown(title, { key: 'Enter' })

      await waitFor(() => {
        expect(boardsApi.editTask).toHaveBeenCalledTimes(1)
      })
      const changes = boardsApi.editTask.mock.calls[0]?.[2]
      expect(changes?.priority).toBe(2)
      expect(changes?.startDate).toBe(
        changes?.dueDate && addDays(changes.dueDate, -1)
      )
    })

    it('gives it the dates drawn along its row', async () => {
      const board = roadmap()
      const boardsApi = fakeBoardsApi([board])
      renderRoute(`/boards/${board.id}`, { boardsApi })

      const title = await open()
      const track = title.closest('li')?.querySelector('[data-gantt-track]')
      if (!track) throw new Error('no track')
      fireEvent.pointerDown(track, { button: 0, clientX: 36 * 10 })
      fireEvent.pointerMove(window, { clientX: 36 * 13 })
      fireEvent.pointerUp(window, { clientX: 36 * 13 })
      fireEvent.change(title, { target: { value: 'Pilot' } })
      fireEvent.keyDown(title, { key: 'Enter' })

      await waitFor(() => {
        expect(boardsApi.editTask).toHaveBeenCalledTimes(1)
      })
      const changes = boardsApi.editTask.mock.calls[0]?.[2]
      expect(
        (Date.parse(changes?.dueDate ?? '') -
          Date.parse(changes?.startDate ?? '')) /
          86_400_000
      ).toBe(3)
    })

    it('is done once the task exists, even when its dates fail', async () => {
      const board = roadmap()
      const boardsApi = fakeBoardsApi([board])
      boardsApi.editTask.mockRejectedValueOnce(new Error('down'))
      renderRoute(`/boards/${board.id}`, { boardsApi })

      const title = await open()
      const track = title.closest('li')?.querySelector('[data-gantt-track]')
      if (!track) throw new Error('no track')
      fireEvent.pointerDown(track, { button: 0, clientX: 36 * 10 })
      fireEvent.pointerUp(window, { clientX: 36 * 13 })
      fireEvent.change(title, { target: { value: 'Pilot' } })
      fireEvent.keyDown(title, { key: 'Enter' })

      await waitFor(() => {
        expect(title).toHaveValue('')
      })
      expect(boardsApi.createTask).toHaveBeenCalledTimes(1)
      expect(
        await screen.findByText('The change could not be saved.')
      ).toBeVisible()
    })

    it('keeps the row when Escape only gives up a range being drawn', async () => {
      const board = roadmap()
      renderRoute(`/boards/${board.id}`, { boardsApi: fakeBoardsApi([board]) })

      const title = await open()
      const track = title.closest('li')?.querySelector('[data-gantt-track]')
      if (!track) throw new Error('no track')
      fireEvent.change(title, { target: { value: 'Spec' } })
      fireEvent.pointerDown(track, { button: 0, clientX: 36 * 10 })
      fireEvent.keyDown(title, { key: 'Escape' })

      expect(
        screen.getByRole('textbox', { name: 'Add a task to To do' })
      ).toHaveValue('Spec')
    })

    it('closes on Escape', async () => {
      const board = roadmap()
      renderRoute(`/boards/${board.id}`, { boardsApi: fakeBoardsApi([board]) })

      fireEvent.keyDown(await open(), { key: 'Escape' })

      expect(
        screen.queryByRole('textbox', { name: 'Add a task to To do' })
      ).toBeNull()
    })

    it('is not offered to a viewer', async () => {
      const board = roadmap('viewer')
      renderRoute(`/boards/${board.id}`, { boardsApi: fakeBoardsApi([board]) })

      await bar(/^RM-1 Discovery/)
      expect(
        screen.queryByRole('button', { name: 'Add a task to To do' })
      ).toBeNull()
    })
  })
})
