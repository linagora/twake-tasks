import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { inDays, localToday, localZone } from '@/ui/boards/dueLabel'
import { aBoard, fakeBoardsApi } from '@/testing/fakeBoardsApi'
import { renderRoute } from '@/testing/renderWithProviders'
import { typeRichText } from '@/testing/richText'

async function openNewTask(
  seed?: (
    boardsApi: ReturnType<typeof fakeBoardsApi>,
    design: ReturnType<typeof aBoard>
  ) => Promise<unknown>
) {
  const inbox = aBoard({
    name: 'Inbox',
    keyPrefix: 'INB',
    inbox: true,
    sections: []
  })
  const design = aBoard({
    name: 'Product Design',
    keyPrefix: 'DES',
    members: [{ userId: 'u-ana', email: 'ana@example.com', name: 'Ana Lopez' }],
    labels: [{ id: 'l1', name: 'ops', color: null }]
  })
  const boardsApi = fakeBoardsApi([inbox, design])
  await seed?.(boardsApi, design)
  renderRoute(`/boards/${design.id}`, { boardsApi })
  fireEvent.click(await screen.findByRole('button', { name: 'Create task' }))
  const dialog = within(
    await screen.findByRole('dialog', { name: 'Create a task' })
  )
  const title = () => dialog.getByRole('textbox', { name: 'Task title' })
  const create = () => dialog.getByRole('button', { name: 'Create' })
  return { dialog, title, create, inbox, design, boardsApi }
}

describe('NewTaskDialog', () => {
  it('creates the task in the board it is opened from, then closes', async () => {
    const { title, create, design } = await openNewTask()
    expect(title()).toHaveFocus()

    fireEvent.change(title(), { target: { value: 'Logo' } })
    fireEvent.click(create())

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBe(null)
    })
    expect(design.tasks).toMatchObject([{ key: 'DES-1', title: 'Logo' }])
    expect(
      await screen.findByRole('button', { name: 'Logo' })
    ).toBeInTheDocument()
  })

  it('shows the board, the section, the description and every property at once', async () => {
    const { dialog } = await openNewTask()

    expect(
      await dialog.findByRole('combobox', { name: 'Board' })
    ).toHaveTextContent('Product Design')
    expect(
      await dialog.findByRole('combobox', { name: 'Section' })
    ).toHaveTextContent('To do')
    for (const name of ['Board', 'Section']) {
      const picker = dialog.getByRole('combobox', { name })
      expect(
        document.getElementById(picker.getAttribute('aria-labelledby') ?? '')
      ).toBeVisible()
    }
    expect(dialog.getByRole('button', { name: 'Template' })).toBeVisible()
    expect(
      dialog.getByRole('textbox', { name: 'Description' })
    ).toBeInTheDocument()
    for (const name of [
      'Add assignees',
      'Add labels',
      'Dates: None',
      'Add reminder',
      'Priority: None'
    ]) {
      expect(dialog.getByRole('button', { name })).toBeVisible()
    }
    expect(dialog.getByRole('button', { name: 'Cancel' })).toBeVisible()
    expect(dialog.queryByRole('button', { name: 'Add details' })).toBe(null)
  })

  it('closes from Cancel', async () => {
    const { dialog } = await openNewTask()

    fireEvent.click(dialog.getByRole('button', { name: 'Cancel' }))

    expect(screen.queryByRole('dialog')).toBe(null)
  })

  it('reads the board shown from the cache instead of again', async () => {
    const design = aBoard({ name: 'Product Design', keyPrefix: 'DES' })
    const boardsApi = fakeBoardsApi([design])
    renderRoute(`/boards/${design.id}`, { boardsApi })
    const button = await screen.findByRole('button', { name: 'Create task' })
    await waitFor(() => {
      expect(boardsApi.getBoard).toHaveBeenCalledWith(design.id)
    })
    const reads = boardsApi.getBoard.mock.calls.length

    fireEvent.click(button)
    await screen.findByRole('dialog', { name: 'Create a task' })

    expect(boardsApi.getBoard).toHaveBeenCalledTimes(reads)
  })

  it('says the task was created, with a link to it in its board', async () => {
    const { dialog, title, create } = await openNewTask()
    fireEvent.mouseDown(dialog.getByRole('combobox', { name: 'Board' }))
    fireEvent.click(await screen.findByRole('option', { name: 'Inbox' }))
    fireEvent.change(title(), { target: { value: 'Milk' } })
    fireEvent.click(create())

    const status = await screen.findByRole('status', {
      name: '“Milk” created in Inbox'
    })
    fireEvent.click(
      within(status).getByRole('button', { name: 'See the task' })
    )

    expect(
      await screen.findByRole('dialog', { name: 'INB-1 Milk' })
    ).toBeVisible()
    expect(
      screen.queryByRole('status', { name: '“Milk” created in Inbox' })
    ).toBe(null)
  })

  it('takes the alert away after a few seconds', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      const { title, create } = await openNewTask()
      fireEvent.change(title(), { target: { value: 'Logo' } })
      fireEvent.click(create())
      await screen.findByRole('status', {
        name: '“Logo” created in Product Design'
      })

      await act(() => vi.advanceTimersByTimeAsync(5000))

      await waitFor(() => {
        expect(
          screen.queryByRole('status', {
            name: '“Logo” created in Product Design'
          })
        ).toBe(null)
      })
    } finally {
      vi.useRealTimers()
    }
  })

  it('highlights the new task in its board until a task is opened', async () => {
    const { title, create } = await openNewTask()
    fireEvent.change(title(), { target: { value: 'Logo' } })
    fireEvent.click(create())

    const card = await screen.findByRole('article', { name: 'DES-1 Logo' })
    expect(card).toHaveAttribute('data-new-task')
    fireEvent.click(within(card).getByRole('button', { name: 'Logo' }))

    expect(
      await screen.findByRole('dialog', { name: 'DES-1 Logo' })
    ).toBeVisible()
    expect(
      // Behind the open panel, the board is hidden from assistive technology.
      screen.getByRole('article', { name: 'DES-1 Logo', hidden: true })
    ).not.toHaveAttribute('data-new-task')
  })

  it('asks for a title rather than creating an untitled task', async () => {
    const { dialog, title, create, boardsApi } = await openNewTask()
    fireEvent.change(title(), { target: { value: '   ' } })

    fireEvent.click(create())

    expect(await dialog.findByText("The title can't be empty.")).toBeVisible()
    expect(title()).toHaveAttribute('aria-invalid', 'true')
    expect(title()).toHaveFocus()
    expect(boardsApi.createTask).not.toHaveBeenCalled()
    fireEvent.change(title(), { target: { value: 'Logo' } })
    expect(dialog.queryByText("The title can't be empty.")).toBe(null)
  })

  it('keeps the title label as a tooltip once something is typed', async () => {
    const { title } = await openNewTask()
    fireEvent.change(title(), { target: { value: 'Logo' } })

    expect(title()).toHaveAttribute('title', 'Task title')
    expect(title()).toHaveAttribute('placeholder', 'Task title')
  })

  it('leaves the focus in the description while it is typed', async () => {
    const { dialog, title } = await openNewTask()
    const description = dialog.getByRole('textbox', { name: 'Description' })
    description.focus()

    await typeRichText(description, 'Three variants')

    expect(title()).not.toHaveFocus()
    expect(title()).toHaveValue('')
  })

  it('sets the description, assignees, labels, due date and priority', async () => {
    const { dialog, title, create, design, boardsApi } = await openNewTask()

    fireEvent.change(title(), { target: { value: 'Logo' } })
    await typeRichText(
      dialog.getByRole('textbox', { name: 'Description' }),
      'Three variants'
    )
    fireEvent.click(
      await dialog.findByRole('button', { name: 'Add assignees' })
    )
    const assign = await screen.findByRole('dialog', {
      name: 'Assign the new task'
    })
    fireEvent.click(
      within(assign).getByRole('menuitemcheckbox', { name: /Ana Lopez/ })
    )
    fireEvent.keyDown(assign, { key: 'Escape' })
    expect(await dialog.findByText('Ana Lopez')).toBeVisible()
    fireEvent.click(dialog.getByRole('button', { name: 'Add labels' }))
    const label = await screen.findByRole('dialog', {
      name: 'Label the new task'
    })
    fireEvent.click(
      within(label).getByRole('menuitemcheckbox', { name: 'ops' })
    )
    fireEvent.keyDown(label, { key: 'Escape' })
    fireEvent.click(await dialog.findByRole('button', { name: 'Dates: None' }))
    const due = within(await screen.findByRole('dialog', { name: 'Dates' }))
    fireEvent.click(due.getByRole('button', { name: 'Today' }))
    fireEvent.click(due.getByRole('button', { name: 'Done' }))
    fireEvent.click(dialog.getByRole('button', { name: 'Priority: None' }))
    fireEvent.click(
      await screen.findByRole('menuitemradio', { name: 'Priority 1' })
    )
    fireEvent.click(create())

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBe(null)
    })
    expect(design.tasks).toMatchObject([
      {
        title: 'Logo',
        priority: 1,
        dueDate: localToday(),
        assignees: [{ userId: 'u-ana' }],
        labels: [{ id: 'l1' }]
      }
    ])
    expect(boardsApi.setDescription).toHaveBeenCalledWith(
      design.id,
      design.tasks[0]?.id,
      { markdown: 'Three variants', version: 0 }
    )
  })

  it('creates the task with a due time, a repeat and a reminder', async () => {
    const { dialog, title, create, design, boardsApi } = await openNewTask()
    fireEvent.change(title(), { target: { value: 'Standup' } })

    fireEvent.click(await dialog.findByRole('button', { name: 'Dates: None' }))
    const due = within(await screen.findByRole('dialog', { name: 'Dates' }))
    expect(due.getByRole('button', { name: 'Add an hour' })).toBeDisabled()
    expect(due.getByRole('combobox', { name: 'Repeat' })).toHaveAttribute(
      'aria-disabled',
      'true'
    )
    fireEvent.click(due.getByRole('button', { name: 'Tomorrow' }))
    fireEvent.click(due.getByRole('button', { name: 'Add an hour' }))
    fireEvent.change(
      within(due.getByRole('group', { name: 'Time' })).getByDisplayValue(''),
      { target: { value: '15:00' } }
    )
    fireEvent.mouseDown(due.getByRole('combobox', { name: 'Repeat' }))
    fireEvent.click(await screen.findByRole('option', { name: 'Every week' }))
    fireEvent.click(due.getByRole('button', { name: 'Done' }))
    expect(
      await dialog.findByRole('button', {
        name: 'Dates: Tomorrow, 15:00 · Every week'
      })
    ).toBeVisible()

    fireEvent.click(dialog.getByRole('button', { name: 'Add reminder' }))
    const reminder = within(
      await screen.findByRole('dialog', { name: 'Add reminder' })
    )
    fireEvent.change(reminder.getByRole('combobox', { name: 'Remind me' }), {
      target: { value: '60' }
    })
    fireEvent.click(reminder.getByRole('button', { name: 'Save reminder' }))
    expect(await dialog.findByText('1 hour before')).toBeVisible()
    fireEvent.click(create())

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBe(null)
    })
    expect(design.tasks).toMatchObject([
      {
        title: 'Standup',
        dueDate: inDays(1),
        dueTime: '15:00',
        dueZone: null,
        recurrence: { every: 1, unit: 'weeks', fromCompletion: false }
      }
    ])
    expect(boardsApi.addReminder).toHaveBeenCalledWith(
      design.id,
      design.tasks[0]?.id,
      { beforeMinutes: 60, zone: localZone() }
    )
  })

  it('drops the reminders before the due date when the date is cleared', async () => {
    const { dialog } = await openNewTask()
    fireEvent.click(await dialog.findByRole('button', { name: 'Dates: None' }))
    fireEvent.click(
      within(await screen.findByRole('dialog', { name: 'Dates' })).getByRole(
        'button',
        { name: 'Tomorrow' }
      )
    )
    fireEvent.keyDown(screen.getByRole('dialog', { name: 'Dates' }), {
      key: 'Escape'
    })
    fireEvent.click(dialog.getByRole('button', { name: 'Add reminder' }))
    fireEvent.click(
      within(
        await screen.findByRole('dialog', { name: 'Add reminder' })
      ).getByRole('button', { name: 'Save reminder' })
    )
    expect(await dialog.findByText('At the due time')).toBeVisible()

    fireEvent.click(dialog.getByRole('button', { name: /^Dates: / }))
    fireEvent.click(
      within(await screen.findByRole('dialog', { name: 'Dates' })).getByRole(
        'button',
        { name: 'No date' }
      )
    )

    expect(dialog.queryByText('At the due time')).toBe(null)
  })

  it('refuses a reminder at a time already past', async () => {
    const { dialog } = await openNewTask()
    fireEvent.click(await dialog.findByRole('button', { name: 'Add reminder' }))
    const reminder = within(
      await screen.findByRole('dialog', { name: 'Add reminder' })
    )
    fireEvent.change(reminder.getByDisplayValue(''), {
      target: { value: '01/02/2020 08:00' }
    })
    fireEvent.click(reminder.getByRole('button', { name: 'Save reminder' }))

    expect(await reminder.findByRole('alert')).toHaveTextContent(
      'Pick a time in the future.'
    )
  })

  it('refuses a reminder before a due time already past', async () => {
    const { dialog, title, create, boardsApi } = await openNewTask()
    fireEvent.change(title(), { target: { value: 'Standup' } })
    const dueOn = async (day: string) => {
      fireEvent.click(await dialog.findByRole('button', { name: /^Dates: / }))
      const due = within(await screen.findByRole('dialog', { name: 'Dates' }))
      fireEvent.click(due.getByRole('button', { name: day }))
      const addTime = due.queryByRole('button', { name: 'Add an hour' })
      if (addTime) fireEvent.click(addTime)
      fireEvent.change(
        within(due.getByRole('group', { name: 'Time' })).getByDisplayValue(
          /^$|00:00/
        ),
        { target: { value: '00:00' } }
      )
      fireEvent.click(due.getByRole('button', { name: 'Done' }))
    }
    const addReminder = async () => {
      fireEvent.click(dialog.getByRole('button', { name: 'Add reminder' }))
      const reminder = within(
        await screen.findByRole('dialog', { name: 'Add reminder' })
      )
      fireEvent.click(reminder.getByRole('button', { name: 'Save reminder' }))
      return reminder
    }

    await dueOn('Today')
    expect(await (await addReminder()).findByRole('alert')).toHaveTextContent(
      'Pick a time in the future.'
    )
    fireEvent.keyDown(screen.getByRole('dialog', { name: 'Add reminder' }), {
      key: 'Escape'
    })

    await dueOn('Tomorrow')
    await addReminder()
    expect(await dialog.findByText('At the due time')).toBeVisible()
    await dueOn('Today')
    fireEvent.click(create())

    expect(await dialog.findByRole('alert')).toHaveTextContent(
      'A reminder would go off in the past. Remove it or change the due date.'
    )
    expect(boardsApi.createTask).not.toHaveBeenCalled()
  })

  it('shows the priority as on a card, with its flag and colour', async () => {
    const { dialog } = await openNewTask()
    fireEvent.click(dialog.getByRole('button', { name: 'Priority: None' }))
    const menu = within(await screen.findByRole('menu', { name: 'Priority' }))
    expect(menu.getByRole('menuitemradio', { name: 'None' })).toHaveAttribute(
      'aria-checked',
      'true'
    )
    const option = menu.getByRole('menuitemradio', { name: 'Priority 2' })
    expect(option).toHaveTextContent('P2')
    fireEvent.click(option)

    expect(dialog.getByRole('img', { name: 'Priority 2' })).toHaveTextContent(
      'P2'
    )
    fireEvent.click(dialog.getByRole('button', { name: 'Priority: P2' }))
    expect(
      within(await screen.findByRole('menu', { name: 'Priority' })).getByRole(
        'menuitemradio',
        { name: 'Priority 2' }
      )
    ).toHaveAttribute('aria-checked', 'true')
  })

  it('creates the task in the board picked, without the assignees picked before', async () => {
    const { dialog, title, create, inbox, design } = await openNewTask()
    fireEvent.click(
      await dialog.findByRole('button', { name: 'Add assignees' })
    )
    const assign = await screen.findByRole('dialog', {
      name: 'Assign the new task'
    })
    fireEvent.click(
      within(assign).getByRole('menuitemcheckbox', { name: /Ana Lopez/ })
    )
    fireEvent.keyDown(assign, { key: 'Escape' })

    expect(dialog.getByRole('combobox', { name: 'Board' })).toHaveTextContent(
      'Product Design'
    )
    fireEvent.mouseDown(dialog.getByRole('combobox', { name: 'Board' }))
    fireEvent.click(await screen.findByRole('option', { name: 'Inbox' }))
    expect(
      await dialog.findByRole('combobox', { name: 'Board' })
    ).toHaveTextContent('Inbox')
    expect(dialog.queryByText('Ana Lopez')).toBe(null)
    fireEvent.change(title(), { target: { value: 'Milk' } })
    fireEvent.click(create())

    await waitFor(() => {
      expect(inbox.tasks).toMatchObject([{ title: 'Milk', assignees: [] }])
    })
    expect(design.tasks).toEqual([])
  })

  it('creates the task in the section picked, offered by the board picked', async () => {
    const { dialog, title, create, design } = await openNewTask()
    const section = () => dialog.queryByRole('combobox', { name: 'Section' })
    expect(section()).toHaveTextContent('To do')

    fireEvent.mouseDown(dialog.getByRole('combobox', { name: 'Board' }))
    fireEvent.click(await screen.findByRole('option', { name: 'Inbox' }))
    // The Inbox is loaded once its assignees can be edited.
    await dialog.findByRole('button', { name: 'Add assignees' })
    expect(section()).toBe(null)
    expect(dialog.getByText('No section')).toBeVisible()
    fireEvent.mouseDown(dialog.getByRole('combobox', { name: 'Board' }))
    fireEvent.click(
      await screen.findByRole('option', { name: 'Product Design' })
    )
    fireEvent.mouseDown(
      await dialog.findByRole('combobox', { name: 'Section' })
    )
    fireEvent.click(await screen.findByRole('option', { name: 'In progress' }))
    fireEvent.change(title(), { target: { value: 'Logo' } })
    fireEvent.click(create())

    await waitFor(() => {
      expect(design.tasks).toMatchObject([
        {
          title: 'Logo',
          sectionId: design.sections.find(each => each.name === 'In progress')
            ?.id
        }
      ])
    })
  })

  it('names the only section of a board, with nothing to pick', async () => {
    const board = aBoard({ name: 'Notes', keyPrefix: 'NOT' })
    board.sections = board.sections.slice(0, 1)
    const boardsApi = fakeBoardsApi([board])
    renderRoute(`/boards/${board.id}`, { boardsApi })
    fireEvent.click(await screen.findByRole('button', { name: 'Create task' }))
    const dialog = within(
      await screen.findByRole('dialog', { name: 'Create a task' })
    )

    expect(await dialog.findByText(board.sections[0]?.name ?? '')).toBeVisible()
    expect(dialog.queryByRole('combobox', { name: 'Section' })).toBe(null)
    // Named by the row it is in, as the task panel names its values.
    expect(
      dialog.getByText('Section').closest('dt')?.nextElementSibling
    ).toHaveTextContent(board.sections[0]?.name ?? '')
  })

  it('offers only the boards a task can be added to', async () => {
    const inbox = aBoard({ name: 'Inbox', keyPrefix: 'INB', inbox: true })
    const boards = [
      inbox,
      aBoard({ name: 'Old', archived: true }),
      aBoard({ name: 'Shared', role: 'viewer' })
    ]
    renderRoute('/', { boardsApi: fakeBoardsApi(boards) })
    fireEvent.click(await screen.findByRole('button', { name: 'Create task' }))
    const dialog = within(
      await screen.findByRole('dialog', { name: 'Create a task' })
    )

    fireEvent.mouseDown(await dialog.findByRole('combobox', { name: 'Board' }))
    const options = within(await screen.findByRole('listbox'))
    expect(
      options.getAllByRole('option').map(option => option.textContent)
    ).toEqual(['Inbox'])
  })

  it('says when the task could not be created, and keeps what was typed', async () => {
    const { dialog, title, create, boardsApi } = await openNewTask()
    boardsApi.createTask.mockRejectedValueOnce(new Error('offline'))

    fireEvent.change(title(), { target: { value: 'Logo' } })
    fireEvent.click(create())

    expect(await dialog.findByRole('alert')).toHaveTextContent(
      'The task could not be created.'
    )
    expect(title()).toHaveValue('Logo')
  })

  it('finishes the task already created when saved again after its details failed', async () => {
    const { dialog, title, create, design, boardsApi } = await openNewTask()
    boardsApi.setLabels.mockRejectedValueOnce(new Error('offline'))
    fireEvent.change(title(), { target: { value: 'Logo' } })
    await typeRichText(
      dialog.getByRole('textbox', { name: 'Description' }),
      'Three variants'
    )
    fireEvent.click(dialog.getByRole('button', { name: 'Add labels' }))
    const label = await screen.findByRole('dialog', {
      name: 'Label the new task'
    })
    fireEvent.click(
      within(label).getByRole('menuitemcheckbox', { name: 'ops' })
    )
    fireEvent.keyDown(label, { key: 'Escape' })
    fireEvent.click(create())

    expect(await dialog.findByRole('alert')).toHaveTextContent(
      'The task was created, but some of its details were not saved.'
    )
    expect(dialog.getByRole('combobox', { name: 'Board' })).toHaveAttribute(
      'aria-disabled',
      'true'
    )
    fireEvent.click(dialog.getByRole('button', { name: 'Save' }))

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBe(null)
    })
    expect(boardsApi.createTask).toHaveBeenCalledTimes(1)
    expect(design.tasks).toMatchObject([
      { key: 'DES-1', title: 'Logo', labels: [{ id: 'l1' }] }
    ])
    expect(
      await boardsApi.getDescription(design.id, design.tasks[0]?.id ?? '')
    ).toMatchObject({ markdown: 'Three variants' })
  })

  it('creates the task once when submitted again while creating', async () => {
    const { title, create, boardsApi } = await openNewTask()
    const createTask = boardsApi.createTask.getMockImplementation()
    if (!createTask) throw new Error('The fake API creates tasks')
    const { promise: held, resolve: release } = Promise.withResolvers<null>()
    boardsApi.createTask.mockImplementationOnce(async (...args) => {
      await held
      return createTask(...args)
    })
    fireEvent.change(title(), { target: { value: 'Logo' } })

    fireEvent.click(create())
    await waitFor(() => {
      expect(create()).toBeDisabled()
    })
    // As a second Ctrl+Enter in the description does, past the button.
    fireEvent.submit(create())
    release(null)

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBe(null)
    })
    expect(boardsApi.createTask).toHaveBeenCalledTimes(1)
  })

  it('closes from the cross in its corner', async () => {
    const { dialog } = await openNewTask()

    fireEvent.click(dialog.getByRole('button', { name: 'Close' }))

    expect(screen.queryByRole('dialog')).toBe(null)
  })

  it('holds ?new=task in the URL while open, so a link opens it', async () => {
    const board = aBoard({ name: 'Product Design' })
    const { router } = renderRoute(`/boards/${board.id}?new=task`, {
      boardsApi: fakeBoardsApi([board])
    })
    const dialog = within(
      await screen.findByRole('dialog', { name: 'Create a task' })
    )

    fireEvent.click(dialog.getByRole('button', { name: 'Close' }))

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBe(null)
    })
    expect(router.state.location.search).toBe('')
    fireEvent.click(screen.getByRole('button', { name: 'Create task' }))
    expect(router.state.location.search).toBe('?new=task')
    expect(router.state.location.pathname).toBe(`/boards/${board.id}`)
  })

  it('creates another task, keeping the dialog and what was picked', async () => {
    const { dialog, title, create, design } = await openNewTask()
    fireEvent.click(dialog.getByRole('switch', { name: 'Create another' }))
    fireEvent.change(title(), { target: { value: 'Logo' } })
    fireEvent.click(create())

    const status = await dialog.findByRole('status', {
      name: '“Logo” created in Product Design'
    })
    expect(title()).toHaveValue('')
    expect(title()).toHaveFocus()
    expect(
      screen.queryByRole('alert', { name: '“Logo” created in Product Design' })
    ).toBe(null)
    fireEvent.change(title(), { target: { value: 'Icons' } })
    fireEvent.click(create())

    await dialog.findByRole('status', {
      name: '“Icons” created in Product Design'
    })
    expect(design.tasks.map(task => task.title)).toEqual(['Logo', 'Icons'])
    expect(localStorage.getItem('twake-tasks.createAnother')).toBe('true')
    fireEvent.click(
      within(
        dialog.getByRole('status', {
          name: '“Icons” created in Product Design'
        })
      ).getByRole('button', { name: 'See the task' })
    )
    expect(
      await screen.findByRole('dialog', { name: 'DES-2 Icons' })
    ).toBeVisible()
    expect(status).not.toBeInTheDocument()
  })

  it('remembers on the device to create another task', async () => {
    localStorage.setItem('twake-tasks.createAnother', 'true')
    const { dialog } = await openNewTask()

    expect(dialog.getByRole('switch', { name: 'Create another' })).toBeChecked()
  })

  it('asks before dropping what was typed', async () => {
    const { dialog, title } = await openNewTask()
    fireEvent.change(title(), { target: { value: 'Logo' } })

    fireEvent.click(dialog.getByRole('button', { name: 'Close' }))
    const ask = within(
      await screen.findByRole('dialog', { name: 'Discard your changes?' })
    )
    fireEvent.click(ask.getByRole('button', { name: 'Keep editing' }))

    await waitFor(() => {
      expect(
        screen.queryByRole('dialog', { name: 'Discard your changes?' })
      ).toBe(null)
    })
    expect(title()).toHaveValue('Logo')
    fireEvent.keyDown(title(), { key: 'Escape' })
    fireEvent.click(
      within(
        await screen.findByRole('dialog', { name: 'Discard your changes?' })
      ).getByRole('button', { name: 'Discard' })
    )

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBe(null)
    })
  })

  it.each(['2026-02-31', '2026-13-01', '2026-00-10'])(
    'leaves out a due date from the URL that is no day (%s)',
    async due => {
      const board = aBoard({ name: 'Product Design' })
      renderRoute(`/boards/${board.id}?new=task&due=${due}`, {
        boardsApi: fakeBoardsApi([board])
      })
      const dialog = within(
        await screen.findByRole('dialog', { name: 'Create a task' })
      )

      expect(dialog.getByRole('button', { name: 'Dates: None' })).toBeVisible()
    }
  )
})

describe('NewTaskDialog with templates', () => {
  async function openWithTemplates() {
    let reportId = ''
    const opened = await openNewTask(async (boardsApi, design) => {
      design.labels.push({ id: 'l2', name: 'finance', color: null })
      design.members.push({
        userId: 'u-bo',
        email: 'bo@example.com',
        name: 'Bo Chen'
      })
      reportId = (
        await boardsApi.createTemplate(design.project.id, {
          title: 'Monthly report',
          description: 'Check the invoices',
          priority: 2,
          labelIds: ['l1'],
          assigneeIds: ['u-ana']
        })
      ).id
      await boardsApi.createTemplate(design.project.id, {
        title: 'Weekly review',
        description: '',
        priority: null,
        labelIds: [],
        assigneeIds: []
      })
    })
    const report = { id: reportId }
    const pick = async (name: RegExp) => {
      fireEvent.click(
        await opened.dialog.findByRole('button', { name: 'Template' })
      )
      fireEvent.click(await screen.findByRole('menuitem', { name }))
    }
    return { ...opened, report, pick }
  }

  it('fills the task from a template, and links the task to it', async () => {
    const { dialog, title, create, design, report, pick } =
      await openWithTemplates()

    await pick(/Monthly report/)

    expect(title()).toHaveValue('Monthly report')
    expect(dialog.getByText('From Monthly report')).toBeVisible()
    expect(dialog.getByText('Ana Lopez')).toBeVisible()
    fireEvent.click(create())
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBe(null)
    })
    expect(design.tasks).toMatchObject([
      {
        title: 'Monthly report',
        priority: 2,
        template: { id: report.id },
        labels: [{ id: 'l1' }],
        assignees: [{ userId: 'u-ana' }]
      }
    ])
  })

  it('does not repeat a task made from a template', async () => {
    const { dialog, create, design, pick } = await openWithTemplates()
    fireEvent.click(await dialog.findByRole('button', { name: 'Dates: None' }))
    const due = within(await screen.findByRole('dialog', { name: 'Dates' }))
    fireEvent.click(due.getByRole('button', { name: 'Today' }))
    fireEvent.mouseDown(due.getByRole('combobox', { name: 'Repeat' }))
    fireEvent.click(await screen.findByRole('option', { name: 'Every week' }))
    fireEvent.click(due.getByRole('button', { name: 'Done' }))

    await pick(/Monthly report/)
    fireEvent.click(dialog.getByRole('button', { name: /^Dates: / }))
    expect(
      within(await screen.findByRole('dialog', { name: 'Dates' })).getByText(
        'A task made from a template doesn’t repeat.'
      )
    ).toBeVisible()
    fireEvent.keyDown(screen.getByRole('dialog', { name: 'Dates' }), {
      key: 'Escape'
    })
    fireEvent.click(create())

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBe(null)
    })
    expect(design.tasks).toMatchObject([
      { dueDate: localToday(), recurrence: null }
    ])
  })

  it('keeps a title already typed', async () => {
    const { title, pick } = await openWithTemplates()
    fireEvent.change(title(), { target: { value: 'Sprint 12 review' } })

    await pick(/Weekly review/)

    expect(title()).toHaveValue('Sprint 12 review')
  })

  it('keeps the labels and assignees already picked, adding its own', async () => {
    const { dialog, title, create, design, pick } = await openWithTemplates()
    fireEvent.change(title(), { target: { value: 'Invoices' } })
    fireEvent.click(
      await dialog.findByRole('button', { name: 'Add assignees' })
    )
    const assign = await screen.findByRole('dialog', {
      name: 'Assign the new task'
    })
    fireEvent.click(
      within(assign).getByRole('menuitemcheckbox', { name: /Bo Chen/ })
    )
    fireEvent.keyDown(assign, { key: 'Escape' })
    fireEvent.click(dialog.getByRole('button', { name: 'Add labels' }))
    const label = await screen.findByRole('dialog', {
      name: 'Label the new task'
    })
    fireEvent.click(
      within(label).getByRole('menuitemcheckbox', { name: 'finance' })
    )
    fireEvent.keyDown(label, { key: 'Escape' })

    await pick(/Monthly report/)
    fireEvent.click(create())

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBe(null)
    })
    expect(design.tasks).toMatchObject([
      {
        title: 'Invoices',
        labels: [{ id: 'l1' }, { id: 'l2' }],
        assignees: [{ userId: 'u-ana' }, { userId: 'u-bo' }]
      }
    ])
  })

  it('drops a template the board refuses, so it is not offered again', async () => {
    const { dialog, create, design, boardsApi, report, pick } =
      await openWithTemplates()
    await pick(/Monthly report/)
    await boardsApi.deleteTemplate({ ...report, projectId: design.project.id })

    fireEvent.click(create())

    await waitFor(() => {
      expect(dialog.queryByText('From Monthly report')).toBe(null)
    })
    fireEvent.click(dialog.getByRole('button', { name: 'Template' }))
    expect(screen.queryByRole('menuitem', { name: /Monthly report/ })).toBe(
      null
    )
  })

  it('unlinks the task when the template is taken off', async () => {
    const { dialog, create, design, pick } = await openWithTemplates()
    await pick(/Weekly review/)

    fireEvent.click(
      dialog.getByRole('button', {
        name: 'Don’t link the task to this template'
      })
    )
    expect(dialog.queryByText('From Weekly review')).toBe(null)
    fireEvent.click(create())

    await waitFor(() => {
      expect(design.tasks).toMatchObject([
        { title: 'Weekly review', template: null }
      ])
    })
  })

  it('drops the template once a board of another project is picked', async () => {
    const { dialog, pick } = await openWithTemplates()
    await pick(/Monthly report/)

    fireEvent.mouseDown(dialog.getByRole('combobox', { name: 'Board' }))
    fireEvent.click(await screen.findByRole('option', { name: 'Inbox' }))

    await waitFor(() => {
      expect(dialog.queryByText('From Monthly report')).toBe(null)
    })
    fireEvent.click(await dialog.findByRole('button', { name: 'Template' }))
    expect(screen.queryByRole('menuitem', { name: /Monthly report/ })).toBe(
      null
    )
    expect(
      screen.getByRole('menuitem', { name: /No templates for this board/ })
    ).toBeVisible()
  })
})

describe('NewTaskDialog opened from an agenda', () => {
  const ME = { userId: 'me', email: 'alice@example.com', name: 'Alice Martin' }

  async function openFrom(path: string) {
    const inbox = aBoard({
      name: 'Inbox',
      keyPrefix: 'INB',
      inbox: true,
      sections: [],
      members: [ME]
    })
    const design = aBoard({
      name: 'Product Design',
      keyPrefix: 'DES',
      members: [ME, { userId: 'u-ana', email: 'ana@example.com', name: 'Ana' }]
    })
    const boardsApi = fakeBoardsApi([inbox, design])
    renderRoute(path, { boardsApi })
    fireEvent.click(await screen.findByRole('button', { name: 'Create task' }))
    const dialog = within(
      await screen.findByRole('dialog', { name: 'Create a task' })
    )
    const title = () => dialog.getByRole('textbox', { name: 'Task title' })
    const create = () => dialog.getByRole('button', { name: 'Create' })
    return { dialog, title, create, inbox, design }
  }

  it('makes the task due today from Today, where it then shows', async () => {
    const { dialog, title, create, inbox } = await openFrom('/today')
    expect(
      await dialog.findByRole('combobox', { name: 'Board' })
    ).toHaveTextContent('Inbox')
    expect(dialog.getByRole('button', { name: 'Dates: Today' })).toBeVisible()
    expect(dialog.getByText('Today')).toBeVisible()
    fireEvent.change(title(), { target: { value: 'Renew the domain' } })
    fireEvent.click(create())

    expect(
      await screen.findByRole('status', {
        name: '“Renew the domain” created in Inbox'
      })
    ).toBeVisible()
    expect(inbox.tasks).toMatchObject([
      { title: 'Renew the domain', dueDate: localToday() }
    ])
    expect(
      await screen.findByRole('button', { name: 'Renew the domain' })
    ).toBeVisible()
  })

  it('makes the task due tomorrow from Upcoming', async () => {
    const { dialog, title, create, inbox } = await openFrom('/upcoming')
    expect(
      await dialog.findByRole('button', { name: 'Dates: Tomorrow' })
    ).toBeVisible()
    expect(dialog.getByText('Tomorrow')).toBeVisible()
    fireEvent.change(title(), { target: { value: 'Call' } })
    fireEvent.click(create())

    await waitFor(() => {
      expect(inbox.tasks).toMatchObject([{ title: 'Call', dueDate: inDays(1) }])
    })
  })

  it('assigns the task to me from My tasks, in whichever board is picked', async () => {
    const { dialog, title, create, design } = await openFrom('/mine')
    expect(await dialog.findByText('Alice Martin (you)')).toBeVisible()
    fireEvent.mouseDown(dialog.getByRole('combobox', { name: 'Board' }))
    fireEvent.click(
      await screen.findByRole('option', { name: 'Product Design' })
    )
    expect(
      await dialog.findByRole('combobox', { name: 'Section' })
    ).toHaveTextContent('To do')
    expect(dialog.getByText('Alice Martin (you)')).toBeVisible()
    fireEvent.change(title(), { target: { value: 'Invoice' } })
    fireEvent.click(create())

    await waitFor(() => {
      expect(design.tasks).toMatchObject([
        { title: 'Invoice', assignees: [{ userId: 'me' }] }
      ])
    })
  })

  it('keeps the alert longer when the task does not show on the page', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      const { dialog, title, create } = await openFrom('/today')
      fireEvent.click(await dialog.findByRole('button', { name: /^Dates: / }))
      const due = within(await screen.findByRole('dialog', { name: 'Dates' }))
      fireEvent.click(due.getByRole('button', { name: 'No date' }))
      fireEvent.click(due.getByRole('button', { name: 'Done' }))
      await waitFor(() => {
        expect(screen.queryByRole('dialog', { name: 'Dates' })).toBe(null)
      })
      fireEvent.change(title(), { target: { value: 'Later' } })
      fireEvent.click(create())
      const name = '“Later” created in Inbox'
      await screen.findByRole('status', { name })

      await act(() => vi.advanceTimersByTimeAsync(5000))
      expect(screen.getByRole('status', { name })).toBeVisible()
      await act(() => vi.advanceTimersByTimeAsync(4000))

      await waitFor(() => {
        expect(screen.queryByRole('status', { name })).toBe(null)
      })
    } finally {
      vi.useRealTimers()
    }
  })
})
