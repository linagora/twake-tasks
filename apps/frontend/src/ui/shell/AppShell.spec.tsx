import type { TwakeBarProps } from '@linagora/twake-bar'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import type { ReactElement, ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { aBoard, aNotification, fakeBoardsApi } from '@/testing/fakeBoardsApi'
import { fakeSession, fakeUser } from '@/testing/fakeSession'
import { phoneScreen } from '@/testing/phoneScreen'
import { renderRoute } from '@/testing/renderWithProviders'

const createSdk = vi.hoisted(() => vi.fn(() => ({ status: 'ready' })))
vi.mock('@linagora/twake-sdk', () => ({ createSdk }))

// The bar is tested in its own package: only its wiring matters here
vi.mock('@linagora/twake-bar', () => ({
  SdkProvider: ({ children }: { children: ReactNode }): ReactNode => children,
  TwakeBar: ({ app, slots, onLogOut }: TwakeBarProps): ReactElement => (
    <header role="banner">
      {app.name}
      {slots?.search}
      {slots?.right}
      <button onClick={onLogOut}>Log out</button>
    </header>
  )
}))

describe('AppShell', () => {
  beforeEach(() => {
    createSdk.mockClear()
  })

  it.each(['/', '/boards/board-1'])(
    'shows the platform bar with the search, the quick add in the sidebar, and signs out from it on %s',
    async path => {
      const session = fakeSession(() => Promise.resolve(fakeUser('id-token')))
      const board = { ...aBoard(), id: 'board-1' }
      renderRoute(path, { session, boardsApi: fakeBoardsApi([board]) })

      const bar = within(await screen.findByRole('banner'))
      expect(bar.getByText('Twake Project')).toBeInTheDocument()
      expect(bar.getByRole('combobox', { name: 'Search' })).toBeInTheDocument()
      expect(bar.queryByRole('button', { name: 'Create task' })).toBe(null)
      expect(
        within(screen.getByRole('complementary')).getByRole('button', {
          name: 'Create task'
        })
      ).toBeInTheDocument()
      expect(createSdk).toHaveBeenCalledWith({
        platformURL: 'https://alice.twake.test',
        idToken: 'id-token'
      })
      fireEvent.click(bar.getByRole('button', { name: 'Log out' }))

      expect(session.signOut).toHaveBeenCalled()
    }
  )

  it.each(['/', '/boards/board-1'])(
    'keeps its own header, with the account menu, when the SSO did not name the platform, on %s',
    async path => {
      const session = fakeSession()
      const board = { ...aBoard(), id: 'board-1' }
      renderRoute(path, { session, boardsApi: fakeBoardsApi([board]) })

      const header = within(await screen.findByRole('banner'))
      fireEvent.click(header.getByRole('button', { name: 'Alice Martin' }))
      fireEvent.click(await screen.findByRole('menuitem', { name: 'Sign out' }))

      expect(session.signOut).toHaveBeenCalled()
      expect(createSdk).not.toHaveBeenCalled()
    }
  )

  it.each(['/', '/boards/board-1'])(
    'starts %s with a link that skips to the content without changing the address',
    async path => {
      const board = { ...aBoard(), id: 'board-1' }
      const { router } = renderRoute(path, {
        boardsApi: fakeBoardsApi([board])
      })

      const skip = await screen.findByRole('link', { name: 'Skip to content' })
      expect(document.body.querySelector('a[href], button, input')).toBe(skip)
      fireEvent.click(skip)

      expect(document.activeElement).toBe(document.getElementById('content'))
      expect(router.state.location.pathname).toBe(path)
      expect(router.state.location.hash).toBe('')
    }
  )

  it('shows the name and picture the person chose in Twake Workplace', async () => {
    const boardsApi = fakeBoardsApi()
    boardsApi.settings.mockResolvedValue({
      language: null,
      timezone: null,
      theme: 'auto',
      avatar: 'https://avatars.test/alice.png',
      name: 'Alice M.'
    })
    renderRoute('/', { boardsApi })

    const account = await within(await screen.findByRole('banner')).findByRole(
      'button',
      { name: 'Alice M.' }
    )

    expect(account.querySelector('img')).toHaveAttribute(
      'src',
      'https://avatars.test/alice.png'
    )
  })

  it('moves focus into the account menu so Escape closes it', async () => {
    renderRoute('/', { boardsApi: fakeBoardsApi() })

    fireEvent.click(
      within(await screen.findByRole('banner')).getByRole('button', {
        name: 'Alice Martin'
      })
    )
    const first = await screen.findByRole('menuitem', {
      name: 'Keyboard shortcuts'
    })
    await waitFor(() => {
      expect(first).toHaveFocus()
    })
    fireEvent.keyDown(first, { key: 'Escape' })

    await waitFor(() => {
      expect(screen.queryByRole('menu')).toBeNull()
    })
  })

  it('opens the keyboard shortcuts from the account menu', async () => {
    renderRoute('/', { boardsApi: fakeBoardsApi() })

    fireEvent.click(
      within(await screen.findByRole('banner')).getByRole('button', {
        name: 'Alice Martin'
      })
    )
    const item = await screen.findByRole('menuitem', {
      name: 'Keyboard shortcuts'
    })
    expect(item).toHaveTextContent('?')
    expect(item).toHaveAttribute('aria-keyshortcuts', '?')
    fireEvent.click(item)

    const help = await screen.findByRole('dialog', {
      name: 'Keyboard shortcuts'
    })
    expect(help).toHaveTextContent(
      'Shortcuts work when you are not typing in a field.'
    )
    await waitFor(() => {
      expect(screen.queryByRole('menu')).toBeNull()
    })
  })

  it('closes the account menu when ? opens the keyboard shortcuts', async () => {
    renderRoute('/', { boardsApi: fakeBoardsApi() })

    fireEvent.click(
      within(await screen.findByRole('banner')).getByRole('button', {
        name: 'Alice Martin'
      })
    )
    fireEvent.keyDown(await screen.findByRole('menu'), { key: '?' })

    expect(
      await screen.findByRole('dialog', { name: 'Keyboard shortcuts' })
    ).toHaveAccessibleDescription(
      'Shortcuts work when you are not typing in a field.'
    )
    await waitFor(() => {
      expect(screen.queryByRole('menu')).toBeNull()
    })
  })

  it('keeps only menu items in the account menu', async () => {
    renderRoute('/', { boardsApi: fakeBoardsApi() })

    fireEvent.click(
      within(await screen.findByRole('banner')).getByRole('button', {
        name: 'Alice Martin'
      })
    )
    const menu = await screen.findByRole('menu')

    expect([...menu.children].map(child => child.getAttribute('role'))).toEqual(
      ['menuitem', 'menuitemcheckbox', 'separator', 'menuitem']
    )
    expect(screen.getByText('alice@example.com')).toBeVisible()
  })

  it('turns high contrast on and off from the account menu, which stays open', async () => {
    renderRoute('/', { boardsApi: fakeBoardsApi() })

    fireEvent.click(
      within(await screen.findByRole('banner')).getByRole('button', {
        name: 'Alice Martin'
      })
    )
    const item = await screen.findByRole('menuitemcheckbox', {
      name: 'High contrast'
    })
    expect(item).toHaveAttribute('aria-checked', 'false')
    fireEvent.click(item)

    expect(item).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByRole('menu')).toBeInTheDocument()
    expect(document.documentElement).toHaveAttribute('data-contrast', 'high')
    expect(localStorage.getItem('twake-tasks:contrast')).toBe('high')

    fireEvent.click(item)

    expect(item).toHaveAttribute('aria-checked', 'false')
    expect(document.documentElement).not.toHaveAttribute('data-contrast')
    expect(localStorage.getItem('twake-tasks:contrast')).toBe('standard')
  })

  it('closes the account menu when the page changes', async () => {
    renderRoute('/', { boardsApi: fakeBoardsApi() })
    fireEvent.click(
      within(await screen.findByRole('banner')).getByRole('button', {
        name: 'Alice Martin'
      })
    )
    await screen.findByRole('menu')

    fireEvent.keyDown(document.body, { key: 'g' })
    fireEvent.keyDown(document.body, { key: 't' })

    expect(await screen.findByRole('heading', { name: 'Today' })).toBeVisible()
    await waitFor(() => {
      expect(screen.queryByRole('menu')).toBeNull()
    })
  })

  it('links the app name to the boards', async () => {
    renderRoute('/boards/board-1', { boardsApi: fakeBoardsApi() })

    expect(
      within(await screen.findByRole('banner')).getByRole('link', {
        name: 'Twake Project'
      })
    ).toHaveAttribute('href', '/')
  })

  it('offers a search box in the header', async () => {
    renderRoute('/', { boardsApi: fakeBoardsApi() })

    expect(
      within(await screen.findByRole('banner')).getByRole('combobox', {
        name: 'Search'
      })
    ).toBeInTheDocument()
  })

  it('lists the views in the sidebar and marks the current one', async () => {
    renderRoute('/upcoming')

    const nav = within(await screen.findByRole('list', { name: 'Main menu' }))
    expect(
      nav.getAllByRole('link').map(link => link.getAttribute('href'))
    ).toEqual([
      '/',
      '/today',
      '/upcoming',
      '/mine',
      '/filters',
      '/notifications'
    ])
    expect(
      ['Archived boards', 'Settings', 'Bin'].map(name =>
        within(screen.getByRole('list', { name }))
          .getAllByRole('link')
          .map(link => link.getAttribute('href'))
      )
    ).toEqual([['/archives'], ['/settings'], ['/bin']])
    expect(nav.getAllByRole('link').map(link => link.textContent)).toEqual([
      'All boards',
      'Today',
      'Future',
      'My tasks',
      'Filters',
      'Notifications'
    ])
    expect(nav.getByRole('link', { name: 'Future' })).toHaveAttribute(
      'aria-current',
      'page'
    )
    expect(nav.getByRole('link', { name: 'All boards' })).not.toHaveAttribute(
      'aria-current'
    )
  })

  it('lights Archives, not Boards, on an archived board', async () => {
    const old = aBoard({ name: 'Old plans', archived: true })
    renderRoute(`/boards/${old.id}`, { boardsApi: fakeBoardsApi([old]) })

    const archives = within(
      await screen.findByRole('list', { name: 'Archived boards' })
    ).getByRole('link', { name: 'Archives' })
    await waitFor(() => {
      expect(archives).toHaveAttribute('aria-current', 'page')
    })
    expect(
      within(screen.getByRole('list', { name: 'Main menu' })).getByRole(
        'link',
        { name: 'All boards' }
      )
    ).not.toHaveAttribute('aria-current')
  })

  it('lists the favourite boards in the sidebar', async () => {
    const boardsApi = fakeBoardsApi([
      { ...aBoard(), id: 'board-1', name: 'Design' },
      { ...aBoard(), id: 'board-2', name: 'Launch' }
    ])
    await boardsApi.setFavorite('board-2', true)
    renderRoute('/today', { boardsApi })

    const favourites = within(
      await screen.findByRole('list', { name: 'Favorites' })
    )
    expect(
      await favourites.findByRole('link', { name: 'Launch' })
    ).toHaveAttribute('href', '/boards/board-2')
    expect(favourites.queryByRole('link', { name: 'Design' })).toBeNull()
  })

  it('lists the last five boards opened in the sidebar, the latest first', async () => {
    const boards = ['A', 'B', 'C', 'D', 'E', 'F'].map(name => ({
      ...aBoard({ name, keyPrefix: name.repeat(3) }),
      id: `board-${name}`
    }))
    const { router } = renderRoute('/today', {
      boardsApi: fakeBoardsApi(boards)
    })
    expect(screen.queryByRole('list', { name: 'Recent' })).toBeNull()

    for (const name of ['A', 'B', 'C', 'D', 'E', 'F', 'B']) {
      await act(() => router.navigate(`/boards/board-${name}`))
      await screen.findByRole('heading', { level: 1, name })
    }

    const recent = within(await screen.findByRole('list', { name: 'Recent' }))
    expect(
      recent.getAllByRole('link').map(link => link.getAttribute('href'))
    ).toEqual([
      '/boards/board-B',
      '/boards/board-F',
      '/boards/board-E',
      '/boards/board-D',
      '/boards/board-C'
    ])
  })

  it('lights a board under Boards, or Boards while folded, but for one opened from its favourite', async () => {
    const boardsApi = fakeBoardsApi([
      { ...aBoard(), id: 'board-2', name: 'Launch' }
    ])
    await boardsApi.setFavorite('board-2', true)
    renderRoute('/boards/board-2', { boardsApi })

    const nav = within(await screen.findByRole('list', { name: 'Main menu' }))
    const favourites = within(
      await screen.findByRole('list', { name: 'Favorites' })
    )
    const favourite = await favourites.findByRole('link', { name: 'Launch' })
    const boards = nav.getByRole('link', { name: 'All boards' })
    expect(boards).toHaveAttribute('aria-current', 'page')
    fireEvent.click(nav.getByRole('button', { name: 'Unfold boards' }))
    const listed = await nav.findByRole('link', { name: 'Launch' })
    expect(listed).toHaveAttribute('aria-current', 'page')
    expect(boards).not.toHaveAttribute('aria-current')
    expect(favourite).not.toHaveAttribute('aria-current')

    fireEvent.click(favourite)
    await waitFor(() => {
      expect(favourite).toHaveAttribute('aria-current', 'page')
    })
    expect(listed).not.toHaveAttribute('aria-current')

    fireEvent.click(nav.getByRole('link', { name: 'Today' }))
    await waitFor(() => {
      expect(favourite).not.toHaveAttribute('aria-current')
    })
  })

  it.each(['/', '/today'])(
    'lights a favourite opened from %s, not Boards',
    async path => {
      const boardsApi = fakeBoardsApi([
        { ...aBoard(), id: 'board-2', name: 'Launch' }
      ])
      await boardsApi.setFavorite('board-2', true)
      renderRoute(path, { boardsApi })

      // The sidebar's, not the Favorites of the boards page.
      const favourite = await within(
        await within(await screen.findByRole('complementary')).findByRole(
          'list',
          { name: 'Favorites' }
        )
      ).findByRole('link', { name: 'Launch' })
      fireEvent.click(favourite)

      await waitFor(() => {
        expect(favourite).toHaveAttribute('aria-current', 'page')
      })
      expect(
        within(screen.getByRole('list', { name: 'Main menu' })).getByRole(
          'link',
          { name: 'All boards' }
        )
      ).not.toHaveAttribute('aria-current')
    }
  )

  it('does not light a favourite opened in a new tab once its board opens from Boards', async () => {
    const boardsApi = fakeBoardsApi([
      { ...aBoard(), id: 'board-2', name: 'Launch' }
    ])
    await boardsApi.setFavorite('board-2', true)
    renderRoute('/', { boardsApi })

    const nav = within(await screen.findByRole('list', { name: 'Main menu' }))
    const favourite = await within(
      await within(screen.getByRole('complementary')).findByRole('list', {
        name: 'Favorites'
      })
    ).findByRole('link', { name: 'Launch' })
    fireEvent.click(favourite, { ctrlKey: true })
    fireEvent.click(nav.getByRole('button', { name: 'Unfold boards' }))
    const listed = await nav.findByRole('link', { name: 'Launch' })
    fireEvent.click(listed)

    await waitFor(() => {
      expect(listed).toHaveAttribute('aria-current', 'page')
    })
    expect(favourite).not.toHaveAttribute('aria-current')
  })

  it('lists the active boards under Boards, by name, and marks the current one', async () => {
    const boardsApi = fakeBoardsApi([
      { ...aBoard(), id: 'board-1', name: 'Launch' },
      { ...aBoard(), id: 'board-2', name: 'Design' },
      { ...aBoard(), id: 'board-3', name: 'Old', archived: true }
    ])
    renderRoute('/boards/board-1', { boardsApi })

    const nav = within(await screen.findByRole('list', { name: 'Main menu' }))
    fireEvent.click(nav.getByRole('button', { name: 'Unfold boards' }))
    expect(await nav.findByRole('link', { name: 'Design' })).toBeVisible()
    expect(
      nav.getAllByRole('link').map(link => link.getAttribute('href'))
    ).toEqual([
      '/',
      '/boards/board-2',
      '/boards/board-1',
      '/today',
      '/upcoming',
      '/mine',
      '/filters',
      '/notifications'
    ])
    expect(nav.getByRole('link', { name: 'Launch' })).toHaveAttribute(
      'aria-current',
      'page'
    )
    expect(nav.getByRole('link', { name: 'All boards' })).not.toHaveAttribute(
      'aria-current'
    )
  })

  it.each([
    ['hover', fireEvent.mouseOver],
    [
      'keyboard focus',
      (link: HTMLElement) => {
        fireEvent.keyDown(document.body, { key: 'Tab' })
        act(() => {
          link.focus()
        })
      }
    ]
  ])(
    'shows the whole name of a board the sidebar cuts, on %s',
    async (_, reach) => {
      const name = 'ux-audit-6 Website relaunch, content and design review'
      const boardsApi = fakeBoardsApi([{ ...aBoard(), id: 'board-1', name }])
      renderRoute('/today', { boardsApi })

      const nav = within(await screen.findByRole('list', { name: 'Main menu' }))
      fireEvent.click(nav.getByRole('button', { name: 'Unfold boards' }))
      const link = await nav.findByRole('link', { name })
      const text = within(link).getByText(name)
      Object.defineProperty(text, 'scrollWidth', { value: 400 })
      Object.defineProperty(text, 'clientWidth', { value: 200 })
      reach(link)

      expect(await screen.findByRole('tooltip')).toHaveTextContent(name)
    }
  )

  it('keeps the boards under Boards folded until unfolded, and remembers it', async () => {
    const boardsApi = fakeBoardsApi([{ ...aBoard(), name: 'Design' }])
    const first = renderRoute('/today', { boardsApi })

    const nav = within(await screen.findByRole('list', { name: 'Main menu' }))
    const unfold = await nav.findByRole('button', { name: 'Unfold boards' })
    expect(unfold).toHaveAttribute('aria-expanded', 'false')
    expect(nav.queryByRole('link', { name: 'Design' })).toBe(null)
    fireEvent.click(unfold)
    expect(await nav.findByRole('link', { name: 'Design' })).toBeVisible()

    first.unmount()
    renderRoute('/today', { boardsApi })
    const again = within(await screen.findByRole('list', { name: 'Main menu' }))
    expect(await again.findByRole('link', { name: 'Design' })).toBeVisible()
    fireEvent.click(again.getByRole('button', { name: 'Fold boards' }))
    expect(again.queryByRole('link', { name: 'Design' })).toBe(null)
  })

  it('lists the favourite filters under Filters, lit while open, until folded', async () => {
    const boardsApi = fakeBoardsApi()
    const { id } = await boardsApi.createFilter({
      name: 'Urgent',
      criteria: { priority: [1] }
    })
    await boardsApi.createFilter({ name: 'Everything', criteria: {} })
    await boardsApi.setFilterFavorite(id, true)
    const first = renderRoute(`/filters/${id}`, { boardsApi })

    const nav = within(await screen.findByRole('list', { name: 'Main menu' }))
    const pinned = await nav.findByRole('link', { name: 'Urgent' })
    expect(pinned).toHaveAttribute('href', `/filters/${id}`)
    expect(pinned).toHaveAttribute('aria-current', 'page')
    const filters = nav.getByRole('link', { name: 'Filters' })
    expect(filters).not.toHaveAttribute('aria-current')
    expect(nav.queryByRole('link', { name: 'Everything' })).toBeNull()

    fireEvent.click(nav.getByRole('button', { name: 'Fold filters' }))
    expect(nav.queryByRole('link', { name: 'Urgent' })).toBeNull()
    expect(filters).toHaveAttribute('aria-current', 'page')

    first.unmount()
    renderRoute('/today', { boardsApi })
    const again = within(await screen.findByRole('list', { name: 'Main menu' }))
    fireEvent.click(
      await again.findByRole('button', { name: 'Unfold filters' })
    )
    expect(await again.findByRole('link', { name: 'Urgent' })).toBeVisible()
  })

  it('makes a board from the + beside Boards, then opens it', async () => {
    const boardsApi = fakeBoardsApi()
    renderRoute('/today', { boardsApi })

    const nav = within(await screen.findByRole('list', { name: 'Main menu' }))
    fireEvent.click(nav.getByRole('button', { name: 'Unfold boards' }))
    fireEvent.click(nav.getByRole('button', { name: 'New board' }))
    const dialog = within(await screen.findByRole('dialog'))
    fireEvent.change(dialog.getByLabelText(/^Board name/), {
      target: { value: 'Roadmap' }
    })
    fireEvent.click(dialog.getByRole('button', { name: 'Create board' }))

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })
    expect(boardsApi.createBoard).toHaveBeenCalledWith({
      name: 'Roadmap',
      keyPrefix: 'ROA',
      language: 'en',
      preset: 'kanban'
    })
    await waitFor(() => {
      expect(nav.getByRole('link', { name: 'Roadmap' })).toHaveAttribute(
        'aria-current',
        'page'
      )
    })
  })

  it('counts unread notifications until they are read, not when the page is visited', async () => {
    const boardsApi = fakeBoardsApi()
    boardsApi.notifications.push(aNotification({ reason: 'assigned' }))
    renderRoute('/today', { boardsApi })

    const nav = within(await screen.findByRole('list', { name: 'Main menu' }))
    fireEvent.click(
      await nav.findByRole('link', { name: 'Notifications, 1 unread' })
    )
    const markAll = await screen.findByRole('button', {
      name: 'Mark all as read'
    })
    await act(() => Promise.resolve())
    const active = nav.getByRole('link', { name: 'Notifications, 1 unread' })
    // The count stays readable on its red badge while the link is active.
    expect(within(active).getByText('1')).not.toHaveStyle({
      color: 'var(--twake-palette-primary-main)'
    })

    fireEvent.click(markAll)

    expect(
      await nav.findByRole('link', { name: 'Notifications' })
    ).toBeInTheDocument()
    await waitFor(() => {
      expect(
        screen.queryByRole('button', { name: 'Mark all as read' })
      ).toBeNull()
    })
  })

  describe('on a phone', () => {
    beforeEach(() => {
      phoneScreen()
    })
    afterEach(() => {
      vi.unstubAllGlobals()
    })

    it('keeps the navigation in a menu opened beside the search, closed by the next page', async () => {
      const { router } = renderRoute('/', { boardsApi: fakeBoardsApi() })

      const header = within(await screen.findByRole('banner'))
      expect(screen.queryByRole('complementary')).toBe(null)
      fireEvent.click(header.getByRole('button', { name: 'Main menu' }))
      const menu = within(
        await screen.findByRole('dialog', { name: 'Main menu' })
      )
      expect(menu.getByRole('link', { name: 'Filters' })).toBeInTheDocument()
      expect(menu.getByRole('link', { name: 'Archives' })).toBeInTheDocument()
      fireEvent.click(menu.getByRole('link', { name: 'Settings' }))

      expect(router.state.location.pathname).toBe('/settings')
      await waitFor(() => {
        expect(screen.queryByRole('dialog')).toBe(null)
      })

      await act(() => router.navigate(-1))
      expect(router.state.location.pathname).toBe('/')
      expect(screen.queryByRole('dialog')).toBe(null)
    })

    it('creates a task from the floating button, not from the header', async () => {
      renderRoute('/', { boardsApi: fakeBoardsApi() })

      const header = within(await screen.findByRole('banner'))
      expect(header.queryByRole('button', { name: 'Create task' })).toBe(null)
      fireEvent.click(screen.getByRole('button', { name: 'Create task' }))

      expect(
        await screen.findByRole('dialog', { name: 'Create a task' })
      ).toBeInTheDocument()
    })
  })

  it('follows the UI language in the header, page language and title', async () => {
    renderRoute('/', { lang: 'fr' })

    fireEvent.click(
      within(await screen.findByRole('banner')).getByRole('button', {
        name: 'Alice Martin'
      })
    )
    expect(
      await screen.findByRole('menuitem', { name: 'Se déconnecter' })
    ).toBeInTheDocument()
    expect(document.documentElement.lang).toBe('fr')
    await waitFor(() => {
      expect(document.title).toBe('Tous les tableaux - Twake Project')
    })
  })
})
