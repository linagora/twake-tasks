import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { aBoard, aTask, fakeBoardsApi } from '@/testing/fakeBoardsApi'
import { followZone } from '@/ui/boards/dueLabel'
import { renderRoute } from '@/testing/renderWithProviders'

function logoBoard() {
  const board = aBoard({ name: 'Design', keyPrefix: 'DES' })
  const logo = aTask(board.sections[0] ?? null, { key: 'DES-1', title: 'Logo' })
  board.tasks = [logo]
  return { board, logo, boardsApi: fakeBoardsApi([board]) }
}

const change = (field: HTMLElement, value: string) => {
  fireEvent.change(field, { target: { value } })
}

async function openDates(
  boardId: string,
  boardsApi: ReturnType<typeof fakeBoardsApi>
) {
  renderRoute(`/boards/${boardId}`, { boardsApi })
  fireEvent.click(await screen.findByRole('button', { name: 'Logo' }))
  const panel = within(
    await screen.findByRole('dialog', { name: 'DES-1 Logo' })
  )
  fireEvent.click(panel.getByRole('button', { name: 'Edit dates' }))
  const editor = within(await screen.findByRole('dialog', { name: 'Dates' }))
  return { panel, editor }
}

async function chooseRepeat(
  editor: Pick<typeof screen, 'getByRole'>,
  choice: string
): Promise<void> {
  fireEvent.mouseDown(editor.getByRole('combobox', { name: 'Repeat' }))
  fireEvent.click(await screen.findByRole('option', { name: choice }))
}

afterEach(() => {
  followZone(null)
  vi.useRealTimers()
})

describe('Dates', () => {
  it('does not repeat a task made from a template, and says so', async () => {
    const { board, logo, boardsApi } = logoBoard()
    Object.assign(logo, {
      dueDate: '2026-11-10',
      template: { id: 't1', title: 'Monthly report' }
    })
    const { panel, editor } = await openDates(board.id, boardsApi)

    expect(editor.getByRole('combobox', { name: 'Repeat' })).toHaveAttribute(
      'aria-disabled',
      'true'
    )
    expect(
      editor.getByText('A task made from a template doesn’t repeat.')
    ).toBeVisible()
    expect(panel.getByText('Monthly report')).toBeVisible()
  })

  it('says when a task has no dates', async () => {
    const { board, boardsApi } = logoBoard()
    renderRoute(`/boards/${board.id}`, { boardsApi })

    fireEvent.click(await screen.findByRole('button', { name: 'Logo' }))
    const panel = within(
      await screen.findByRole('dialog', { name: 'DES-1 Logo' })
    )

    expect(
      panel.getByRole('button', { name: 'Edit dates' }).closest('dd')
    ).toHaveTextContent('None')
  })

  it('picks a due day on the calendar, a time, a deadline and a duration', async () => {
    const { board, logo, boardsApi } = logoBoard()
    Object.assign(logo, { dueDate: '2026-11-10', deadline: '2026-11-20' })
    const { panel, editor } = await openDates(board.id, boardsApi)

    expect(
      editor.getByRole('heading', { level: 3, name: 'Due date' })
    ).toBeVisible()
    fireEvent.click(
      within(editor.getByRole('group', { name: 'Due date' })).getByRole(
        'gridcell',
        { name: '2' }
      )
    )
    expect(editor.queryByRole('group', { name: 'Time' })).toBeNull()
    fireEvent.click(editor.getByRole('button', { name: 'Add an hour' }))
    change(
      within(editor.getByRole('group', { name: 'Time' })).getByDisplayValue(''),
      '09:30'
    )
    fireEvent.click(editor.getByRole('checkbox', { name: /Keep this time in/ }))
    // The second picker of "More options", after the start date.
    const deadline = editor.getAllByRole('button', { name: /Choose date/ })[1]
    if (!deadline) throw new Error('no deadline picker')
    fireEvent.click(deadline)
    const picker = (await screen.findAllByRole('dialog')).at(-1)
    fireEvent.click(
      within(picker ?? document.body).getByRole('gridcell', { name: '6' })
    )
    change(editor.getByRole('spinbutton', { name: 'Duration' }), '90')
    fireEvent.click(editor.getByRole('button', { name: 'Save dates' }))

    expect(await panel.findByText(/Due Nov 2, 2026, 09:30/)).toBeVisible()
    expect(boardsApi.editTask).toHaveBeenCalledWith(board.id, logo.id, {
      dueDate: '2026-11-02',
      dueTime: '09:30',
      dueZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      startDate: null,
      deadline: '2026-11-06',
      duration: { amount: 90, unit: 'minutes' },
      recurrence: null
    })
  })

  it('edits the time on the 24-hour clock the app shows', async () => {
    const { board, logo, boardsApi } = logoBoard()
    Object.assign(logo, { dueDate: '2026-10-20', dueTime: '15:00' })
    const { panel, editor } = await openDates(board.id, boardsApi)

    expect(editor.getByRole('spinbutton', { name: 'Hours' })).toHaveTextContent(
      '15'
    )
    expect(editor.queryByRole('spinbutton', { name: 'Meridiem' })).toBeNull()
    change(editor.getByDisplayValue('15:00'), '09:30')
    fireEvent.click(editor.getByRole('button', { name: 'Save dates' }))

    expect(await panel.findByText(/Due Oct 20, 2026, 09:30/)).toBeVisible()
    expect(boardsApi.editTask).toHaveBeenCalledWith(
      board.id,
      logo.id,
      expect.objectContaining({ dueTime: '09:30' })
    )
  })

  it('refuses a deadline before the due date', async () => {
    const { board, logo, boardsApi } = logoBoard()
    Object.assign(logo, { dueDate: '2026-11-10', deadline: '2026-11-20' })
    const { editor } = await openDates(board.id, boardsApi)

    fireEvent.click(editor.getByRole('gridcell', { name: '25' }))

    expect(
      editor.getByText('The deadline cannot be before the due date.')
    ).toBeVisible()
    expect(editor.getByRole('button', { name: 'Save dates' })).toBeDisabled()
  })

  it('shows the start date, and refuses a due date before it', async () => {
    const { board, logo, boardsApi } = logoBoard()
    Object.assign(logo, { startDate: '2026-11-12', dueDate: '2026-11-20' })
    const { panel, editor } = await openDates(board.id, boardsApi)

    expect(panel.getByText(/^Starts /)).toBeVisible()
    fireEvent.click(editor.getByRole('gridcell', { name: '10' }))

    expect(
      editor.getByText('The due date cannot be before the start date.')
    ).toBeVisible()
    expect(editor.getByRole('button', { name: 'Save dates' })).toBeDisabled()
  })

  it('refuses a deadline before the start date of a task without a due date', async () => {
    const { board, logo, boardsApi } = logoBoard()
    Object.assign(logo, { startDate: '2026-11-12', deadline: '2026-11-10' })
    const { editor } = await openDates(board.id, boardsApi)

    expect(
      editor.getByText('The deadline cannot be before the start date.')
    ).toBeVisible()
    expect(editor.getByRole('button', { name: 'Save dates' })).toBeDisabled()
  })

  it('offers quick picks for the due day', async () => {
    const { board, logo, boardsApi } = logoBoard()
    Object.assign(logo, { dueDate: '2026-11-02' })
    const { editor } = await openDates(board.id, boardsApi)

    fireEvent.click(editor.getByRole('button', { name: 'Tomorrow' }))
    fireEvent.click(editor.getByRole('button', { name: 'Save dates' }))

    const tomorrow = new Date()
    tomorrow.setDate(tomorrow.getDate() + 1)
    await waitFor(() => {
      expect(boardsApi.editTask).toHaveBeenCalledWith(
        board.id,
        logo.id,
        expect.objectContaining({
          dueDate: new Intl.DateTimeFormat('en-CA').format(tomorrow)
        })
      )
    })
  })

  it("picks tomorrow in the person's time zone", async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-10-06T12:00:00Z'))
    followZone('Pacific/Kiritimati')
    const { board, logo, boardsApi } = logoBoard()
    const { editor } = await openDates(board.id, boardsApi)

    fireEvent.click(editor.getByRole('button', { name: 'Tomorrow' }))
    fireEvent.click(editor.getByRole('button', { name: 'Save dates' }))

    await waitFor(() => {
      expect(boardsApi.editTask).toHaveBeenCalledWith(
        board.id,
        logo.id,
        expect.objectContaining({ dueDate: '2026-10-08' })
      )
    })
  })

  it('repeats a task every month in one choice', async () => {
    const { board, logo, boardsApi } = logoBoard()
    Object.assign(logo, { dueDate: '2026-11-02' })
    const { panel, editor } = await openDates(board.id, boardsApi)

    expect(
      editor.getByRole('checkbox', { name: 'From the completion date' })
    ).toBeEnabled()
    await chooseRepeat(editor, 'Every month')
    expect(
      editor.queryByRole('spinbutton', { name: 'Repeat every' })
    ).toBeNull()
    fireEvent.click(editor.getByRole('button', { name: 'Save dates' }))

    expect(await panel.findByText(/Every month/)).toBeVisible()
    expect(boardsApi.editTask).toHaveBeenCalledWith(
      board.id,
      logo.id,
      expect.objectContaining({
        recurrence: { every: 1, unit: 'months', fromCompletion: false }
      })
    )
  })

  it('repeats a task from its completion date', async () => {
    const { board, logo, boardsApi } = logoBoard()
    Object.assign(logo, { dueDate: '2026-11-02' })
    const { panel, editor } = await openDates(board.id, boardsApi)

    await chooseRepeat(editor, 'Custom…')
    change(editor.getByRole('spinbutton', { name: 'Repeat every' }), '2')
    fireEvent.click(
      editor.getByRole('checkbox', { name: 'From the completion date' })
    )
    fireEvent.click(editor.getByRole('button', { name: 'Save dates' }))

    expect(
      await panel.findByText(/Every 2 weeks after completion/)
    ).toBeVisible()
    expect(screen.queryByRole('dialog', { name: 'Dates' })).toBeNull()
    expect(boardsApi.editTask).toHaveBeenCalledWith(
      board.id,
      logo.id,
      expect.objectContaining({
        recurrence: { every: 2, unit: 'weeks', fromCompletion: true }
      })
    )
  })

  it('tells the duration unit and the repeat unit apart', async () => {
    const { board, logo, boardsApi } = logoBoard()
    Object.assign(logo, { dueDate: '2026-11-02' })
    const { editor } = await openDates(board.id, boardsApi)

    expect(editor.queryByRole('spinbutton', { name: 'Duration' })).toBeNull()
    fireEvent.click(editor.getByRole('button', { name: 'More options' }))
    await chooseRepeat(editor, 'Custom…')
    expect(
      editor.getByRole('combobox', { name: 'Duration unit' })
    ).toHaveTextContent('Minutes')
    expect(
      editor.getByRole('combobox', { name: 'Repeat unit' })
    ).toHaveTextContent('Weeks')
    expect(
      editor.getAllByText('Unit', { selector: '.MuiInputLabel-root' })
    ).toHaveLength(2)

    fireEvent.mouseDown(editor.getByRole('combobox', { name: 'Duration unit' }))
    expect(
      await screen.findByRole('listbox', { name: 'Duration unit' })
    ).toBeVisible()
  })

  it('shows the due time on the card', async () => {
    const { board, boardsApi } = logoBoard()
    Object.assign(board.tasks[0] ?? {}, {
      dueDate: '2026-11-02',
      dueTime: '09:30'
    })
    renderRoute(`/boards/${board.id}`, { boardsApi })

    expect(
      within(
        await screen.findByRole('article', { name: 'DES-1 Logo' })
      ).getByLabelText(/due Nov 2, 2026, 09:30$/i)
    ).toBeInTheDocument()
  })
})
