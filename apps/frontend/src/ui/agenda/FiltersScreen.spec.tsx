import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { aBoard, aTask, fakeBoardsApi } from '@/testing/fakeBoardsApi'
import { findEmptyState } from '@/testing/emptyState'
import { renderRoute } from '@/testing/renderWithProviders'
import { localZone } from '@/ui/boards/dueLabel'

function boards() {
  const design = aBoard({ name: 'Design', keyPrefix: 'DES' })
  const client = { id: 'l1', name: 'client', color: null }
  const internal = { id: 'l2', name: 'internal', color: null }
  design.labels = [client, internal]
  design.tasks = [
    aTask(null, { key: 'DES-1', title: 'Logo', priority: 1, labels: [client] }),
    aTask(null, { key: 'DES-2', title: 'Poster', priority: 1 }),
    aTask(null, { key: 'DES-3', title: 'Flyer' }),
    aTask(null, {
      key: 'DES-4',
      title: 'Banner',
      priority: 2,
      labels: [internal]
    })
  ]
  return fakeBoardsApi([design])
}

async function pick(criterion: string, ...options: string[]) {
  fireEvent.mouseDown(screen.getByRole('combobox', { name: criterion }))
  const list = await screen.findByRole('listbox', { name: criterion })
  for (const option of options) {
    fireEvent.click(await within(list).findByRole('option', { name: option }))
  }
  fireEvent.keyDown(list, { key: 'Escape' })
  await waitFor(() => {
    expect(screen.queryByRole('listbox')).toBeNull()
  })
}

async function closePicker(name: string) {
  fireEvent.keyDown(screen.getByRole('dialog', { name }), { key: 'Escape' })
  await waitFor(() => {
    expect(screen.queryByRole('dialog', { name })).toBeNull()
  })
}

async function chipsOf(name: string) {
  const card = within(await screen.findByRole('listitem', { name }))
  return [
    ...card
      .getByRole('group', { name: 'Criteria' })
      .querySelectorAll('.MuiChip-label')
  ].map(chip => chip.textContent)
}

describe('FiltersScreen', () => {
  it('titles the page with its breadcrumb, with no title repeating it', async () => {
    renderRoute('/filters', { boardsApi: fakeBoardsApi() })

    const crumbs = within(
      await screen.findByRole('navigation', { name: 'Where the page is' })
    )
    expect(
      crumbs.getByRole('heading', { level: 1, name: 'Filters' })
    ).toHaveAttribute('aria-current', 'page')
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
  })

  it('opens New filter as a dialog, with one row per criterion', async () => {
    renderRoute('/filters', { boardsApi: boards() })

    expect(
      await screen.findByText(
        'Save task views to access them with a single click.'
      )
    ).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'New filter' }))
    const dialog = within(
      await screen.findByRole('dialog', { name: 'New filter' })
    )
    expect(dialog.getByRole('textbox', { name: 'Name' })).toHaveAttribute(
      'placeholder',
      'Filter name'
    )
    expect(dialog.getByText('Name', { selector: 'label' })).toBeVisible()
    expect(
      dialog
        .getAllByRole('combobox')
        .map(field => [
          document.getElementById(field.getAttribute('aria-labelledby') ?? '')
            ?.textContent,
          field.textContent
        ])
    ).toEqual([
      ['Status', 'Open'],
      ['Assignee', 'Any'],
      ['Priority', 'Any'],
      ['Label', 'Any'],
      ['Due', 'Any'],
      ['Board', 'Any'],
      ['Section', 'Any'],
      ['Created by', 'Any']
    ])
    expect(dialog.getByRole('button', { name: 'Create filter' })).toBeDisabled()
  })

  it('counts the tasks each saved filter finds', async () => {
    const boardsApi = boards()
    await boardsApi.createFilter({ name: 'P1', criteria: { priority: [1] } })
    await boardsApi.createFilter({ name: 'P2', criteria: { priority: [2] } })
    await boardsApi.createFilter({ name: 'P3', criteria: { priority: [3] } })
    renderRoute('/filters', { boardsApi })

    expect(
      await screen.findByRole('listitem', { name: 'P1' })
    ).toHaveTextContent('2 tasks')
    expect(screen.getByRole('listitem', { name: 'P2' })).toHaveTextContent(
      '1 task'
    )
    expect(screen.getByRole('listitem', { name: 'P3' })).toHaveTextContent(
      '0 tasks'
    )
    expect(boardsApi.listFilters).toHaveBeenCalledWith(localZone())
    const saved = within(screen.getByRole('region', { name: 'Saved filters' }))
    expect(
      saved.getByRole('heading', { level: 2, name: 'Saved filters' })
    ).toBeVisible()
    expect(saved.getByText('3')).toBeVisible()
    expect(
      saved.getAllByRole('heading', { level: 3 }).map(each => each.textContent)
    ).toEqual(['P1', 'P2', 'P3'])
  })

  it('saves a filter and opens its tasks', async () => {
    const boardsApi = boards()
    renderRoute('/filters', { boardsApi })

    expect(screen.queryByLabelText('Name')).toBeNull()
    fireEvent.click(await screen.findByRole('button', { name: 'New filter' }))
    fireEvent.change(await screen.findByLabelText('Name'), {
      target: { value: 'Client fires' }
    })
    await pick('Priority', 'P1', 'P2')
    await pick('Label', 'client', 'internal')
    expect(
      screen.getByRole('combobox', { name: 'Priority' })
    ).toHaveTextContent('P1 or P2')
    fireEvent.click(screen.getByRole('button', { name: 'Create filter' }))
    fireEvent.click(await screen.findByRole('link', { name: 'Client fires' }))

    expect(
      await screen.findByRole('heading', { name: 'Client fires' })
    ).toBeVisible()
    expect(await screen.findByText('Logo')).toBeVisible()
    expect(screen.getByText('Banner')).toBeVisible()
    expect(screen.queryByText('Poster')).not.toBeInTheDocument()
    expect(boardsApi.createFilter).toHaveBeenCalledWith({
      name: 'Client fires',
      criteria: { priority: [1, 2], label: ['client', 'internal'] }
    })
    expect(boardsApi.filteredTasks).toHaveBeenCalledWith(
      expect.any(String),
      localZone()
    )
  })

  it('moves the focus to Name on New filter, then to the saved filter', async () => {
    renderRoute('/filters', { boardsApi: boards() })

    fireEvent.click(await screen.findByRole('button', { name: 'New filter' }))
    const name = await screen.findByLabelText('Name')
    expect(name).toHaveFocus()
    fireEvent.change(name, { target: { value: 'Client fires' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create filter' }))

    await waitFor(() => {
      expect(screen.getByRole('link', { name: 'Client fires' })).toHaveFocus()
    })
  })

  it('moves the focus from the Edit button to the link of the filter saved', async () => {
    const boardsApi = boards()
    await boardsApi.createFilter({ name: 'Design work', criteria: {} })
    renderRoute('/filters', { boardsApi })

    const edit = await screen.findByRole('button', { name: 'Edit Design work' })
    edit.focus()
    fireEvent.click(edit)
    fireEvent.click(screen.getByRole('button', { name: 'Save filter' }))

    await waitFor(() => {
      expect(screen.getByRole('link', { name: 'Design work' })).toHaveFocus()
    })
  })

  it('gives the focus back to the button that opened the form on Cancel', async () => {
    const boardsApi = boards()
    await boardsApi.createFilter({ name: 'Design work', criteria: {} })
    renderRoute('/filters', { boardsApi })

    const create = await screen.findByRole('button', { name: 'New filter' })
    create.focus()
    fireEvent.click(create)
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(create).toHaveFocus()

    const edit = await screen.findByRole('button', { name: 'Edit Design work' })
    edit.focus()
    fireEvent.click(edit)
    expect(screen.getByLabelText('Name')).toHaveFocus()
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(edit).toHaveFocus()
  })

  it('gives the focus to New filter when the form a board opened is cancelled', async () => {
    const { router } = renderRoute('/', { boardsApi: boards() })
    await act(() =>
      router.navigate('/filters', { state: { criteria: { priority: [1] } } })
    )

    const dialog = await screen.findByRole('dialog', { name: 'New filter' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'New filter' })).toHaveFocus()
    })
  })

  it('asks before an Escape or a click outside throws the changes away', async () => {
    renderRoute('/filters', { boardsApi: boards() })

    fireEvent.click(await screen.findByRole('button', { name: 'New filter' }))
    const form = await screen.findByRole('dialog', { name: 'New filter' })
    fireEvent.keyDown(form, { key: 'Escape' })
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })

    fireEvent.click(screen.getByRole('button', { name: 'New filter' }))
    fireEvent.change(await screen.findByLabelText('Name'), {
      target: { value: 'Client fires' }
    })
    fireEvent.keyDown(screen.getByRole('dialog', { name: 'New filter' }), {
      key: 'Escape'
    })
    fireEvent.click(await screen.findByRole('button', { name: 'Keep editing' }))
    expect(screen.getByLabelText('Name')).toHaveValue('Client fires')

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Discard' }))
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })
  })

  it('shows the tasks as a board, one column per status kind', async () => {
    const design = aBoard({ name: 'Design', keyPrefix: 'DES' })
    const [todo, doing] = design.sections
    design.tasks = [
      aTask(doing ?? null, { key: 'DES-1', title: 'Logo' }),
      aTask(null, { key: 'DES-2', title: 'Poster' }),
      aTask(todo ?? null, { key: 'DES-3', title: 'Flyer' })
    ]
    const boardsApi = fakeBoardsApi([design])
    const { id } = await boardsApi.createFilter({ name: 'All', criteria: {} })
    const { unmount } = renderRoute(`/filters/${id}`, { boardsApi })

    fireEvent.click(await screen.findByRole('button', { name: 'Kanban' }))

    const started = within(screen.getByRole('region', { name: 'In progress' }))
    expect(started.getByRole('button', { name: 'Logo' })).toBeVisible()
    expect(started.getByText('DES-1 · Design')).toBeVisible()
    const unstarted = within(screen.getByRole('region', { name: 'To do' }))
    expect(unstarted.getByText('Poster')).toBeVisible()
    expect(unstarted.getByText('Flyer')).toBeVisible()

    unmount()
    renderRoute(`/filters/${id}`, { boardsApi })
    expect(
      await screen.findByRole('region', { name: 'In progress' })
    ).toBeVisible()
  })

  it('names the parent of a sub-task', async () => {
    const design = aBoard({ name: 'Design', keyPrefix: 'DES' })
    const parent = aTask(null, { key: 'DES-1', title: 'Logo' })
    design.tasks = [
      parent,
      aTask(null, { key: 'DES-2', title: 'Sketch', parentId: parent.id })
    ]
    const boardsApi = fakeBoardsApi([design])
    const { id } = await boardsApi.createFilter({ name: 'All', criteria: {} })
    renderRoute(`/filters/${id}`, { boardsApi })

    expect(await screen.findByText('Logo')).toBeVisible()
    expect(screen.getByText('Sub-task of Logo')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Kanban' }))
    expect(screen.getByText('DES-2 · Design · Sub-task of Logo')).toBeVisible()
  })

  it('says when no open task matches the filter', async () => {
    const boardsApi = fakeBoardsApi()
    const { id } = await boardsApi.createFilter({ name: 'All', criteria: {} })
    renderRoute(`/filters/${id}`, { boardsApi })

    expect(await findEmptyState('No task matches this filter')).toBeVisible()
    expect(screen.queryByText('You are all caught up.')).toBeNull()
  })

  it('says so when the filter does not exist, with a way back to the filters', async () => {
    renderRoute('/filters/unknown', { boardsApi: boards() })

    expect(
      await findEmptyState("This filter doesn't exist, or you can't open it.")
    ).toBeVisible()
    expect(
      screen.getByRole('link', { name: 'Back to filters' })
    ).toHaveAttribute('href', '/filters')
    expect(document.title).toContain('Page not found')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Kanban' })).toBeNull()
  })

  it('sums up what each saved filter looks for', async () => {
    const boardsApi = boards()
    await boardsApi.createFilter({
      name: 'Client fires',
      criteria: {
        priority: [1],
        label: ['client'],
        due: ['overdue', 'today', 'week']
      }
    })
    await boardsApi.createFilter({ name: 'Everything', criteria: {} })
    renderRoute('/filters', { boardsApi })

    expect(await chipsOf('Client fires')).toEqual([
      'Priority: P1',
      'Label: client',
      'Due: Overdue, Today, or Next 7 days'
    ])
    expect(await chipsOf('Everything')).toEqual(['All tasks'])
  })

  it('saves the words, sections, status and creator a filter looks for', async () => {
    const support = aBoard({ name: 'Support', keyPrefix: 'SUP' })
    support.sections = [
      { id: 'triage', name: 'Triage', category: 'unstarted' },
      { id: 'in-progress', name: 'in progress', category: 'started' }
    ]
    const boardsApi = fakeBoardsApi([
      aBoard({ name: 'Design', keyPrefix: 'DES' }),
      support
    ])
    renderRoute('/filters', { boardsApi })

    fireEvent.click(await screen.findByRole('button', { name: 'New filter' }))
    fireEvent.change(await screen.findByLabelText('Name'), {
      target: { value: 'Shipped' }
    })
    const contains = screen.getByRole('textbox', { name: 'Contains' })
    expect(
      document.getElementById(contains.getAttribute('aria-labelledby') ?? '')
    ).toHaveTextContent('Contains')
    fireEvent.change(contains, { target: { value: ' invoice ' } })
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Section' }))
    const sections = within(
      await screen.findByRole('listbox', { name: 'Section' })
    )
    // One In progress whatever its case, the criterion matching both.
    expect(
      sections.getAllByRole('option').map(option => option.textContent)
    ).toEqual(['To do', 'In progress', 'Done', 'Triage'])
    fireEvent.click(sections.getByRole('option', { name: 'In progress' }))
    fireEvent.keyDown(screen.getByRole('listbox'), { key: 'Escape' })
    await waitFor(() => {
      expect(screen.queryByRole('listbox')).toBeNull()
    })

    expect(screen.queryByRole('combobox', { name: 'Completed' })).toBeNull()
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Status' }))
    fireEvent.click(
      within(await screen.findByRole('listbox', { name: 'Status' })).getByRole(
        'option',
        { name: 'Done' }
      )
    )
    fireEvent.mouseDown(
      await screen.findByRole('combobox', { name: 'Completed' })
    )
    fireEvent.click(
      within(
        await screen.findByRole('listbox', { name: 'Completed' })
      ).getByRole('option', { name: 'Last 7 days' })
    )

    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Created by' }))
    const picker = within(
      await screen.findByRole('dialog', { name: 'Created by' })
    )
    expect(
      picker.queryByRole('menuitemcheckbox', { name: 'Nobody' })
    ).toBeNull()
    fireEvent.click(picker.getByRole('menuitemcheckbox', { name: 'Me' }))
    await closePicker('Created by')
    fireEvent.click(screen.getByRole('button', { name: 'Create filter' }))

    expect(await chipsOf('Shipped')).toEqual([
      'Contains: “invoice”',
      'Section: In progress',
      'Status: Done',
      'Completed: Last 7 days',
      'Created by: Me'
    ])
    expect(boardsApi.createFilter).toHaveBeenCalledWith({
      name: 'Shipped',
      criteria: {
        text: 'invoice',
        section: ['In progress'],
        status: 'done',
        completed: 'week',
        createdBy: ['me']
      }
    })
  })

  it('lists done tasks under the day of their completion, the latest first', async () => {
    const design = aBoard({ name: 'Design', keyPrefix: 'DES' })
    design.tasks = [
      aTask(null, {
        key: 'DES-1',
        title: 'Logo',
        completedAt: '2025-03-04T12:00:00Z'
      }),
      aTask(null, {
        key: 'DES-2',
        title: 'Poster',
        completedAt: new Date().toISOString()
      }),
      aTask(null, { key: 'DES-3', title: 'Flyer' })
    ]
    const boardsApi = fakeBoardsApi([design])
    const { id } = await boardsApi.createFilter({
      name: 'Shipped',
      criteria: { status: 'done' }
    })
    renderRoute(`/filters/${id}`, { boardsApi })

    const today = within(
      await screen.findByRole('region', { name: 'Completed today' })
    )
    expect(today.getByText('Poster')).toBeVisible()
    const before = within(
      screen.getByRole('region', { name: 'Completed Mar 4, 2025' })
    )
    expect(before.getByText('Logo')).toBeVisible()
    expect(screen.queryByText('Flyer')).not.toBeInTheDocument()
    expect(
      screen.getAllByRole('region').map(region => region.ariaLabel)
    ).toEqual(['Completed today', 'Completed Mar 4, 2025'])

    fireEvent.click(screen.getByRole('button', { name: 'Kanban' }))
    const done = within(screen.getByRole('region', { name: 'Done' }))
    expect(done.getByText('Logo')).toBeVisible()
    expect(done.getByText('Poster')).toBeVisible()
    expect(screen.queryByRole('region', { name: 'To do' })).toBeNull()
  })

  it('filters on other people, found by name', async () => {
    const bob = {
      userId: 'bob',
      email: 'bob.durand@example.com',
      name: 'Bob Durand'
    }
    const chloe = { userId: 'chloe', email: 'chloe@example.com', name: null }
    const boardsApi = fakeBoardsApi([
      aBoard({ members: [bob, chloe] }),
      aBoard({ members: [bob] })
    ])
    renderRoute('/filters', { boardsApi })

    fireEvent.click(await screen.findByRole('button', { name: 'New filter' }))
    fireEvent.change(await screen.findByLabelText('Name'), {
      target: { value: 'Team' }
    })
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Assignee' }))
    const picker = within(
      await screen.findByRole('dialog', { name: 'Assignee' })
    )
    await waitFor(() => {
      expect(picker.getAllByRole('menuitemcheckbox')).toHaveLength(4)
    })
    const rows = picker.getAllByRole('menuitemcheckbox')
    expect(rows[0]).toHaveAccessibleName('Me')
    expect(rows[1]).toHaveAccessibleName('Nobody')
    expect(rows[2]).toHaveAccessibleName('Bob Durand bob.durand@example.com')
    expect(rows[3]).toHaveAccessibleName('chloe@example.com')
    fireEvent.click(picker.getByRole('menuitemcheckbox', { name: 'Me' }))
    const search = picker.getByRole('textbox', { name: 'Search people' })
    fireEvent.change(search, { target: { value: 'alice' } })
    expect(picker.getAllByRole('menuitemcheckbox')).toHaveLength(1)
    expect(picker.getByRole('menuitemcheckbox')).toHaveAccessibleName('Me')
    fireEvent.change(search, { target: { value: 'bo' } })
    fireEvent.keyDown(search, { key: 'Enter' })
    await closePicker('Assignee')
    expect(
      screen.getByRole('combobox', { name: 'Assignee' })
    ).toHaveTextContent('Me or Bob Durand')
    fireEvent.click(screen.getByRole('button', { name: 'Create filter' }))

    expect(await chipsOf('Team')).toEqual(['Assignee: Me or Bob Durand'])
    expect(boardsApi.createFilter).toHaveBeenCalledWith({
      name: 'Team',
      criteria: { assignee: ['me', 'bob'] }
    })
  })

  it('keeps a filter to the boards picked, offered first, Inbox first', async () => {
    const inbox = aBoard({ name: 'Inbox', keyPrefix: 'INB', inbox: true })
    const website = aBoard({ name: 'Website relaunch', keyPrefix: 'WEB' })
    const support = aBoard({ name: 'Support', keyPrefix: 'SUP' })
    const old = aBoard({ name: 'Old', keyPrefix: 'OLD', archived: true })
    website.tasks = [
      aTask(null, { key: 'WEB-1', title: 'Hero', priority: 1 }),
      aTask(null, { key: 'WEB-2', title: 'Footer', priority: 3 })
    ]
    support.tasks = [
      aTask(null, { key: 'SUP-1', title: 'Ticket', priority: 1 })
    ]
    const boardsApi = fakeBoardsApi([support, website, old, inbox])
    renderRoute('/filters', { boardsApi })

    fireEvent.click(await screen.findByRole('button', { name: 'New filter' }))
    fireEvent.mouseDown(await screen.findByRole('combobox', { name: 'Board' }))
    const options = within(
      await screen.findByRole('listbox', { name: 'Board' })
    ).getAllByRole('option')
    expect(options.map(option => option.textContent)).toEqual([
      'Inbox',
      'Support',
      'Website relaunch'
    ])
    fireEvent.keyDown(screen.getByRole('listbox'), { key: 'Escape' })
    await waitFor(() => {
      expect(screen.queryByRole('listbox')).toBeNull()
    })
    fireEvent.change(screen.getByLabelText('Name'), {
      target: { value: 'Launch fires' }
    })
    await pick('Board', 'Website relaunch')
    await pick('Priority', 'P1')
    fireEvent.click(screen.getByRole('button', { name: 'Create filter' }))

    expect(await chipsOf('Launch fires')).toEqual([
      'Board: Website relaunch',
      'Priority: P1'
    ])
    expect(boardsApi.createFilter).toHaveBeenCalledWith({
      name: 'Launch fires',
      criteria: { board: [website.id], priority: [1] }
    })
    fireEvent.click(screen.getByRole('link', { name: 'Launch fires' }))
    expect(await screen.findByText('Hero')).toBeVisible()
    expect(screen.queryByText('Footer')).toBeNull()
    expect(screen.queryByText('Ticket')).toBeNull()
  })

  it('says when the board of a filter is out of reach, with a way to edit it', async () => {
    const support = aBoard({ name: 'Support', keyPrefix: 'SUP' })
    support.tasks = [aTask(null, { key: 'SUP-1', title: 'Ticket' })]
    const boardsApi = fakeBoardsApi([support])
    const { id } = await boardsApi.createFilter({
      name: 'On support',
      criteria: { board: [support.id] }
    })
    await boardsApi.setBoardArchived(support.id, true)
    const { unmount } = renderRoute('/filters', { boardsApi })

    expect(await chipsOf('On support')).toEqual(['Board: unavailable'])
    unmount()

    renderRoute(`/filters/${id}`, { boardsApi })
    expect(
      await findEmptyState(
        'The board of this filter is archived or no longer shared with you.'
      )
    ).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Edit On support' }))
    expect(await screen.findByLabelText('Name')).toHaveValue('On support')
    expect(screen.getByRole('combobox', { name: 'Board' })).toHaveTextContent(
      'unavailable'
    )
  })

  it('names someone no longer on my boards, who can still be unpicked', async () => {
    const boardsApi = fakeBoardsApi()
    await boardsApi.createFilter({
      name: 'Gone',
      criteria: { assignee: ['nobody', 'zoe'] }
    })
    renderRoute('/filters', { boardsApi })

    await waitFor(async () => {
      expect(await chipsOf('Gone')).toEqual([
        'Assignee: Nobody or Someone no longer on your boards'
      ])
    })
    fireEvent.click(screen.getByRole('button', { name: 'Edit Gone' }))
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Assignee' }))
    fireEvent.click(
      await screen.findByRole('menuitemcheckbox', {
        name: 'Someone no longer on your boards'
      })
    )
    await closePicker('Assignee')
    fireEvent.click(screen.getByRole('button', { name: 'Save filter' }))

    await waitFor(() => {
      expect(boardsApi.updateFilter).toHaveBeenCalledWith(expect.any(String), {
        name: 'Gone',
        criteria: { assignee: ['nobody'] }
      })
    })
  })

  it('pins a filter to the sidebar, and unpins it, keeping the focus on the star', async () => {
    const boardsApi = boards()
    const { id } = await boardsApi.createFilter({
      name: 'Urgent',
      criteria: { priority: [1] }
    })
    renderRoute('/filters', { boardsApi })

    const star = await screen.findByRole('button', {
      name: 'Pin Urgent to the sidebar'
    })
    star.focus()
    fireEvent.click(star)
    const unstar = await screen.findByRole('button', {
      name: 'Unpin Urgent from the sidebar'
    })
    expect(unstar).toHaveFocus()
    expect(boardsApi.setFilterFavorite).toHaveBeenCalledWith(id, true)

    fireEvent.click(unstar)
    expect(
      await screen.findByRole('button', { name: 'Pin Urgent to the sidebar' })
    ).toHaveFocus()
    expect(boardsApi.setFilterFavorite).toHaveBeenLastCalledWith(id, false)
  })

  it('takes a pinned filter out of the sidebar while its deletion can be undone', async () => {
    const boardsApi = boards()
    const { id } = await boardsApi.createFilter({
      name: 'Urgent',
      criteria: { priority: [1] }
    })
    await boardsApi.setFilterFavorite(id, true)
    renderRoute('/filters', { boardsApi })
    const nav = within(await screen.findByRole('list', { name: 'Main menu' }))
    await nav.findByRole('link', { name: 'Urgent' })

    fireEvent.click(screen.getByRole('button', { name: 'Delete Urgent' }))
    await waitFor(() => {
      expect(nav.queryByRole('link', { name: 'Urgent' })).toBeNull()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))

    expect(await nav.findByRole('link', { name: 'Urgent' })).toBeVisible()
  })

  it('edits a saved filter in place', async () => {
    const boardsApi = boards()
    const { id } = await boardsApi.createFilter({
      name: 'Design work',
      criteria: { label: ['client'] }
    })
    renderRoute('/filters', { boardsApi })

    fireEvent.click(
      await screen.findByRole('button', { name: 'Edit Design work' })
    )
    expect(screen.getByRole('heading', { name: 'Edit filter' })).toBeVisible()
    const name = screen.getByLabelText('Name')
    expect(name).toHaveValue('Design work')
    expect(screen.getByRole('combobox', { name: 'Label' })).toHaveTextContent(
      'client'
    )
    fireEvent.change(name, { target: { value: 'Internal fires' } })
    await pick('Priority', 'P1', 'P3')
    await pick('Label', 'client', 'internal')
    fireEvent.click(screen.getByRole('button', { name: 'Save filter' }))

    expect(await chipsOf('Internal fires')).toEqual([
      'Priority: P1 or P3',
      'Label: internal'
    ])
    expect(screen.queryByRole('heading', { name: 'Edit filter' })).toBeNull()
    expect(boardsApi.updateFilter).toHaveBeenCalledWith(id, {
      name: 'Internal fires',
      criteria: { priority: [1, 3], label: ['internal'] }
    })
  })

  it('looks for any task again once every value of a criterion is unpicked', async () => {
    const boardsApi = boards()
    const { id } = await boardsApi.createFilter({
      name: 'Urgent',
      criteria: { priority: [1] }
    })
    renderRoute('/filters', { boardsApi })

    fireEvent.click(await screen.findByRole('button', { name: 'Edit Urgent' }))
    await pick('Priority', 'P1')
    expect(
      screen.getByRole('combobox', { name: 'Priority' })
    ).toHaveTextContent('Any')
    fireEvent.click(screen.getByRole('button', { name: 'Save filter' }))

    expect(await chipsOf('Urgent')).toEqual(['All tasks'])
    expect(boardsApi.updateFilter).toHaveBeenCalledWith(id, {
      name: 'Urgent',
      criteria: {}
    })
  })

  it('edits a filter from its page and lists what now matches', async () => {
    const boardsApi = boards()
    const { id } = await boardsApi.createFilter({
      name: 'Urgent',
      criteria: { priority: [1] }
    })
    renderRoute(`/filters/${id}`, { boardsApi })

    expect(await screen.findByText('Poster')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Edit filter' }))
    await pick('Label', 'client')
    fireEvent.click(screen.getByRole('button', { name: 'Save filter' }))

    await waitFor(() => {
      expect(screen.queryByText('Poster')).not.toBeInTheDocument()
    })
    expect(screen.getByText('Logo')).toBeVisible()
    expect(screen.queryByRole('heading', { name: 'Edit filter' })).toBeNull()
  })

  it('deletes a filter once its undo notice closes', async () => {
    const boardsApi = boards()
    await boardsApi.createFilter({
      name: 'Urgent',
      criteria: { priority: [1] }
    })
    renderRoute('/filters', { boardsApi })

    fireEvent.click(
      await screen.findByRole('button', { name: 'Delete Urgent' })
    )

    expect(await findEmptyState('No saved filters')).toHaveTextContent(
      'Save the criteria you look for often, like your P1 tasks.'
    )
    expect(screen.getByText('Urgent deleted')).toBeVisible()
    expect(boardsApi.deleteFilter).not.toHaveBeenCalled()
    expect(
      screen
        .getByRole('list', { name: 'Main menu' })
        .querySelector('a[href="/filters"]')
    ).not.toBeNull()

    fireEvent.keyDown(document, { key: 'Escape' })

    await waitFor(() => {
      expect(boardsApi.deleteFilter).toHaveBeenCalledTimes(1)
    })
    expect(await boardsApi.listFilters(localZone())).toEqual([])
  })

  it('brings a deleted filter back on undo', async () => {
    const boardsApi = boards()
    await boardsApi.createFilter({
      name: 'Urgent',
      criteria: { priority: [1] }
    })
    await boardsApi.createFilter({
      name: 'Mine',
      criteria: { assignee: ['me'] }
    })
    renderRoute('/filters', { boardsApi })

    fireEvent.click(
      await screen.findByRole('button', { name: 'Delete Urgent' })
    )
    expect(screen.queryByRole('listitem', { name: 'Urgent' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))

    expect(
      within(screen.getByRole('region', { name: 'Saved filters' }))
        .getAllByRole('listitem')
        .map(item => item.getAttribute('aria-label'))
    ).toEqual(['Urgent', 'Mine'])
    expect(screen.queryByText('Urgent deleted')).toBeNull()
    await new Promise(resolve => setTimeout(resolve, 10))
    expect(boardsApi.deleteFilter).not.toHaveBeenCalled()
  })

  it('deletes a filter whose notice is still open when the page is left', async () => {
    const boardsApi = boards()
    await boardsApi.createFilter({
      name: 'Urgent',
      criteria: { priority: [1] }
    })
    const { unmount } = renderRoute('/filters', { boardsApi })

    fireEvent.click(
      await screen.findByRole('button', { name: 'Delete Urgent' })
    )
    unmount()

    await waitFor(() => {
      expect(boardsApi.deleteFilter).toHaveBeenCalledTimes(1)
    })
  })

  it('deletes a filter whose notice is still open when the page unloads', async () => {
    const boardsApi = boards()
    await boardsApi.createFilter({
      name: 'Urgent',
      criteria: { priority: [1] }
    })
    const { unmount } = renderRoute('/filters', { boardsApi })

    fireEvent.click(
      await screen.findByRole('button', { name: 'Delete Urgent' })
    )
    act(() => {
      window.dispatchEvent(new Event('pagehide'))
    })

    expect(boardsApi.deleteFilter).toHaveBeenCalledTimes(1)
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull()
    })
    unmount()
    await new Promise(resolve => setTimeout(resolve, 10))
    expect(boardsApi.deleteFilter).toHaveBeenCalledTimes(1)
  })
})
