import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import type { Board, Person } from '@/domain/board'
import type {
  CustomField,
  CustomFieldType,
  FieldDisplay
} from '@/domain/fields'
import { aBoard, aTask, fakeBoardsApi } from '@/testing/fakeBoardsApi'
import { renderRoute } from '@/testing/renderWithProviders'

const aField = (
  name: string,
  type: CustomFieldType,
  display: FieldDisplay = 'card'
): CustomField => ({
  id: `00000000-0000-7000-8000-0000000${String(name.length).padStart(5, '0')}`,
  name,
  type,
  display,
  options: [],
  unit: null
})

const note = aField('Note', 'text')
const done = aField('Done %', 'percent')
const spec = aField('Specification', 'url')
const reviewers = aField('Reviewers', 'users')
const related = aField('Related task', 'task', 'detail')

const ada: Person = {
  userId: '00000000-0000-7000-8000-0000000000a1',
  email: 'ada@example.com',
  name: 'Ada Lovelace',
  avatar: null
}

const bob: Person = {
  userId: '00000000-0000-7000-8000-0000000000b1',
  email: 'bob@example.com',
  name: null,
  avatar: null
}

function logoBoard(overrides: Partial<Board> = {}) {
  const board = aBoard({ name: 'Design', keyPrefix: 'DES', ...overrides })
  const logo = aTask(board.sections[0] ?? null, {
    key: 'DES-1',
    title: 'Logo'
  })
  board.tasks = [logo]
  // Ada and Bob are on another board only.
  const other = aBoard({
    name: 'Research',
    keyPrefix: 'RES',
    members: [ada, bob]
  })
  const brief = aTask(other.sections[0] ?? null, {
    key: 'RES-7',
    title: 'Market brief'
  })
  other.tasks = [brief]
  const boardsApi = fakeBoardsApi([board, other])
  renderRoute(`/boards/${board.id}`, { boardsApi })
  return { board, logo, brief, boardsApi }
}

async function openLogo() {
  fireEvent.click(await screen.findByRole('button', { name: 'Logo' }))
  return within(await screen.findByRole('dialog', { name: 'DES-1 Logo' }))
}

const logoCard = async () =>
  within(await screen.findByRole('article', { name: 'DES-1 Logo' }))

describe('text fields', () => {
  it('saves a text trimmed, refuses one with direction marks, and shows it on the card', async () => {
    const { board, logo, boardsApi } = logoBoard({ customFields: [note] })

    const panel = await openLogo()
    const field = panel.getByRole('textbox', { name: 'Note' })
    fireEvent.change(field, { target: { value: 'pay ‮gnp.exe' } })
    fireEvent.blur(field)
    expect(
      await panel.findByText('One line of 200 characters at most.')
    ).toBeVisible()
    expect(boardsApi.setFieldValue).not.toHaveBeenCalled()

    fireEvent.change(field, { target: { value: '  Ready for review  ' } })
    fireEvent.keyDown(field, { key: 'Enter' })

    await waitFor(() => {
      expect(boardsApi.setFieldValue).toHaveBeenCalledWith(
        board.id,
        logo.id,
        note.id,
        'Ready for review'
      )
    })
    expect(
      await (
        await logoCard()
      ).findByRole('img', { name: 'Note: Ready for review' })
    ).toBeVisible()
  })
})

describe('percent fields', () => {
  it('saves a whole percent, refuses more than 100, and shows it on the card', async () => {
    const { board, logo, boardsApi } = logoBoard({ customFields: [done] })

    const panel = await openLogo()
    const field = panel.getByRole('textbox', { name: 'Done %' })
    fireEvent.change(field, { target: { value: '140' } })
    fireEvent.blur(field)
    expect(
      await panel.findByText('A whole number from 0 to 100.')
    ).toBeVisible()

    fireEvent.change(field, { target: { value: '40' } })
    fireEvent.blur(field)

    await waitFor(() => {
      expect(boardsApi.setFieldValue).toHaveBeenCalledWith(
        board.id,
        logo.id,
        done.id,
        40
      )
    })
    expect(
      await (await logoCard()).findByRole('img', { name: 'Done %: 40%' })
    ).toBeVisible()
  })
})

describe('link fields', () => {
  it('refuses any address but https, and opens the one kept in a new tab', async () => {
    const { board, logo, boardsApi } = logoBoard({ customFields: [spec] })

    const panel = await openLogo()
    const field = panel.getByRole('textbox', { name: 'Specification' })
    for (const refused of [
      'http://example.com',
      'javascript:alert(1)',
      'https://user:secret@example.com'
    ]) {
      fireEvent.change(field, { target: { value: refused } })
      fireEvent.blur(field)
      expect(
        await panel.findByText(
          'An address starting with https://, without spaces.'
        )
      ).toBeVisible()
    }
    expect(boardsApi.setFieldValue).not.toHaveBeenCalled()

    fireEvent.change(field, {
      target: { value: 'https://docs.example.com/spec#v2' }
    })
    fireEvent.blur(field)

    await waitFor(() => {
      expect(boardsApi.setFieldValue).toHaveBeenCalledWith(
        board.id,
        logo.id,
        spec.id,
        'https://docs.example.com/spec#v2'
      )
    })
    const open = await panel.findByRole('link', {
      name: 'Open Specification: docs.example.com/spec#v2, in a new tab'
    })
    expect(open).toHaveAttribute('href', 'https://docs.example.com/spec#v2')
    expect(open).toHaveAttribute('target', '_blank')
    expect(open).toHaveAttribute('rel', 'noopener noreferrer nofollow')
    expect(
      await (
        await logoCard()
      ).findByRole('img', { name: 'Specification: docs.example.com' })
    ).toBeVisible()
  })

  it('never makes a link of a value that is not https, whatever it holds', async () => {
    const { logo } = logoBoard({ customFields: [spec] })
    logo.fieldValues = { [spec.id]: 'javascript:alert(1)' }

    const panel = await openLogo()

    expect(panel.queryByRole('link', { name: /Open Specification/ })).toBeNull()
    expect(
      (await logoCard()).queryByRole('img', { name: /Specification/ })
    ).toBeNull()
  })
})

describe('people fields', () => {
  it('adds people who are not on the board, and removes them', async () => {
    const { board, logo, boardsApi } = logoBoard({ customFields: [reviewers] })

    const panel = await openLogo()
    fireEvent.click(
      panel.getByRole('button', { name: 'Add people to Reviewers' })
    )
    const picker = within(
      await screen.findByRole('dialog', { name: 'Add people to Reviewers' })
    )
    fireEvent.change(
      picker.getByRole('textbox', { name: 'Search by name or email' }),
      { target: { value: 'ada' } }
    )
    fireEvent.click(
      await picker.findByRole('menuitemcheckbox', { name: /Ada Lovelace/ })
    )

    await waitFor(() => {
      expect(boardsApi.setFieldValue).toHaveBeenCalledWith(
        board.id,
        logo.id,
        reviewers.id,
        [{ userId: ada.userId, email: ada.email, name: ada.name }]
      )
    })
    // The popover hides the rest of the page until it closes.
    fireEvent.keyDown(
      screen.getByRole('dialog', { name: 'Add people to Reviewers' }),
      { key: 'Escape' }
    )
    await waitFor(() => {
      expect(
        screen.queryByRole('dialog', { name: 'Add people to Reviewers' })
      ).toBeNull()
    })
    expect(
      await (
        await logoCard()
      ).findByRole('img', { name: 'Reviewers: Ada Lovelace' })
    ).toBeVisible()
    fireEvent.click(
      await panel.findByRole('button', {
        name: 'Remove Ada Lovelace from Reviewers'
      })
    )
    await waitFor(() => {
      expect(boardsApi.setFieldValue).toHaveBeenLastCalledWith(
        board.id,
        logo.id,
        reviewers.id,
        null
      )
    })
  })
})

describe('task fields', () => {
  it('names a task of another board, shown with its key in the task only', async () => {
    const { board, logo, brief, boardsApi } = logoBoard({
      customFields: [related]
    })

    const panel = await openLogo()
    fireEvent.click(panel.getByRole('button', { name: 'Choose Related task' }))
    const picker = within(
      await screen.findByRole('dialog', { name: 'Choose Related task' })
    )
    fireEvent.change(
      picker.getByRole('textbox', { name: 'Search by key or title' }),
      { target: { value: 'RES' } }
    )
    fireEvent.click(
      await picker.findByRole('menuitem', { name: /RES-7 Market brief/ })
    )

    await waitFor(() => {
      expect(boardsApi.setFieldValue).toHaveBeenCalledWith(
        board.id,
        logo.id,
        related.id,
        brief.id
      )
    })
    expect(await panel.findByText('Market brief')).toBeVisible()
    expect(panel.getByText('RES-7')).toBeVisible()
  })

  it('shows a task the reader cannot open as such', async () => {
    const { logo } = logoBoard({ customFields: [related] })
    logo.fieldValues = {
      [related.id]: '00000000-0000-7000-8000-00000000dead'
    }

    const panel = await openLogo()

    expect(await panel.findByText("A task you can't open")).toBeVisible()
  })

  it('offers no card display for a task field', async () => {
    logoBoard({ customFields: [related] })

    fireEvent.click(
      await screen.findByRole('button', { name: 'Board options' })
    )
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Manage' }))
    const dialog = within(
      await screen.findByRole('dialog', { name: 'Manage Design' })
    )
    fireEvent.click(dialog.getByRole('tab', { name: 'Fields' }))
    fireEvent.mouseDown(dialog.getByRole('combobox', { name: 'Related task' }))

    const options = await screen.findAllByRole('option')
    expect(options.map(option => option.textContent)).toEqual([
      'Hidden',
      'Task details'
    ])
  })
})
