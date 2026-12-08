import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { aBoard, aProject, aTask, fakeBoardsApi } from '@/testing/fakeBoardsApi'
import { findEmptyState } from '@/testing/emptyState'
import { phoneScreen } from '@/testing/phoneScreen'
import { renderRoute } from '@/testing/renderWithProviders'

const boardNames = (list: HTMLElement) =>
  within(list)
    .getAllByRole('link')
    .map(link => link.textContent)

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('BoardsScreen', () => {
  it('titles the page with its breadcrumb, with no title repeating it', async () => {
    renderRoute('/', { boardsApi: fakeBoardsApi() })

    const crumbs = within(
      await screen.findByRole('navigation', { name: 'Where the page is' })
    )
    expect(
      crumbs.getByRole('heading', { level: 1, name: 'Boards' })
    ).toHaveAttribute('aria-current', 'page')
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
    expect(
      screen.getByText(
        'Open a board to manage your tasks. Pin the ones you use most often.'
      )
    ).toBeVisible()
  })

  it('creates a board from the button beside the title', async () => {
    renderRoute('/', { boardsApi: fakeBoardsApi([aBoard({ name: 'Design' })]) })

    fireEvent.click(await screen.findByRole('button', { name: 'Create' }))

    expect(
      await screen.findByRole('dialog', { name: 'New board' })
    ).toBeInTheDocument()
  })

  it('lists the active boards, and the archived ones in Archives', async () => {
    const project = aProject({ name: 'Product' })
    const boardsApi = fakeBoardsApi([
      aBoard({ name: 'Design', project }),
      aBoard({ name: 'Front UI', keyPrefix: 'FUI', project }),
      aBoard({ name: 'Old plans', keyPrefix: 'OLD', archived: true, project })
    ])
    const { router } = renderRoute('/', { boardsApi })

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Boards' })
    ).toBeInTheDocument()
    expect(
      boardNames(await screen.findByRole('list', { name: 'All boards' }))
    ).toEqual(['Design', 'Front UI'])
    expect(screen.queryByRole('tab')).toBeNull()

    fireEvent.click(
      within(screen.getByRole('list', { name: 'Archived boards' })).getByRole(
        'link',
        { name: 'Archives' }
      )
    )

    expect(router.state.location.pathname).toBe('/archives')
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Archives' })
    ).toBeInTheDocument()
    const archived = screen.getByRole('list', { name: 'Archives' })
    expect(boardNames(archived)).toEqual(['Old plans'])
    expect(
      within(archived).queryByRole('button', { name: /^Create a board/ })
    ).toBeNull()
    expect(
      screen.getByText('Boards you archive stay here, read only.')
    ).toBeVisible()
  })

  it('opens Archives from the page header below the large breakpoint', async () => {
    phoneScreen()
    const { router } = renderRoute('/', { boardsApi: fakeBoardsApi() })

    const actions = (await screen.findByRole('button', { name: 'Create' }))
      .parentElement
    if (!actions) throw new Error('No page actions')
    fireEvent.click(within(actions).getByRole('link', { name: 'Archives' }))

    expect(router.state.location.pathname).toBe('/archives')
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Archives' })
    ).toBeInTheDocument()
  })

  it('unarchives an admin board from Archives, which offers to open it', async () => {
    const old = aBoard({ name: 'Old plans', keyPrefix: 'OLD', archived: true })
    const boardsApi = fakeBoardsApi([
      old,
      aBoard({
        name: 'Shared',
        keyPrefix: 'SHA',
        archived: true,
        role: 'editor'
      })
    ])
    const { router } = renderRoute('/archives', { boardsApi })

    const archived = await screen.findByRole('list', { name: 'Archives' })
    expect(
      within(
        within(archived).getByRole('listitem', { name: 'Shared' })
      ).queryByRole('button', { name: 'Unarchive' })
    ).toBeNull()
    fireEvent.click(
      within(
        within(archived).getByRole('listitem', { name: 'Old plans' })
      ).getByRole('button', { name: 'Unarchive' })
    )

    await waitFor(() => {
      expect(boardNames(archived)).toEqual(['Shared'])
    })
    expect(boardsApi.setBoardArchived).toHaveBeenCalledWith(old.id, false)
    fireEvent.click(
      within(
        await screen.findByRole('status', {
          name: '“Old plans” is back in Boards'
        })
      ).getByRole('button', { name: 'Open' })
    )
    expect(router.state.location.pathname).toBe(`/boards/${old.id}`)
  })

  it('lists every board together, the personal ones first, each saying where it belongs', async () => {
    const personal = aProject({ name: 'Personal', personal: true })
    const acme = aProject({ name: 'Acme', managed: true })
    const marketing = aProject({ name: 'Marketing' })
    renderRoute('/', {
      boardsApi: fakeBoardsApi([
        aBoard({ name: 'Ops', keyPrefix: 'OPS', project: acme }),
        aBoard({ name: 'Launch', keyPrefix: 'LAU', project: marketing }),
        aBoard({ name: 'Notes', keyPrefix: 'NOT', project: personal }),
        aBoard({
          name: 'Inbox',
          keyPrefix: 'INB',
          inbox: true,
          project: personal
        })
      ]),
      lang: 'fr'
    })

    const list = await screen.findByRole('list', { name: 'Tous les tableaux' })
    expect(boardNames(list)).toEqual([
      'Boîte de réception',
      'Notes',
      'Launch',
      'Ops'
    ])
    const card = (name: string) =>
      within(screen.getByRole('listitem', { name }))
    expect(card('Boîte de réception').getByText('Par défaut')).toBeVisible()
    expect(card('Notes').getByText('Personnel')).toBeVisible()
    expect(card('Launch').getByText('Marketing')).toBeVisible()
    expect(card('Ops').getByText('Acme')).toBeVisible()
    expect(within(list).queryByText('Espace')).toBeNull()
  })

  it('names a space under a board named as its project, and nothing else', async () => {
    renderRoute('/', {
      boardsApi: fakeBoardsApi([
        aBoard({
          name: 'Acme',
          keyPrefix: 'ACM',
          project: aProject({ name: 'Acme', managed: true })
        }),
        aBoard({
          name: 'Marketing',
          keyPrefix: 'MKT',
          project: aProject({ name: 'Marketing' })
        })
      ]),
      lang: 'fr'
    })

    const acme = await screen.findByRole('listitem', { name: 'Acme' })
    expect(within(acme).getByText('Espace')).toBeVisible()
    expect(within(acme).getAllByText('Acme')).toHaveLength(1)
    const marketing = screen.getByRole('listitem', { name: 'Marketing' })
    expect(within(marketing).getAllByText('Marketing')).toHaveLength(1)
  })

  it('shows the members of each board, and its space', async () => {
    const person = (name: string) => ({
      userId: name,
      email: `${name.toLowerCase()}@example.com`,
      name
    })
    renderRoute('/', {
      boardsApi: fakeBoardsApi([
        aBoard({
          name: 'Ops',
          keyPrefix: 'OPS',
          project: aProject({ name: 'Acme', managed: true }),
          members: ['Alice', 'Bob', 'Carol', 'Dave', 'Erin'].map(person)
        }),
        aBoard({
          name: 'Launch',
          keyPrefix: 'LAU',
          project: aProject({ name: 'Marketing' }),
          members: [person('Alice')]
        })
      ])
    })

    const ops = within(await screen.findByRole('listitem', { name: 'Ops' }))
    const launch = within(screen.getByRole('listitem', { name: 'Launch' }))
    expect(ops.getByText('Acme')).toBeVisible()
    // Three people, then the others counted, as in Twake Drive's list.
    const opsPeople = ops.getByRole('img', { name: '5 members' })
    expect(opsPeople).toHaveTextContent(/\+2$/)
    fireEvent.mouseOver(opsPeople)
    expect(await screen.findByRole('tooltip')).toHaveTextContent('5 members')
    expect(launch.getByText('Marketing')).toBeVisible()
    expect(launch.getByRole('img', { name: '1 member' })).toBeVisible()
  })

  it('offers to create the first board', async () => {
    renderRoute('/', { boardsApi: fakeBoardsApi() })

    const empty = await findEmptyState('Create your first board')
    expect(empty).toHaveTextContent(
      'Organize tasks and collaborate with your team in one place.'
    )
    fireEvent.click(
      within(empty).getByRole('button', { name: 'Create a board' })
    )

    expect(await screen.findByRole('dialog')).toBeInTheDocument()
  })

  it('shows placeholders while the boards load', async () => {
    const boardsApi = fakeBoardsApi()
    boardsApi.listBoards.mockReturnValue(new Promise(() => undefined))
    renderRoute('/', { boardsApi })

    expect(
      await screen.findByRole('progressbar', { name: 'Loading' })
    ).toBeInTheDocument()
  })

  it('shows the open tasks, the progress and the late tasks of each board', async () => {
    const me = { userId: 'me', email: 'me@example.com', name: 'Me' }
    const design = aBoard({
      name: 'Design',
      keyPrefix: 'DES',
      endDate: '2999-12-31'
    })
    design.tasks = [
      aTask(null, {
        key: 'DES-1',
        title: 'Logo',
        dueDate: '2020-01-01',
        assignees: [me]
      }),
      aTask(null, { key: 'DES-2', title: 'Poster', dueDate: '2999-01-01' }),
      aTask(null, {
        key: 'DES-3',
        title: 'Flyer',
        dueDate: '2020-01-01',
        completedAt: '2026-10-01T00:00:00Z'
      })
    ]
    const ops = aBoard({
      name: 'Ops',
      keyPrefix: 'OPS',
      project: aProject({ managed: true })
    })
    const launch = aBoard({ name: 'Launch', keyPrefix: 'LAU' })
    launch.tasks = [aTask(null, { key: 'LAU-1', title: 'Teaser' })]
    renderRoute('/', { boardsApi: fakeBoardsApi([design, ops, launch]) })

    const designCard = within(
      await screen.findByRole('listitem', { name: 'Design' })
    )
    const opsCard = within(screen.getByRole('listitem', { name: 'Ops' }))
    const launchCard = within(screen.getByRole('listitem', { name: 'Launch' }))

    // The key prefix shows on the tasks, not on the card.
    expect(designCard.queryByText(/DES/)).toBeNull()
    expect(designCard.getByText('2 open')).toBeVisible()
    expect(designCard.getByText('1 for you')).toBeVisible()
    expect(designCard.getByText('1 late')).toBeVisible()
    expect(
      designCard.getByRole('progressbar', { name: '1 of 3 tasks done' })
    ).toHaveAttribute('aria-valuenow', '33')
    expect(opsCard.getByText('No open tasks')).toBeVisible()
    expect(opsCard.queryByText(/late|for you|done/)).toBeNull()
    // No tasks at all: no progress to show.
    expect(opsCard.queryByRole('progressbar')).toBeNull()
    // The bar shows only with an end date; without one, the count stays.
    expect(launchCard.getByText('1 open')).toBeVisible()
    expect(launchCard.getByText('0 of 1 task done')).toBeVisible()
    expect(launchCard.queryByText(/for you/)).toBeNull()
    expect(launchCard.queryByRole('progressbar')).toBeNull()
  })

  it('moves a starred board to Favorites, above All boards, until it is unstarred', async () => {
    const project = aProject({ name: 'Product' })
    const boardsApi = fakeBoardsApi([
      aBoard({ name: 'Design', project }),
      aBoard({ name: 'Front UI', keyPrefix: 'FUI', project })
    ])
    renderRoute('/', { boardsApi })

    expect(
      await screen.findByRole('list', { name: 'All boards' })
    ).toBeInTheDocument()
    const main = within(screen.getByRole('main'))
    expect(main.queryByRole('list', { name: 'Favorites' })).toBeNull()

    const star = screen.getByRole('button', {
      name: 'Add Front UI to favorites'
    })
    star.focus()
    fireEvent.click(star)
    const unstar = await screen.findByRole('button', {
      name: 'Remove Front UI from favorites'
    })

    // The star takes the focus back in the list the board moved to.
    expect(unstar).toHaveFocus()
    expect(
      main
        .getAllByRole('heading', { level: 2 })
        .map(heading => heading.textContent)
    ).toEqual(['Favorites', 'All boards'])
    expect(boardNames(main.getByRole('list', { name: 'Favorites' }))).toEqual([
      'Front UI'
    ])
    const all = screen.getByRole('list', { name: 'All boards' })
    expect(within(all).getAllByRole('listitem')[0]).toHaveTextContent(
      /^Create a board/
    )
    expect(boardNames(all)).toEqual(['Design'])

    fireEvent.click(unstar)
    expect(
      await screen.findByRole('button', { name: 'Add Front UI to favorites' })
    ).toBeInTheDocument()
    expect(main.queryByRole('list', { name: 'Favorites' })).toBeNull()
    expect(
      boardNames(screen.getByRole('list', { name: 'All boards' }))
    ).toEqual(['Design', 'Front UI'])
  })

  it('shows the whole name of a board when hovered', async () => {
    const name = 'ux-audit-6 Website relaunch, content and design'
    renderRoute('/', { boardsApi: fakeBoardsApi([aBoard({ name })]) })

    fireEvent.mouseOver(await screen.findByRole('link', { name }))

    expect(await screen.findByRole('tooltip')).toHaveTextContent(name)
  })

  it('marks a board shared with the person until they open it', async () => {
    const design = aBoard({ name: 'Design' })
    const boardsApi = fakeBoardsApi([design])
    boardsApi.shares.set(design.id, {
      sharedBy: { name: 'Alice Martin', email: 'alice@example.com' },
      joinedAt: new Date(Date.now() - 60_000).toISOString()
    })
    const { router } = renderRoute('/', { boardsApi })

    const card = await screen.findByRole('listitem', { name: 'Design' })
    expect(within(card).getByText('New')).toBeVisible()
    expect(card).toHaveTextContent('Shared by Alice Martin')
    expect(card).not.toHaveTextContent('No open tasks')

    fireEvent.click(within(card).getByRole('link', { name: 'Design' }))
    await screen.findByRole('heading', { level: 1, name: 'Design' })
    await router.navigate('/')

    const seen = await screen.findByRole('listitem', { name: 'Design' })
    expect(seen).toHaveTextContent('No open tasks')
    expect(within(seen).queryByText('New')).not.toBeInTheDocument()
  })

  it('stops marking a shared board a week after the person joined', async () => {
    const design = aBoard({ name: 'Design' })
    const boardsApi = fakeBoardsApi([design])
    boardsApi.shares.set(design.id, {
      sharedBy: { name: null, email: 'alice@example.com' },
      joinedAt: new Date(Date.now() - 8 * 24 * 3600_000).toISOString()
    })
    renderRoute('/', { boardsApi })

    const card = await screen.findByRole('listitem', { name: 'Design' })

    expect(card).toHaveTextContent('No open tasks')
    expect(within(card).queryByText('New')).not.toBeInTheDocument()
  })

  it('names the inviter by email when they have no name', async () => {
    const design = aBoard({ name: 'Design' })
    const boardsApi = fakeBoardsApi([design])
    boardsApi.shares.set(design.id, {
      sharedBy: { name: null, email: 'alice@example.com' },
      joinedAt: new Date().toISOString()
    })
    renderRoute('/', { boardsApi })

    expect(
      await screen.findByRole('listitem', { name: 'Design' })
    ).toHaveTextContent('Shared by alice@example.com')
  })

  it('opens a board from the list', async () => {
    const design = aBoard({ name: 'Design' })
    const { router } = renderRoute('/', {
      boardsApi: fakeBoardsApi([design])
    })

    fireEvent.click(await screen.findByRole('link', { name: 'Design' }))

    expect(router.state.location.pathname).toBe(`/boards/${design.id}`)
    const title = await waitFor(() =>
      within(screen.getByRole('heading', { level: 1 })).getByRole('button', {
        name: 'Design'
      })
    )
    expect(title).not.toHaveFocus()
  })

  it('creates a board and opens it', async () => {
    const boardsApi = fakeBoardsApi()
    const { router } = renderRoute('/', { boardsApi })

    fireEvent.click(
      await screen.findByRole('button', { name: /^Create a board/ })
    )
    const dialog = screen.getByRole('dialog', { name: 'New board' })
    const name = within(dialog).getByRole('textbox', { name: 'Board name' })
    expect(name).toHaveFocus()
    fireEvent.change(name, { target: { value: 'Design' } })
    fireEvent.change(
      within(dialog).getByRole('textbox', { name: 'Task prefix' }),
      { target: { value: 'des' } }
    )
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Create board' })
    )

    await waitFor(() => {
      expect(
        within(screen.getByRole('heading', { level: 1 })).getByRole('button', {
          name: 'Design'
        })
      ).toHaveFocus()
    })
    expect(boardsApi.createBoard).toHaveBeenCalledWith({
      name: 'Design',
      keyPrefix: 'DES',
      language: 'en',
      preset: 'kanban'
    })
    expect(router.state.location.pathname).toMatch(/^\/boards\//)
  })

  it('creates a board with an icon from a preset, the board templates after the presets', async () => {
    const boardsApi = fakeBoardsApi([
      aBoard({ name: 'Event', keyPrefix: 'EVT', boardTemplate: true })
    ])
    renderRoute('/', { boardsApi })

    fireEvent.click(
      await screen.findByRole('button', { name: /^Create a board/ })
    )
    const dialog = within(screen.getByRole('dialog', { name: 'New board' }))
    expect(
      dialog.getByText('A space to group the tasks of a project or a team.')
    ).toBeVisible()
    const start = dialog.getByRole('combobox', { name: 'Starting point' })
    await waitFor(() => {
      expect(
        within(start)
          .getAllByRole('option')
          .map(option => option.textContent)
      ).toEqual(['Empty', 'Kanban', 'Sprint', 'Launch', 'Event'])
    })
    expect(start).toHaveValue('kanban')
    expect(dialog.getByText('To do, In progress, Done.')).toBeVisible()
    fireEvent.change(start, { target: { value: 'sprint' } })
    expect(
      dialog.getByText('Backlog, To do, In progress, Review, Done.')
    ).toBeVisible()

    fireEvent.click(dialog.getByRole('button', { name: 'Choose an icon' }))
    fireEvent.change(await screen.findByLabelText('Search emoji'), {
      target: { value: 'rocket' }
    })
    fireEvent.click(
      within(await screen.findByRole('group', { name: 'Emoji' })).getByRole(
        'button',
        { name: 'rocket' }
      )
    )
    expect(
      await dialog.findByRole('button', { name: 'Icon 🚀, change it' })
    ).toBeInTheDocument()
    fireEvent.change(dialog.getByRole('textbox', { name: 'Board name' }), {
      target: { value: 'Sprint 12' }
    })
    fireEvent.click(dialog.getByRole('button', { name: 'Create board' }))

    await waitFor(() => {
      expect(boardsApi.createBoard).toHaveBeenCalledWith({
        name: 'Sprint 12',
        keyPrefix: 'SPR',
        language: 'en',
        icon: '🚀',
        preset: 'sprint'
      })
    })
  })

  it('shows the icon of a board on its card in place of its initials', async () => {
    renderRoute('/', {
      boardsApi: fakeBoardsApi([
        aBoard({ name: 'Launch', icon: '🚀' }),
        aBoard({ name: 'Design', keyPrefix: 'DSG' })
      ])
    })

    await screen.findByRole('link', { name: 'Launch' })
    expect(
      screen.getAllByTestId('board-icon').map(icon => icon.textContent)
    ).toEqual(expect.arrayContaining(['🚀', 'D']))
  })

  it('closes the new board dialog on Cancel', async () => {
    const boardsApi = fakeBoardsApi()
    renderRoute('/', { boardsApi })

    fireEvent.click(
      await screen.findByRole('button', { name: /^Create a board/ })
    )
    const dialog = screen.getByRole('dialog', { name: 'New board' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBe(null)
    })
    expect(boardsApi.createBoard).not.toHaveBeenCalled()
  })

  it('creates a board in the language of the interface', async () => {
    const boardsApi = fakeBoardsApi()
    renderRoute('/', { boardsApi, lang: 'fr' })

    fireEvent.click(
      await screen.findByRole('button', { name: 'Créer un tableau' })
    )
    const dialog = screen.getByRole('dialog', { name: 'Nouveau tableau' })
    fireEvent.change(
      within(dialog).getByRole('textbox', { name: 'Nom du tableau' }),
      { target: { value: 'Équipe' } }
    )
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Créer le tableau' })
    )

    await waitFor(() => {
      expect(boardsApi.createBoard).toHaveBeenCalledWith({
        name: 'Équipe',
        keyPrefix: 'EQU',
        language: 'fr',
        preset: 'kanban'
      })
    })
  })

  it('names the Inbox in the language of the interface', async () => {
    const inbox = aBoard({
      name: 'Inbox',
      keyPrefix: 'INB',
      inbox: true,
      project: aProject({ personal: true })
    })
    const { router } = renderRoute('/', {
      boardsApi: fakeBoardsApi([inbox, aBoard({ name: 'Design' })]),
      lang: 'fr'
    })

    expect(
      boardNames(await screen.findByRole('list', { name: 'Tous les tableaux' }))
    ).toEqual(['Boîte de réception', 'Design'])
    expect(
      screen.getByRole('link', { name: 'Boîte de réception', current: false })
    ).toHaveAttribute('href', `/boards/${inbox.id}`)

    await router.navigate(`/boards/${inbox.id}`)
    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: 'Boîte de réception'
      })
    ).toBeInTheDocument()
    await waitFor(() => {
      expect(document.title).toMatch(/^Boîte de réception - /)
    })
  })

  it('suggests a key prefix from the name until one is typed', async () => {
    const boardsApi = fakeBoardsApi()
    renderRoute('/', { boardsApi })

    fireEvent.click(
      await screen.findByRole('button', { name: /^Create a board/ })
    )
    const dialog = screen.getByRole('dialog', { name: 'New board' })
    const prefix = within(dialog).getByRole('textbox', { name: 'Task prefix' })
    fireEvent.change(
      within(dialog).getByRole('textbox', { name: 'Board name' }),
      {
        target: { value: 'Équipe marketing' }
      }
    )
    expect(prefix).toHaveValue('EQU')

    fireEvent.change(prefix, { target: { value: 'mkt' } })
    fireEvent.change(
      within(dialog).getByRole('textbox', { name: 'Board name' }),
      {
        target: { value: 'Marketing' }
      }
    )
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Create board' })
    )

    await waitFor(() => {
      expect(boardsApi.createBoard).toHaveBeenCalledWith({
        name: 'Marketing',
        keyPrefix: 'MKT',
        language: 'en',
        preset: 'kanban'
      })
    })
  })

  it('says when the key prefix is taken', async () => {
    const boardsApi = fakeBoardsApi([aBoard({ keyPrefix: 'DES' })])
    renderRoute('/', { boardsApi })

    fireEvent.click(
      await screen.findByRole('button', { name: /^Create a board/ })
    )
    const dialog = screen.getByRole('dialog', { name: 'New board' })
    fireEvent.change(
      within(dialog).getByRole('textbox', { name: 'Board name' }),
      {
        target: { value: 'Desk' }
      }
    )
    fireEvent.change(
      within(dialog).getByRole('textbox', { name: 'Task prefix' }),
      { target: { value: 'DES' } }
    )
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Create board' })
    )

    expect(
      await within(dialog).findByText('Another board already uses DES.')
    ).toBeInTheDocument()

    fireEvent.change(
      within(dialog).getByRole('textbox', { name: 'Task prefix' }),
      { target: { value: 'DSK' } }
    )

    expect(within(dialog).queryByText(/already uses/)).not.toBeInTheDocument()
  })

  it('offers a free key prefix in place of a typed one that is taken', async () => {
    const boardsApi = fakeBoardsApi([aBoard({ keyPrefix: 'DES' })])
    renderRoute('/', { boardsApi })

    fireEvent.click(
      await screen.findByRole('button', { name: /^Create a board/ })
    )
    const dialog = screen.getByRole('dialog', { name: 'New board' })
    const prefix = within(dialog).getByRole('textbox', { name: 'Task prefix' })
    fireEvent.change(
      within(dialog).getByRole('textbox', { name: 'Board name' }),
      {
        target: { value: 'Desk' }
      }
    )
    fireEvent.change(prefix, { target: { value: 'des' } })

    expect(
      await within(dialog).findByText('Another board already uses DES.')
    ).toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Use DES2' }))
    expect(prefix).toHaveValue('DES2')
    expect(within(dialog).queryByText(/already uses/)).not.toBeInTheDocument()
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Create board' })
    )

    await waitFor(() => {
      expect(boardsApi.createBoard).toHaveBeenCalledWith({
        name: 'Desk',
        keyPrefix: 'DES2',
        language: 'en',
        preset: 'kanban'
      })
    })
  })

  it('swaps a key prefix made from the name for a free one', async () => {
    const boardsApi = fakeBoardsApi([
      aBoard({ keyPrefix: 'DES' }),
      aBoard({ keyPrefix: 'DES2' })
    ])
    renderRoute('/', { boardsApi })

    fireEvent.click(
      await screen.findByRole('button', { name: /^Create a board/ })
    )
    const dialog = screen.getByRole('dialog', { name: 'New board' })
    fireEvent.change(
      within(dialog).getByRole('textbox', { name: 'Board name' }),
      {
        target: { value: 'Design' }
      }
    )

    expect(
      await within(dialog).findByText(
        'DES is already used, so the board takes DES3.'
      )
    ).toBeInTheDocument()
    expect(
      within(dialog).getByRole('textbox', { name: 'Task prefix' })
    ).toHaveValue('DES3')
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Create board' })
    )

    await waitFor(() => {
      expect(boardsApi.createBoard).toHaveBeenCalledWith({
        name: 'Design',
        keyPrefix: 'DES3',
        language: 'en',
        preset: 'kanban'
      })
    })
  })

  it('keeps Create disabled until the name has a character', async () => {
    renderRoute('/')

    fireEvent.click(
      await screen.findByRole('button', { name: /^Create a board/ })
    )
    const dialog = screen.getByRole('dialog', { name: 'New board' })
    fireEvent.change(
      within(dialog).getByRole('textbox', { name: 'Board name' }),
      {
        target: { value: '   ' }
      }
    )

    expect(
      within(dialog).getByRole('button', { name: 'Create board' })
    ).toBeDisabled()
  })

  it('renames a board from the menu of its card', async () => {
    const board = aBoard({ name: 'Design' })
    const boardsApi = fakeBoardsApi([board])
    renderRoute('/', { boardsApi })

    fireEvent.click(
      await screen.findByRole('button', { name: 'Options for Design' })
    )
    fireEvent.click(
      await screen.findByRole('menuitem', { name: 'Rename board' })
    )
    const dialog = within(await screen.findByRole('dialog'))
    fireEvent.change(dialog.getByLabelText(/Board name/), {
      target: { value: 'Brand' }
    })
    fireEvent.click(dialog.getByRole('button', { name: 'Rename' }))

    expect(
      await screen.findByRole('link', { name: 'Brand' })
    ).toBeInTheDocument()
  })

  it('gives a board one does not run a star and no menu', async () => {
    renderRoute('/', {
      boardsApi: fakeBoardsApi([aBoard({ name: 'Design', role: 'editor' })])
    })

    expect(
      await screen.findByRole('button', { name: 'Add Design to favorites' })
    ).toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'Options for Design' })
    ).toBeNull()
  })
})
