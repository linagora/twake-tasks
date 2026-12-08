import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import type { Board } from '@/domain/board'
import { aBoard, aTask, fakeBoardsApi } from '@/testing/fakeBoardsApi'
import { findEmptyState } from '@/testing/emptyState'
import { renderRoute } from '@/testing/renderWithProviders'

function logoBoard(overrides: Partial<Board> = {}) {
  const board = aBoard({ name: 'Design', ...overrides })
  const logo = aTask(board.sections[0] ?? null, { key: 'DES-1', title: 'Logo' })
  board.tasks = [logo]
  const boardsApi = fakeBoardsApi([board])
  const { router } = renderRoute(`/boards/${board.id}`, { boardsApi })
  return { board, logo, boardsApi, router }
}

async function removeLogo(action: 'Archive' | 'Delete') {
  fireEvent.click(await screen.findByRole('button', { name: 'Logo' }))
  const panel = within(
    await screen.findByRole('dialog', { name: 'DES-1 Logo' })
  )
  fireEvent.click(panel.getByRole('button', { name: 'Task options' }))
  fireEvent.click(await screen.findByRole('menuitem', { name: action }))
  await waitFor(() => {
    expect(screen.queryByRole('button', { name: 'Logo' })).toBeNull()
  })
}

async function boardMenu() {
  fireEvent.click(await screen.findByRole('button', { name: 'Board options' }))
  return within(await screen.findByRole('menu'))
}

async function openShelf(name: 'Archived tasks' | 'Trash') {
  fireEvent.click((await boardMenu()).getByRole('menuitem', { name }))
  await screen.findByRole('heading', { name, level: 1 })
  return within(screen.getByRole('main'))
}

describe('archive and trash', () => {
  it('archives a task and restores it from the archived tasks', async () => {
    const { board, logo, boardsApi } = logoBoard()

    await removeLogo('Archive')
    expect(boardsApi.archiveTask).toHaveBeenCalledWith(board.id, logo.id)
    expect(screen.queryByText(/This task doesn't exist/)).toBeNull()
    const shelf = await openShelf('Archived tasks')
    const item = within(
      await shelf.findByRole('listitem', { name: 'DES-1 Logo' })
    )
    fireEvent.click(item.getByRole('button', { name: 'Restore DES-1' }))
    const empty = await findEmptyState('No archived tasks')
    expect(empty).toHaveTextContent(
      'Archive a task to hide it from the board without deleting it.'
    )
    expect(
      empty.querySelector('svg')?.closest('[aria-hidden="true"]')
    ).not.toBe(null)
    fireEvent.click(
      within(
        await screen.findByRole('status', {
          name: 'DES-1 is back on the board'
        })
      ).getByRole('button', { name: 'Open' })
    )

    expect(
      await screen.findByRole('dialog', { name: 'DES-1 Logo' })
    ).toBeVisible()
    expect(screen.queryByText(/This task doesn't exist/)).toBeNull()
    expect(boardsApi.restoreTask).toHaveBeenCalledWith(board.id, logo.id)
  })

  it('sends a task to the trash, which says when it is purged', async () => {
    const { board, logo, boardsApi } = logoBoard()

    await removeLogo('Delete')

    expect(boardsApi.trashTask).toHaveBeenCalledWith(board.id, logo.id)
    const shelf = await openShelf('Trash')
    const item = within(
      await shelf.findByRole('listitem', { name: 'DES-1 Logo' })
    )
    expect(
      shelf.getByText('Tasks in the trash are deleted for good after 30 days.')
    ).toBeVisible()
    expect(item.getByText('30 days left')).toBeVisible()
    expect(item.getByText('this minute')).toBeVisible()
  })

  it('deletes a trashed task for good once the admin confirms', async () => {
    const { board, logo, boardsApi } = logoBoard()

    await removeLogo('Delete')
    const shelf = await openShelf('Trash')
    const item = within(
      await shelf.findByRole('listitem', { name: 'DES-1 Logo' })
    )
    fireEvent.click(item.getByRole('button', { name: 'Delete DES-1 for good' }))
    const confirm = within(
      await screen.findByRole('dialog', { name: 'Delete DES-1 for good?' })
    )
    fireEvent.click(confirm.getByRole('button', { name: 'Delete for good' }))

    await findEmptyState('The trash is empty')
    expect(boardsApi.deleteForGood).toHaveBeenCalledWith(board.id, logo.id)
  })

  it('empties the trash once the admin confirms, and Cancel keeps it', async () => {
    const { board, boardsApi } = logoBoard()

    await removeLogo('Delete')
    const shelf = await openShelf('Trash')
    await shelf.findByRole('listitem', { name: 'DES-1 Logo' })
    fireEvent.click(shelf.getByRole('button', { name: 'Empty trash' }))
    let confirm = within(
      await screen.findByRole('dialog', { name: 'Empty the trash?' })
    )
    expect(
      confirm.getByText(
        "The task in the trash is deleted for good. It can't be restored."
      )
    ).toBeVisible()
    fireEvent.click(confirm.getByRole('button', { name: 'Cancel' }))
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })
    expect(boardsApi.emptyTrash).not.toHaveBeenCalled()

    fireEvent.click(shelf.getByRole('button', { name: 'Empty trash' }))
    confirm = within(
      await screen.findByRole('dialog', { name: 'Empty the trash?' })
    )
    fireEvent.click(confirm.getByRole('button', { name: 'Empty trash' }))

    await findEmptyState('The trash is empty')
    expect(boardsApi.emptyTrash).toHaveBeenCalledWith(board.id)
  })

  it('offers deleting for good only to admins', async () => {
    logoBoard({ role: 'editor' })

    await removeLogo('Delete')
    const shelf = await openShelf('Trash')
    const item = within(
      await shelf.findByRole('listitem', { name: 'DES-1 Logo' })
    )
    expect(item.getByRole('button', { name: 'Restore DES-1' })).toBeVisible()
    expect(
      item.queryByRole('button', { name: 'Delete DES-1 for good' })
    ).toBeNull()
    expect(shelf.queryByRole('button', { name: 'Empty trash' })).toBeNull()
  })

  it('switches between the archived tasks and the trash, and goes back to the board', async () => {
    logoBoard()

    await removeLogo('Archive')
    const shelf = await openShelf('Trash')
    expect(await findEmptyState('The trash is empty')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Archived' }))
    expect(
      await screen.findByRole('heading', { name: 'Archived tasks', level: 1 })
    ).toBeVisible()
    expect(
      await shelf.findByRole('listitem', { name: 'DES-1 Logo' })
    ).toBeVisible()

    fireEvent.click(
      within(
        screen.getByRole('navigation', { name: 'Where the page is' })
      ).getByRole('link', { name: 'Design' })
    )
    expect(
      await screen.findByRole('button', { name: 'Board options' })
    ).toBeVisible()
  })

  it('shows a trashed task read only, and restores it from there', async () => {
    const { board, logo, boardsApi } = logoBoard()

    await removeLogo('Delete')
    const shelf = await openShelf('Trash')
    fireEvent.click(await shelf.findByRole('button', { name: 'Logo' }))

    const panel = within(
      await screen.findByRole('dialog', { name: 'DES-1 Logo' })
    )
    expect(panel.queryByRole('button', { name: 'Task options' })).toBeNull()
    fireEvent.click(panel.getByRole('button', { name: 'Open as full page' }))
    const crumbs = within(
      panel.getByRole('navigation', { name: 'Where the task is' })
    )
    expect(crumbs.getByRole('link', { name: 'Design' })).toHaveAttribute(
      'href',
      `/boards/${board.id}`
    )
    expect(crumbs.getByRole('link', { name: 'Trash' })).toHaveAttribute(
      'href',
      `/boards/${board.id}/trash`
    )
    expect(
      panel.getByText('In the trash, deleted for good in 30 days.')
    ).toBeVisible()
    expect(panel.queryByRole('button', { name: 'Send' })).toBeNull()
    expect(panel.queryByRole('button', { name: 'Add reminder' })).toBeNull()
    fireEvent.click(panel.getByRole('button', { name: 'Restore DES-1' }))

    expect(await findEmptyState('The trash is empty')).toBeVisible()
    expect(boardsApi.restoreTask).toHaveBeenCalledWith(board.id, logo.id)
    expect(screen.queryByRole('dialog', { name: 'DES-1 Logo' })).toBeNull()
  })

  it('links a trashed sub-task’s parent to the board, which lists it', async () => {
    const board = aBoard({ name: 'Design' })
    const logo = aTask(board.sections[0] ?? null, {
      key: 'DES-1',
      title: 'Logo'
    })
    const icons = aTask(board.sections[0] ?? null, {
      key: 'DES-2',
      title: 'Icons',
      parentId: logo.id
    })
    board.tasks = [logo, icons]
    const boardsApi = fakeBoardsApi([board])
    await boardsApi.trashTask(board.id, icons.id)
    renderRoute(`/boards/${board.id}/trash`, { boardsApi })

    fireEvent.click(await screen.findByRole('button', { name: 'Icons' }))
    const panel = within(
      await screen.findByRole('dialog', { name: 'DES-2 Icons' })
    )
    const crumbs = within(
      panel.getByRole('navigation', { name: 'Where the task is' })
    )

    expect(crumbs.getByRole('link', { name: 'DES-1' })).toHaveAttribute(
      'href',
      `/boards/${board.id}?task=DES-1`
    )
  })

  it('says a task is back on the board when its row restores it from the trash', async () => {
    const { boardsApi } = logoBoard()

    await removeLogo('Delete')
    const shelf = await openShelf('Trash')
    const getBoard = boardsApi.getBoard.getMockImplementation()
    if (!getBoard) throw new Error('getBoard is not faked')
    boardsApi.getBoard.mockImplementation(async (...args) => {
      await new Promise(resolve => setTimeout(resolve, 300))
      return getBoard(...args)
    })
    const item = within(
      await shelf.findByRole('listitem', { name: 'DES-1 Logo' })
    )
    fireEvent.click(item.getByRole('button', { name: 'Restore DES-1' }))

    expect(
      await screen.findByRole('status', { name: 'DES-1 is back on the board' })
    ).toBeVisible()
  })

  it('leaves the task panel the user moved to alone once a row has restored its task', async () => {
    const { boardsApi, router } = logoBoard()

    await removeLogo('Delete')
    const shelf = await openShelf('Trash')
    const read = boardsApi.getBoardChanges.getMockImplementation()
    if (!read) throw new Error('getBoardChanges is not faked')
    boardsApi.getBoardChanges.mockImplementation(async (...args) => {
      await new Promise(resolve => setTimeout(resolve, 300))
      void router.navigate(
        { pathname: router.state.location.pathname, search: '?task=DES-2' },
        { replace: true }
      )
      return read(...args)
    })
    const item = within(
      await shelf.findByRole('listitem', { name: 'DES-1 Logo' })
    )
    fireEvent.click(item.getByRole('button', { name: 'Restore DES-1' }))

    await screen.findByRole('status', { name: 'DES-1 is back on the board' })
    expect(router.state.location.search).toBe('?task=DES-2')
  })

  it('opens a full page link to an archived task as a full page among the archived tasks', async () => {
    const board = aBoard({ name: 'Design' })
    const logo = aTask(board.sections[0] ?? null, {
      key: 'DES-1',
      title: 'Logo'
    })
    board.tasks = [logo]
    const boardsApi = fakeBoardsApi([board])
    await boardsApi.archiveTask(board.id, logo.id)
    const { router } = renderRoute(
      `/boards/${board.id}?task=DES-1&panel=full`,
      { boardsApi }
    )

    await waitFor(() => {
      expect(router.state.location.pathname).toBe(
        `/boards/${board.id}/archived`
      )
    })
    expect(router.state.location.search).toBe('?task=DES-1&panel=full')
    const panel = within(
      await screen.findByRole('dialog', { name: 'DES-1 Logo' })
    )
    expect(
      panel.getByRole('button', { name: 'Open in side peek' })
    ).toBeVisible()
  })

  it('says where a deleted task went and opens the trash from there', async () => {
    logoBoard()

    await removeLogo('Delete')
    const notice = within(
      await screen.findByRole('status', { name: 'DES-1 moved to the trash' })
    )
    fireEvent.click(notice.getByRole('button', { name: 'View trash' }))

    await screen.findByRole('heading', { name: 'Trash', level: 1 })
    const shelf = within(screen.getByRole('main'))
    expect(
      await shelf.findByRole('listitem', { name: 'DES-1 Logo' })
    ).toBeVisible()
    expect(
      screen.queryByRole('status', { name: 'DES-1 moved to the trash' })
    ).toBeNull()
  })

  it('undoes an archive from the notice', async () => {
    const { board, logo, boardsApi } = logoBoard()

    await removeLogo('Archive')
    const notice = within(
      await screen.findByRole('status', { name: 'DES-1 archived' })
    )
    expect(
      notice.getByRole('button', { name: 'View archived tasks' })
    ).toBeVisible()
    fireEvent.click(notice.getByRole('button', { name: 'Undo' }))

    await waitFor(() => {
      expect(
        screen.queryByRole('status', { name: 'DES-1 archived' })
      ).toBeNull()
    })
    expect(boardsApi.restoreTask).toHaveBeenCalledWith(board.id, logo.id)
    expect(
      await screen.findByRole('button', { name: 'Logo' }, { timeout: 3000 })
    ).toBeVisible()
  })

  it('starts the breadcrumb of an archived board from the Archives', async () => {
    logoBoard({ archived: true })

    await openShelf('Archived tasks')

    const breadcrumb = within(
      screen.getByRole('navigation', { name: 'Where the page is' })
    )
    expect(breadcrumb.getByRole('link', { name: 'Archives' })).toHaveAttribute(
      'href',
      '/archives'
    )
  })

  it('draws the archived tasks and the archiving of the board apart', async () => {
    logoBoard()
    const menu = await boardMenu()
    const icon = (name: string) =>
      menu.getByRole('menuitem', { name }).querySelector('svg')?.innerHTML

    expect(icon('Archived tasks')).not.toBe(icon('Archive board'))
  })

  it('asks before archiving a board, and Cancel keeps it', async () => {
    const { boardsApi } = logoBoard()

    fireEvent.click(
      (await boardMenu()).getByRole('menuitem', { name: 'Archive board' })
    )
    const dialog = within(
      await screen.findByRole('dialog', { name: 'Archive “Design”?' })
    )
    expect(
      dialog.getByText(
        'It becomes read only for everyone on it. You can unarchive it at any time from Archives.'
      )
    ).toBeVisible()
    const cancel = dialog.getByRole('button', { name: 'Cancel' })
    await waitFor(() => {
      expect(cancel).toHaveFocus()
    })
    fireEvent.click(cancel)

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })
    expect(boardsApi.setBoardArchived).not.toHaveBeenCalled()
    expect(
      screen.getByRole('button', { name: 'Add a task to To do' })
    ).toBeVisible()
  })

  it('archives a board, with an Undo that brings it back', async () => {
    const { board, boardsApi } = logoBoard()

    fireEvent.click(
      (await boardMenu()).getByRole('menuitem', { name: 'Archive board' })
    )
    fireEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', {
        name: 'Archive board'
      })
    )

    expect(
      await screen.findByText('This board is archived and read only.')
    ).toBeVisible()
    expect(boardsApi.setBoardArchived).toHaveBeenCalledWith(board.id, true)
    fireEvent.click(
      within(
        await screen.findByRole('status', { name: '“Design” archived' })
      ).getByRole('button', { name: 'Undo' })
    )

    expect(
      await screen.findByRole('button', { name: 'Add a task to To do' })
    ).toBeVisible()
    expect(boardsApi.setBoardArchived).toHaveBeenLastCalledWith(board.id, false)
  })

  it('unarchives a board from its banner, for an admin only', async () => {
    const { board, boardsApi } = logoBoard({ archived: true })

    const banner = within(await screen.findByRole('alert'))
    expect(
      banner.getByText('This board is archived and read only.')
    ).toBeVisible()
    await waitFor(() => {
      expect(boardsApi.listBoards).toHaveBeenCalled()
    })
    const listed = boardsApi.listBoards.mock.calls.length
    fireEvent.click(banner.getByRole('button', { name: 'Unarchive' }))

    expect(
      await screen.findByRole('button', { name: 'Add a task to To do' })
    ).toBeVisible()
    expect(boardsApi.setBoardArchived).toHaveBeenCalledWith(board.id, false)
    await waitFor(() => {
      expect(boardsApi.listBoards.mock.calls.length).toBeGreaterThan(listed)
    })
  })

  it('shows an archived board banner without Unarchive to an editor', async () => {
    logoBoard({ archived: true, role: 'editor' })

    const banner = within(await screen.findByRole('alert'))
    expect(
      banner.getByText('This board is archived and read only.')
    ).toBeVisible()
    expect(banner.queryByRole('button')).toBeNull()
  })

  it('archives a board, which becomes read only', async () => {
    const { board, boardsApi } = logoBoard()

    fireEvent.click(
      (await boardMenu()).getByRole('menuitem', { name: 'Archive board' })
    )
    fireEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', {
        name: 'Archive board'
      })
    )

    expect(
      await screen.findByText('This board is archived and read only.')
    ).toBeVisible()
    expect(boardsApi.setBoardArchived).toHaveBeenCalledWith(board.id, true)
    expect(
      screen.queryByRole('button', { name: 'Add a task to To do' })
    ).toBeNull()
    fireEvent.click(
      (await boardMenu()).getByRole('menuitem', { name: 'Unarchive board' })
    )
    expect(
      await (
        await boardMenu()
      ).findByRole('menuitem', {
        name: 'Archive board'
      })
    ).toBeVisible()
  })

  it('lets viewers see the shelves but not change them', async () => {
    logoBoard({ role: 'viewer' })

    const menu = await boardMenu()
    expect(menu.getByRole('menuitem', { name: 'Trash' })).toBeVisible()
    expect(menu.queryByRole('menuitem', { name: 'Archive board' })).toBeNull()
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })

    fireEvent.click(await screen.findByRole('button', { name: 'Logo' }))
    const panel = within(
      await screen.findByRole('dialog', { name: 'DES-1 Logo' })
    )
    expect(panel.queryByRole('button', { name: 'Task options' })).toBeNull()
  })
})
