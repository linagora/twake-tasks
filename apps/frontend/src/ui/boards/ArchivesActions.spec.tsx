import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { aBoard, fakeBoardsApi } from '@/testing/fakeBoardsApi'
import { findEmptyState } from '@/testing/emptyState'
import { renderRoute } from '@/testing/renderWithProviders'

const archivedBoards = () => [
  aBoard({ name: 'Old plans', keyPrefix: 'OLD', archived: true }),
  aBoard({ name: 'Q3', keyPrefix: 'QTR', archived: true }),
  aBoard({ name: 'Shared', keyPrefix: 'SHA', archived: true, role: 'editor' }),
  aBoard({ name: 'Design', keyPrefix: 'DES' })
]

describe('Archives', () => {
  it('starts its breadcrumb from All boards', async () => {
    const { router } = renderRoute('/archives', {
      boardsApi: fakeBoardsApi(archivedBoards())
    })

    const crumbs = within(
      await screen.findByRole('navigation', { name: 'Where the page is' })
    )
    expect(
      crumbs.getByRole('heading', { level: 1, name: 'Archives' })
    ).toBeVisible()
    fireEvent.click(crumbs.getByRole('link', { name: 'All boards' }))
    expect(router.state.location.pathname).toBe('/')
  })

  it('restores every archived board the person administers, once confirmed', async () => {
    const boards = archivedBoards()
    const boardsApi = fakeBoardsApi(boards)
    renderRoute('/archives', { boardsApi })

    fireEvent.click(await screen.findByRole('button', { name: 'Restore all' }))
    const dialog = within(
      await screen.findByRole('dialog', { name: 'Restore all boards?' })
    )
    expect(
      dialog.getByText('The 2 archived boards go back to Boards.')
    ).toBeVisible()
    fireEvent.click(dialog.getByRole('button', { name: 'Restore all' }))

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })
    expect(boardsApi.setBoardArchived.mock.calls.sort()).toEqual(
      [
        [boards[0]?.id, false],
        [boards[1]?.id, false]
      ].sort()
    )
    expect(
      within(screen.getByRole('list', { name: 'Archives' })).getByRole(
        'listitem',
        { name: 'Shared' }
      )
    ).toBeVisible()
  })

  it('moves every archived board the person administers to the Bin, once confirmed', async () => {
    const boards = archivedBoards()
    const boardsApi = fakeBoardsApi(boards)
    renderRoute('/archives', { boardsApi })

    fireEvent.click(await screen.findByRole('button', { name: 'Delete all' }))
    const dialog = within(
      await screen.findByRole('dialog', {
        name: 'Delete all archived boards?'
      })
    )
    fireEvent.click(dialog.getByRole('button', { name: 'Cancel' }))
    expect(boardsApi.deleteBoard).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Delete all' }))
    fireEvent.click(
      within(
        await screen.findByRole('dialog', {
          name: 'Delete all archived boards?'
        })
      ).getByRole('button', { name: 'Delete all' })
    )

    await waitFor(() => {
      expect(boardsApi.deleteBoard).toHaveBeenCalledTimes(2)
    })
    expect(boardsApi.deleteBoard).toHaveBeenCalledWith(boards[0]?.id)
    expect(boardsApi.deleteBoard).toHaveBeenCalledWith(boards[1]?.id)
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Delete all' })).toBeNull()
    })
  })

  it('restores or deletes one board from its menu', async () => {
    const boards = archivedBoards()
    const boardsApi = fakeBoardsApi(boards)
    renderRoute('/archives', { boardsApi })

    fireEvent.click(
      await screen.findByRole('button', { name: 'Options for Old plans' })
    )
    expect(
      screen.getByRole('menuitem', { name: 'Restore' })
    ).toBeInTheDocument()
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }))
    fireEvent.click(
      within(
        await screen.findByRole('dialog', { name: 'Delete “Old plans”?' })
      ).getByRole('button', { name: 'Delete' })
    )

    await waitFor(() => {
      expect(boardsApi.deleteBoard).toHaveBeenCalledWith(boards[0]?.id)
    })
    await waitFor(() => {
      expect(
        within(screen.getByRole('list', { name: 'Archives' })).queryByRole(
          'listitem',
          { name: 'Old plans' }
        )
      ).toBeNull()
    })
  })

  it('says when no board is archived, with no bulk action', async () => {
    renderRoute('/archives', {
      boardsApi: fakeBoardsApi([aBoard({ name: 'Design' })])
    })

    await findEmptyState('No archived boards')
    expect(screen.queryByRole('button', { name: 'Restore all' })).toBeNull()
  })
})
