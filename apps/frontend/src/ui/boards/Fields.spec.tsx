import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import type { Board } from '@/domain/board'
import type { CustomField } from '@/domain/fields'
import { aBoard, aTask, fakeBoardsApi } from '@/testing/fakeBoardsApi'
import { renderRoute } from '@/testing/renderWithProviders'

const stage: CustomField = {
  id: '00000000-0000-7000-8000-00000000f001',
  name: 'Stage',
  type: 'select',
  display: 'card',
  options: [
    { id: '00000000-0000-7000-8000-00000000a001', name: 'Draft', color: null },
    { id: '00000000-0000-7000-8000-00000000a002', name: 'Final', color: null }
  ],
  unit: null
}

const approved: CustomField = {
  id: '00000000-0000-7000-8000-00000000f002',
  name: 'Approved',
  type: 'checkbox',
  display: 'detail',
  options: [],
  unit: null
}

const teams: CustomField = {
  id: '00000000-0000-7000-8000-00000000f003',
  name: 'Teams',
  type: 'multiselect',
  display: 'card',
  options: ['Web', 'Mobile', 'Ops', 'Data', 'Design'].map((name, at) => ({
    id: `00000000-0000-7000-8000-00000000b00${String(at + 1)}`,
    name,
    color: null
  })),
  unit: null
}

const points: CustomField = {
  id: '00000000-0000-7000-8000-00000000f004',
  name: 'Points',
  type: 'number',
  display: 'card',
  options: [],
  unit: 'pts'
}

const teamId = (name: string) =>
  teams.options.find(option => option.name === name)?.id ?? ''

function logoBoard(overrides: Partial<Board> = {}) {
  const board = aBoard({ name: 'Design', keyPrefix: 'DES', ...overrides })
  const logo = aTask(board.sections[0] ?? null, {
    key: 'DES-1',
    title: 'Logo',
    priority: 2
  })
  board.tasks = [logo]
  const boardsApi = fakeBoardsApi([board])
  renderRoute(`/boards/${board.id}`, { boardsApi })
  return { board, logo, boardsApi }
}

async function openManage(tab: 'General' | 'Fields' | 'Columns') {
  fireEvent.click(await screen.findByRole('button', { name: 'Board options' }))
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Manage' }))
  const dialog = await screen.findByRole('dialog', { name: 'Manage Design' })
  fireEvent.click(within(dialog).getByRole('tab', { name: tab }))
  return within(dialog)
}

/** Picks an option of the MUI select named `name`. */
async function choose(
  scope: Pick<typeof screen, 'getByRole'>,
  name: string,
  option: string
) {
  fireEvent.mouseDown(scope.getByRole('combobox', { name }))
  fireEvent.click(await screen.findByRole('option', { name: option }))
}

async function openLogo() {
  fireEvent.click(await screen.findByRole('button', { name: 'Logo' }))
  return within(await screen.findByRole('dialog', { name: 'DES-1 Logo' }))
}

const logoCard = async () =>
  within(await screen.findByRole('article', { name: 'DES-1 Logo' }))

/** The entries of the board's "…" menu. */
async function boardMenu() {
  fireEvent.click(await screen.findByRole('button', { name: 'Board options' }))
  return within(await screen.findByRole('menu'))
}

describe('board fields', () => {
  it('offers Manage in the board menu of its admins, not in the header', async () => {
    logoBoard()

    const menu = await boardMenu()

    expect(menu.getByRole('menuitem', { name: 'Manage' })).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Manage' })).toBeNull()
  })

  it('offers Manage to the admins of a board only', async () => {
    logoBoard({ role: 'editor' })

    const menu = await boardMenu()

    expect(menu.queryByRole('menuitem', { name: 'Manage' })).toBeNull()
  })

  it('offers no Manage on an archived board', async () => {
    logoBoard({ archived: true })

    const menu = await boardMenu()

    expect(menu.queryByRole('menuitem', { name: 'Manage' })).toBeNull()
  })

  it('hides a field once its display is Hidden, on the card and the task', async () => {
    const { board, boardsApi } = logoBoard()
    expect(
      (await logoCard()).getByRole('img', { name: 'Priority 2' })
    ).toBeVisible()

    const manage = await openManage('Fields')
    expect(
      manage.getByRole('combobox', { name: 'Priority' })
    ).toHaveTextContent('Details and card')
    await choose(manage, 'Priority', 'Hidden')

    await waitFor(() => {
      expect(screen.queryByRole('img', { name: 'Priority 2' })).toBeNull()
    })
    expect(boardsApi.setFieldSettings).toHaveBeenCalledWith(board.id, {
      fields: { priority: 'hidden' }
    })
    fireEvent.click(manage.getByRole('button', { name: 'Close' }))
    const panel = await openLogo()
    expect(panel.queryByText('Priority')).toBeNull()
    expect(panel.getByText('Assignees')).toBeVisible()
  })

  it('offers no card for reminders', async () => {
    logoBoard()

    const manage = await openManage('Fields')
    fireEvent.mouseDown(manage.getByRole('combobox', { name: 'Reminders' }))

    const options = await screen.findAllByRole('option')
    expect(options.map(option => option.textContent)).toEqual([
      'Hidden',
      'Task details'
    ])
  })

  it('keeps an option whose name is cleared from being dropped', async () => {
    const { boardsApi } = logoBoard({ customFields: [stage] })

    const manage = await openManage('Fields')
    fireEvent.click(manage.getByRole('button', { name: 'Edit Stage' }))
    const edit = within(
      await screen.findByRole('dialog', { name: 'Edit field' })
    )
    fireEvent.change(edit.getByRole('textbox', { name: 'Option 1' }), {
      target: { value: '' }
    })

    expect(
      edit.getByText('Name each option, or remove it with its button.')
    ).toBeVisible()
    expect(edit.getByRole('button', { name: 'Save' })).toBeDisabled()
    expect(boardsApi.editCustomField).not.toHaveBeenCalled()
  })

  it('creates a select field with its options in order', async () => {
    const { board, boardsApi } = logoBoard()

    const manage = await openManage('Fields')
    fireEvent.click(manage.getByRole('button', { name: 'New field' }))
    const dialog = within(
      await screen.findByRole('dialog', { name: 'New field' })
    )
    fireEvent.change(dialog.getByRole('textbox', { name: 'Name' }), {
      target: { value: 'Stage' }
    })
    await choose(dialog, 'Type', 'Single choice')
    fireEvent.click(dialog.getByRole('button', { name: 'Add an option' }))
    fireEvent.change(dialog.getByRole('textbox', { name: 'Option 1' }), {
      target: { value: 'Final' }
    })
    fireEvent.click(dialog.getByRole('button', { name: 'Add an option' }))
    fireEvent.change(dialog.getByRole('textbox', { name: 'Option 2' }), {
      target: { value: 'Draft' }
    })
    fireEvent.click(dialog.getByRole('button', { name: 'Move Draft up' }))
    fireEvent.click(dialog.getByRole('button', { name: 'Create' }))

    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'New field' })).toBeNull()
    })
    const [, created] = boardsApi.createCustomField.mock.calls[0] ?? []
    expect(created).toMatchObject({ name: 'Stage', type: 'select' })
    expect(created?.options?.map(option => option.name)).toEqual([
      'Draft',
      'Final'
    ])
    expect(await manage.findByText('Stage')).toBeVisible()
    expect(boardsApi.createCustomField).toHaveBeenCalledWith(
      board.id,
      expect.anything()
    )
  })

  it('offers the types from the plainest', async () => {
    logoBoard()

    const manage = await openManage('Fields')
    fireEvent.click(manage.getByRole('button', { name: 'New field' }))
    const dialog = within(
      await screen.findByRole('dialog', { name: 'New field' })
    )
    fireEvent.mouseDown(dialog.getByRole('combobox', { name: 'Type' }))

    const options = await screen.findAllByRole('option')
    expect(options.map(option => option.textContent)).toEqual([
      'Checkbox',
      'Text',
      'Date',
      'Number',
      'Percent',
      'Single choice',
      'Multiple choice',
      'Link',
      'People',
      'Task'
    ])
  })

  it('creates a number field with its unit', async () => {
    const { board, boardsApi } = logoBoard()

    const manage = await openManage('Fields')
    fireEvent.click(manage.getByRole('button', { name: 'New field' }))
    const dialog = within(
      await screen.findByRole('dialog', { name: 'New field' })
    )
    fireEvent.change(dialog.getByRole('textbox', { name: 'Name' }), {
      target: { value: 'Points' }
    })
    expect(dialog.queryByRole('textbox', { name: 'Unit' })).toBeNull()
    await choose(dialog, 'Type', 'Number')
    fireEvent.change(dialog.getByRole('textbox', { name: 'Unit' }), {
      target: { value: ' pts ' }
    })
    expect(dialog.queryByRole('button', { name: 'Add an option' })).toBeNull()
    fireEvent.click(dialog.getByRole('button', { name: 'Create' }))

    await waitFor(() => {
      expect(boardsApi.createCustomField).toHaveBeenCalledWith(board.id, {
        name: 'Points',
        type: 'number',
        unit: 'pts'
      })
    })
    expect(await manage.findByText('Points')).toBeVisible()
  })

  it('changes the unit of a number field later', async () => {
    const { board, boardsApi } = logoBoard({
      // A copy: the fake changes the field it holds.
      customFields: [{ ...points }]
    })

    const manage = await openManage('Fields')
    fireEvent.click(manage.getByRole('button', { name: 'Edit Points' }))
    const edit = within(
      await screen.findByRole('dialog', { name: 'Edit field' })
    )
    const unit = edit.getByRole('textbox', { name: 'Unit' })
    expect(unit).toHaveValue('pts')
    fireEvent.change(unit, { target: { value: '' } })
    fireEvent.click(edit.getByRole('button', { name: 'Save' }))

    await waitFor(() => {
      expect(boardsApi.editCustomField).toHaveBeenCalledWith(
        board.id,
        points.id,
        { unit: null }
      )
    })
  })

  it('creates a multiple choice field with its options', async () => {
    const { board, boardsApi } = logoBoard()

    const manage = await openManage('Fields')
    fireEvent.click(manage.getByRole('button', { name: 'New field' }))
    const dialog = within(
      await screen.findByRole('dialog', { name: 'New field' })
    )
    fireEvent.change(dialog.getByRole('textbox', { name: 'Name' }), {
      target: { value: 'Teams' }
    })
    await choose(dialog, 'Type', 'Multiple choice')
    fireEvent.click(dialog.getByRole('button', { name: 'Add an option' }))
    fireEvent.change(dialog.getByRole('textbox', { name: 'Option 1' }), {
      target: { value: 'Web' }
    })
    fireEvent.click(dialog.getByRole('button', { name: 'Create' }))

    await waitFor(() => {
      expect(boardsApi.createCustomField).toHaveBeenCalledWith(board.id, {
        name: 'Teams',
        type: 'multiselect',
        options: [expect.objectContaining({ name: 'Web' })]
      })
    })
  })

  it('checks several options of a multiple choice field, sent together', async () => {
    const { board, logo, boardsApi } = logoBoard({ customFields: [teams] })

    const panel = await openLogo()
    fireEvent.click(
      panel.getByRole('button', { name: 'Choose Teams, now None' })
    )
    fireEvent.click(
      await screen.findByRole('menuitemcheckbox', { name: 'Ops' })
    )
    await waitFor(() => {
      expect(boardsApi.setFieldValue).toHaveBeenCalledWith(
        board.id,
        logo.id,
        teams.id,
        [teamId('Ops')]
      )
    })
    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: 'Web' }))

    // Sent in the options' order, whatever the order they are checked in.
    await waitFor(() => {
      expect(boardsApi.setFieldValue).toHaveBeenLastCalledWith(
        board.id,
        logo.id,
        teams.id,
        [teamId('Web'), teamId('Ops')]
      )
    })
    expect(
      screen.getByRole('menuitemcheckbox', { name: 'Web' })
    ).toHaveAttribute('aria-checked', 'true')
    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: 'Web' }))
    await waitFor(() => {
      expect(
        screen.getByRole('menuitemcheckbox', { name: 'Web' })
      ).toHaveAttribute('aria-checked', 'false')
    })
    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: 'Ops' }))

    await waitFor(() => {
      expect(boardsApi.setFieldValue).toHaveBeenLastCalledWith(
        board.id,
        logo.id,
        teams.id,
        null
      )
    })
  })

  it('shows the options of a viewer read-only', async () => {
    const { logo } = logoBoard({ role: 'viewer', customFields: [teams] })
    logo.fieldValues = { [teams.id]: [teamId('Web')] }

    const panel = await openLogo()

    expect(panel.getByText('Web')).toBeVisible()
    expect(panel.queryByRole('button', { name: /^Choose Teams/ })).toBeNull()
  })

  it('saves a number with a decimal comma, and refuses three decimals', async () => {
    const { board, logo, boardsApi } = logoBoard({ customFields: [points] })

    const panel = await openLogo()
    const field = panel.getByRole('textbox', { name: 'Points' })
    expect(panel.getByText('pts')).toBeVisible()
    fireEvent.change(field, { target: { value: '1.255' } })
    fireEvent.blur(field)
    expect(await panel.findByText('Two decimals at most.')).toBeVisible()
    expect(boardsApi.setFieldValue).not.toHaveBeenCalled()

    fireEvent.change(field, { target: { value: '-2,5' } })
    fireEvent.keyDown(field, { key: 'Enter' })

    await waitFor(() => {
      expect(boardsApi.setFieldValue).toHaveBeenCalledWith(
        board.id,
        logo.id,
        points.id,
        -2.5
      )
    })
    fireEvent.change(field, { target: { value: '' } })
    fireEvent.blur(field)
    await waitFor(() => {
      expect(boardsApi.setFieldValue).toHaveBeenLastCalledWith(
        board.id,
        logo.id,
        points.id,
        null
      )
    })
  })

  it('puts a typed number back on Escape', async () => {
    const { logo, boardsApi } = logoBoard({ customFields: [points] })
    logo.fieldValues = { [points.id]: 5 }

    const panel = await openLogo()
    const field = panel.getByRole('textbox', { name: 'Points' })
    expect(field).toHaveValue('5')
    fireEvent.change(field, { target: { value: '8' } })
    fireEvent.keyDown(field, { key: 'Escape' })

    expect(field).toHaveValue('5')
    expect(boardsApi.setFieldValue).not.toHaveBeenCalled()
  })

  it('shows on the card three chosen options, the rest counted, and a number', async () => {
    const { logo } = logoBoard({ customFields: [teams, points] })
    logo.fieldValues = {
      [teams.id]: teams.options.map(option => option.id),
      [points.id]: 1500
    }

    const card = await logoCard()

    expect(await card.findByText('Web')).toBeVisible()
    expect(card.getByText('Mobile')).toBeVisible()
    expect(card.getByText('Ops')).toBeVisible()
    expect(card.queryByText('Data')).toBeNull()
    expect(
      card.getByRole('img', { name: 'Also Data and Design' })
    ).toHaveTextContent('+2')
    expect(card.getByRole('img', { name: 'Points: 1,500 pts' })).toBeVisible()
  })

  it('says inline that the board already has a field of that name', async () => {
    logoBoard({ customFields: [approved] })

    const manage = await openManage('Fields')
    fireEvent.click(manage.getByRole('button', { name: 'New field' }))
    const dialog = within(
      await screen.findByRole('dialog', { name: 'New field' })
    )
    fireEvent.change(dialog.getByRole('textbox', { name: 'Name' }), {
      target: { value: 'approved' }
    })
    fireEvent.click(dialog.getByRole('button', { name: 'Create' }))

    expect(
      await dialog.findByText('The board already has a field named “approved”.')
    ).toBeVisible()
  })

  it('stops offering new fields at 20', async () => {
    logoBoard({
      customFields: Array.from({ length: 20 }, (_, at) => ({
        ...approved,
        id: `field-${String(at)}`,
        name: `Field ${String(at)}`
      }))
    })

    const manage = await openManage('Fields')

    expect(manage.getByRole('button', { name: 'New field' })).toBeDisabled()
  })

  it('tells how many tasks lose their value before deleting a field', async () => {
    const { board, boardsApi } = logoBoard({ customFields: [approved] })
    board.tasks.push(
      aTask(null, { key: 'DES-2', fieldValues: { [approved.id]: true } }),
      aTask(null, { key: 'DES-3', fieldValues: { [approved.id]: true } })
    )

    const manage = await openManage('Fields')
    fireEvent.click(manage.getByRole('button', { name: 'Delete Approved' }))
    const confirm = within(
      await screen.findByRole('dialog', { name: 'Delete “Approved”?' })
    )

    expect(
      await confirm.findByText('Its values on 2 tasks are lost.')
    ).toBeVisible()
    fireEvent.click(confirm.getByRole('button', { name: 'Delete' }))
    await waitFor(() => {
      expect(manage.queryByText('Approved')).toBeNull()
    })
    expect(boardsApi.deleteCustomField).toHaveBeenCalledWith(
      board.id,
      approved.id
    )
  })

  it('closes the edit of an unchanged checkbox field without saving', async () => {
    const { boardsApi } = logoBoard({ customFields: [approved] })

    const manage = await openManage('Fields')
    fireEvent.click(manage.getByRole('button', { name: 'Edit Approved' }))
    const edit = within(
      await screen.findByRole('dialog', { name: 'Edit field' })
    )
    fireEvent.click(edit.getByRole('button', { name: 'Save' }))

    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Edit field' })).toBeNull()
    })
    expect(boardsApi.editCustomField).not.toHaveBeenCalled()
  })

  it('offers the cover of the board in its General settings', async () => {
    logoBoard()

    const manage = await openManage('General')

    expect(manage.getByRole('list', { name: 'Covers' })).toBeVisible()
  })

  it('sets and clears the end date of the board in its General settings', async () => {
    const { board, boardsApi } = logoBoard()

    const manage = await openManage('General')
    fireEvent.click(manage.getByRole('button', { name: 'End date: None' }))
    const picker = within(
      await screen.findByRole('dialog', { name: 'End date' })
    )
    fireEvent.click(picker.getByRole('gridcell', { name: '15' }))

    await waitFor(() => {
      expect(boardsApi.setEndDate).toHaveBeenCalledWith(
        board.id,
        expect.stringMatching(/^\d{4}-\d{2}-15$/)
      )
    })
    expect(
      await manage.findByRole('button', { name: /^End date: .*15/ })
    ).toBeVisible()
    // Under the modal dialog, the header is hidden from the accessibility tree.
    expect(
      await screen.findByRole('progressbar', { name: 'Progress', hidden: true })
    ).toBeInTheDocument()

    fireEvent.click(manage.getByRole('button', { name: /^End date: / }))
    fireEvent.click(
      within(await screen.findByRole('dialog', { name: 'End date' })).getByRole(
        'button',
        { name: 'No date' }
      )
    )
    await waitFor(() => {
      expect(boardsApi.setEndDate).toHaveBeenLastCalledWith(board.id, null)
    })
  })

  it('sets and removes the icon of the board in its General settings', async () => {
    const { board, boardsApi } = logoBoard()

    const manage = await openManage('General')
    fireEvent.click(manage.getByRole('button', { name: 'Icon: Initials' }))
    fireEvent.change(await screen.findByLabelText('Search emoji'), {
      target: { value: 'rocket' }
    })
    fireEvent.click(
      within(await screen.findByRole('group', { name: 'Emoji' })).getByRole(
        'button',
        { name: 'rocket' }
      )
    )

    await waitFor(() => {
      expect(boardsApi.setIcon).toHaveBeenCalledWith(board.id, '🚀')
    })
    expect(
      await manage.findByRole('button', { name: 'Icon: 🚀' })
    ).toBeVisible()

    fireEvent.click(manage.getByRole('button', { name: 'Remove the icon' }))
    await waitFor(() => {
      expect(boardsApi.setIcon).toHaveBeenLastCalledWith(board.id, null)
    })
    expect(
      await manage.findByRole('button', { name: 'Icon: Initials' })
    ).toBeVisible()
  })

  it('shows a custom field on the card once it is set', async () => {
    const { logo } = logoBoard({ customFields: [stage, approved] })
    expect((await logoCard()).queryByText('Final')).toBeNull()

    const panel = await openLogo()
    await choose(panel, 'Stage', 'Final')

    expect(await (await logoCard()).findByText('Final')).toBeVisible()
    fireEvent.click(panel.getByRole('checkbox', { name: 'Approved' }))
    await waitFor(() => {
      expect(panel.getByRole('checkbox', { name: 'Approved' })).toBeChecked()
    })
    // Approved shows in the task only.
    expect(
      (await logoCard()).queryByRole('img', { name: 'Approved' })
    ).toBeNull()
    expect(logo.fieldValues).toEqual({
      [stage.id]: stage.options[1]?.id,
      [approved.id]: true
    })
  })

  it('sends the value of a custom field, then clears it', async () => {
    const { board, logo, boardsApi } = logoBoard({ customFields: [stage] })

    const panel = await openLogo()
    await choose(panel, 'Stage', 'Draft')
    await waitFor(() => {
      expect(boardsApi.setFieldValue).toHaveBeenCalledWith(
        board.id,
        logo.id,
        stage.id,
        stage.options[0]?.id
      )
    })
    await choose(panel, 'Stage', 'None')

    await waitFor(() => {
      expect(boardsApi.setFieldValue).toHaveBeenLastCalledWith(
        board.id,
        logo.id,
        stage.id,
        null
      )
    })
  })

  describe('time tracking', () => {
    async function editTime(panel: Awaited<ReturnType<typeof openLogo>>) {
      fireEvent.click(panel.getByRole('button', { name: 'Edit time tracking' }))
      return within(
        await screen.findByRole('dialog', { name: 'Time tracking' })
      )
    }

    const clickAway = () => {
      const backdrop = document.querySelector(
        '.MuiPopover-root .MuiBackdrop-root'
      )
      if (!backdrop) throw new Error('No popover open')
      fireEvent.mouseDown(backdrop)
      fireEvent.click(backdrop)
    }

    it('reads None until days are set, then saves them on Enter', async () => {
      const { board, logo, boardsApi } = logoBoard()

      const panel = await openLogo()
      expect(
        panel.getByRole('button', { name: 'Edit time tracking' }).closest('dd')
      ).toHaveTextContent('None')
      const editor = await editTime(panel)
      fireEvent.change(editor.getByRole('textbox', { name: 'Spent' }), {
        target: { value: '1.25' }
      })
      const estimate = editor.getByRole('textbox', { name: 'Estimate' })
      fireEvent.change(estimate, { target: { value: '3' } })
      fireEvent.keyDown(estimate, { key: 'Enter' })

      await waitFor(() => {
        expect(boardsApi.editTask).toHaveBeenCalledWith(board.id, logo.id, {
          spent: 1.25,
          estimate: 3
        })
      })
      await waitFor(() => {
        expect(
          panel
            .getByRole('button', { name: 'Edit time tracking' })
            .closest('dd')
        ).toHaveTextContent('1.25 d spent · 3 d estimated')
      })
      expect(screen.queryByRole('dialog', { name: 'Time tracking' })).toBeNull()
    })

    it('saves once the popover closes, with a decimal comma', async () => {
      const { board, logo, boardsApi } = logoBoard()

      const editor = await editTime(await openLogo())
      fireEvent.change(editor.getByRole('textbox', { name: 'Spent' }), {
        target: { value: '1,5' }
      })
      clickAway()

      await waitFor(() => {
        expect(boardsApi.editTask).toHaveBeenCalledWith(board.id, logo.id, {
          spent: 1.5
        })
      })
    })

    it('leaves the days as they were on Escape', async () => {
      const { boardsApi } = logoBoard()

      const editor = await editTime(await openLogo())
      const spent = editor.getByRole('textbox', { name: 'Spent' })
      fireEvent.change(spent, { target: { value: '4' } })
      fireEvent.keyDown(spent, { key: 'Escape' })

      await waitFor(() => {
        expect(
          screen.queryByRole('dialog', { name: 'Time tracking' })
        ).toBeNull()
      })
      expect(screen.getByRole('dialog', { name: 'DES-1 Logo' })).toBeVisible()
      expect(boardsApi.editTask).not.toHaveBeenCalled()
    })

    it('refuses three decimals and negative days', async () => {
      const { boardsApi } = logoBoard()

      const editor = await editTime(await openLogo())
      const spent = editor.getByRole('textbox', { name: 'Spent' })
      fireEvent.change(spent, { target: { value: '1.255' } })
      fireEvent.keyDown(spent, { key: 'Enter' })
      expect(await editor.findByText('Two decimals at most.')).toBeVisible()
      fireEvent.change(spent, { target: { value: '-1' } })
      clickAway()
      expect(await editor.findByText("Can't be negative.")).toBeVisible()

      expect(boardsApi.editTask).not.toHaveBeenCalled()
    })

    it('clears the days of an emptied field', async () => {
      const { board, logo, boardsApi } = logoBoard()
      logo.estimate = 2

      const editor = await editTime(await openLogo())
      const estimate = editor.getByRole('textbox', { name: 'Estimate' })
      expect(estimate).toHaveValue('2')
      fireEvent.change(estimate, { target: { value: '' } })
      fireEvent.keyDown(estimate, { key: 'Enter' })

      await waitFor(() => {
        expect(boardsApi.editTask).toHaveBeenCalledWith(board.id, logo.id, {
          estimate: null
        })
      })
    })

    it('shows the days to a viewer, who cannot change them', async () => {
      const { logo } = logoBoard({ role: 'viewer' })
      logo.spent = 1.5

      const panel = await openLogo()

      expect(
        panel.queryByRole('button', { name: 'Edit time tracking' })
      ).toBeNull()
      expect(panel.getByText('1.5 d spent')).toBeVisible()
    })

    it('shows the days a task has on a board that hides the field', async () => {
      const { board, logo } = logoBoard()
      board.fields.timeTracking = 'hidden'
      logo.estimate = 2

      const panel = await openLogo()

      expect(panel.getByText('2 d estimated')).toBeVisible()
    })

    it('shows them on the card when the board says so', async () => {
      const board = aBoard({ name: 'Design', keyPrefix: 'DES' })
      board.fields.timeTracking = 'card'
      board.tasks = [
        aTask(board.sections[0] ?? null, {
          key: 'DES-1',
          title: 'Logo',
          spent: 1.5,
          estimate: 3
        })
      ]
      renderRoute(`/boards/${board.id}`, {
        boardsApi: fakeBoardsApi([board])
      })

      expect(
        (await logoCard()).getByRole('img', {
          name: 'Time spent 1.5 days, estimated 3 days'
        })
      ).toHaveTextContent('1.5 / 3 d')
    })
  })

  describe('column headers', () => {
    function estimatedBoard() {
      const board = aBoard({ name: 'Design', keyPrefix: 'DES' })
      const todo = board.sections[0] ?? null
      board.tasks = [
        aTask(todo, { key: 'DES-1', title: 'Logo', estimate: 1.5 }),
        aTask(todo, { key: 'DES-2', title: 'Colors', estimate: 3 }),
        aTask(todo, { key: 'DES-3', title: 'Fonts' })
      ]
      const boardsApi = fakeBoardsApi([board])
      renderRoute(`/boards/${board.id}`, { boardsApi })
      return { board, boardsApi }
    }

    it('count the tasks by default', async () => {
      estimatedBoard()

      expect(
        await screen.findByRole('button', { name: 'To do, 3 tasks' })
      ).toBeVisible()
    })

    it('sum a number field, with its unit', async () => {
      const board = aBoard({
        name: 'Design',
        keyPrefix: 'DES',
        customFields: [points]
      })
      const todo = board.sections[0] ?? null
      board.tasks = [
        aTask(todo, { key: 'DES-1', fieldValues: { [points.id]: 12000 } }),
        aTask(todo, { key: 'DES-2', fieldValues: { [points.id]: 2200.5 } }),
        aTask(todo, { key: 'DES-3' })
      ]
      const boardsApi = fakeBoardsApi([board])
      renderRoute(`/boards/${board.id}`, { boardsApi })

      const manage = await openManage('Columns')
      await choose(manage, 'Column headers show', 'Total Points')

      await waitFor(() => {
        expect(boardsApi.setFieldSettings).toHaveBeenCalledWith(board.id, {
          columnAggregate: 'field',
          columnAggregateField: points.id
        })
      })
      fireEvent.click(manage.getByRole('button', { name: 'Close' }))
      expect(
        await screen.findByRole('button', {
          name: 'To do, Total Points: 14,200.5 pts'
        })
      ).toBeVisible()
      expect(screen.getAllByText('Σ 14,200.5 pts')[0]).toBeVisible()
    })

    it('count the tasks when the summed field is gone', async () => {
      const board = aBoard({
        name: 'Design',
        keyPrefix: 'DES',
        columnAggregate: 'field',
        columnAggregateField: points.id
      })
      board.tasks = [aTask(board.sections[0] ?? null, { key: 'DES-1' })]
      renderRoute(`/boards/${board.id}`, {
        boardsApi: fakeBoardsApi([board])
      })

      expect(
        await screen.findByRole('button', { name: 'To do, 1 task' })
      ).toBeVisible()
    })

    it('count the tasks while the summed field is hidden', async () => {
      const board = aBoard({
        name: 'Design',
        keyPrefix: 'DES',
        columnAggregate: 'estimate',
        fields: { ...aBoard().fields, timeTracking: 'hidden' }
      })
      board.tasks = [
        aTask(board.sections[0] ?? null, { key: 'DES-1', estimate: 2 })
      ]
      renderRoute(`/boards/${board.id}`, {
        boardsApi: fakeBoardsApi([board])
      })

      expect(
        await screen.findByRole('button', { name: 'To do, 1 task' })
      ).toBeVisible()
    })

    it('sum the estimates once the admin chooses it', async () => {
      const { board, boardsApi } = estimatedBoard()

      const manage = await openManage('Columns')
      await choose(manage, 'Column headers show', 'Total estimate')

      await waitFor(() => {
        expect(boardsApi.setFieldSettings).toHaveBeenCalledWith(board.id, {
          columnAggregate: 'estimate'
        })
      })
      fireEvent.click(manage.getByRole('button', { name: 'Close' }))
      expect(
        await screen.findByRole('button', {
          name: 'To do, Total estimate: 4.5 days'
        })
      ).toBeVisible()
      expect(screen.getAllByText('Σ 4.5 d')[0]).toBeVisible()
    })
  })
})
