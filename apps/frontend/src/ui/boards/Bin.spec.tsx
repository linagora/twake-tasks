import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { aBoard, aTask, fakeBoardsApi } from '@/testing/fakeBoardsApi'
import { findEmptyState } from '@/testing/emptyState'
import { renderRoute } from '@/testing/renderWithProviders'

async function trashedOn(
  boardsApi: ReturnType<typeof fakeBoardsApi>,
  board: ReturnType<typeof aBoard>,
  title: string
) {
  const task = aTask(null, { key: `${board.keyPrefix}-1`, title })
  board.tasks = [task]
  await boardsApi.trashTask(board.id, task.id)
  return task
}

describe('BinScreen', () => {
  it('gathers the trash of every board the person can restore from', async () => {
    const design = aBoard({ name: 'Design', keyPrefix: 'DES' })
    const launch = aBoard({ name: 'Launch', keyPrefix: 'LAU', role: 'editor' })
    const watched = aBoard({
      name: 'Watched',
      keyPrefix: 'WAT',
      role: 'viewer'
    })
    const old = aBoard({ name: 'Old plans', keyPrefix: 'OLD' })
    const boardsApi = fakeBoardsApi([design, launch, watched, old])
    await trashedOn(boardsApi, design, 'Logo')
    await trashedOn(boardsApi, launch, 'Teaser')
    await trashedOn(boardsApi, watched, 'Notes')
    await trashedOn(boardsApi, old, 'Draft')
    await boardsApi.setBoardArchived(old.id, true)

    const { router } = renderRoute('/bin', { boardsApi })

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Bin' })
    ).toBeInTheDocument()
    const designTrash = within(
      await screen.findByRole('list', { name: 'Design' })
    )
    expect(
      designTrash.getByRole('listitem', { name: 'DES-1 Logo' })
    ).toBeVisible()
    expect(
      await screen.findByRole('listitem', { name: 'LAU-1 Teaser' })
    ).toBeVisible()
    expect(screen.queryByText('Notes')).toBeNull()
    expect(screen.queryByText('Draft')).toBeNull()

    fireEvent.click(screen.getByRole('link', { name: 'Design' }))
    expect(router.state.location.pathname).toBe(`/boards/${design.id}/trash`)
  })

  it('restores a task to its board', async () => {
    const design = aBoard({ name: 'Design', keyPrefix: 'DES' })
    const boardsApi = fakeBoardsApi([design])
    const logo = await trashedOn(boardsApi, design, 'Logo')
    const { router } = renderRoute('/bin', { boardsApi })

    fireEvent.click(
      await screen.findByRole('button', { name: 'Restore DES-1' })
    )

    await findEmptyState('The bin is empty')
    expect(boardsApi.restoreTask).toHaveBeenCalledWith(design.id, logo.id)
    fireEvent.click(
      within(
        await screen.findByRole('status', {
          name: 'DES-1 is back on the board'
        })
      ).getByRole('button', { name: 'Open' })
    )
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/boards/${design.id}`)
    })
    expect(router.state.location.search).toBe('?task=DES-1')
  })

  it('deletes a task for good, once confirmed', async () => {
    const design = aBoard({ name: 'Design', keyPrefix: 'DES' })
    const boardsApi = fakeBoardsApi([design])
    const logo = await trashedOn(boardsApi, design, 'Logo')
    renderRoute('/bin', { boardsApi })

    fireEvent.click(
      await screen.findByRole('button', { name: 'Delete DES-1 for good' })
    )
    fireEvent.click(
      within(
        await screen.findByRole('dialog', { name: 'Delete DES-1 for good?' })
      ).getByRole('button', { name: 'Delete for good' })
    )

    await findEmptyState('The bin is empty')
    expect(boardsApi.deleteForGood).toHaveBeenCalledWith(design.id, logo.id)
  })

  it("empties one board's trash, once confirmed", async () => {
    const design = aBoard({ name: 'Design', keyPrefix: 'DES' })
    const launch = aBoard({ name: 'Launch', keyPrefix: 'LAU' })
    const boardsApi = fakeBoardsApi([design, launch])
    await trashedOn(boardsApi, design, 'Logo')
    await trashedOn(boardsApi, launch, 'Teaser')
    renderRoute('/bin', { boardsApi })

    fireEvent.click(
      await screen.findByRole('button', { name: 'Empty the trash of Design' })
    )
    fireEvent.click(
      within(
        await screen.findByRole('dialog', { name: 'Empty the trash?' })
      ).getByRole('button', { name: 'Empty trash' })
    )

    await waitFor(() => {
      expect(screen.queryByRole('list', { name: 'Design' })).toBeNull()
    })
    expect(boardsApi.emptyTrash).toHaveBeenCalledWith(design.id)
    expect(screen.getByRole('listitem', { name: 'LAU-1 Teaser' })).toBeVisible()
  })

  it('leaves deleting for good to the admins of the board', async () => {
    const launch = aBoard({ name: 'Launch', keyPrefix: 'LAU', role: 'editor' })
    const boardsApi = fakeBoardsApi([launch])
    await trashedOn(boardsApi, launch, 'Teaser')
    renderRoute('/bin', { boardsApi })

    expect(
      await screen.findByRole('button', { name: 'Restore LAU-1' })
    ).toBeVisible()
    expect(screen.queryByRole('button', { name: /for good|Empty/ })).toBeNull()
  })

  it('lists the deleted boards the person administers, and restores one', async () => {
    const old = aBoard({ name: 'Old plans', keyPrefix: 'OLD', archived: true })
    const shared = aBoard({ name: 'Shared', keyPrefix: 'SHA', role: 'editor' })
    const boardsApi = fakeBoardsApi([old, shared])
    await boardsApi.deleteBoard(old.id)
    shared.role = 'admin'
    await boardsApi.deleteBoard(shared.id)
    shared.role = 'editor'
    const { router } = renderRoute('/bin', { boardsApi })

    const deleted = within(
      await screen.findByRole('region', { name: 'Deleted boards' })
    )
    expect(deleted.getByRole('listitem', { name: 'Old plans' })).toBeVisible()
    expect(deleted.queryByRole('listitem', { name: 'Shared' })).toBeNull()

    fireEvent.click(deleted.getByRole('button', { name: 'Restore Old plans' }))

    await findEmptyState('The bin is empty')
    expect(boardsApi.restoreBoard).toHaveBeenCalledWith(old.id)
    fireEvent.click(
      within(
        await screen.findByRole('status', { name: '“Old plans” is restored' })
      ).getByRole('button', { name: 'Open' })
    )
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/boards/${old.id}`)
    })
  })

  it('deletes a board for good, once confirmed', async () => {
    const old = aBoard({ name: 'Old plans', keyPrefix: 'OLD' })
    const boardsApi = fakeBoardsApi([old])
    await boardsApi.deleteBoard(old.id)
    renderRoute('/bin', { boardsApi })

    fireEvent.click(
      await screen.findByRole('button', { name: 'Delete Old plans for good' })
    )
    fireEvent.click(
      within(
        await screen.findByRole('dialog', {
          name: 'Delete “Old plans” for good?'
        })
      ).getByRole('button', { name: 'Delete for good' })
    )

    await findEmptyState('The bin is empty')
    expect(boardsApi.deleteBoardForGood).toHaveBeenCalledWith(old.id)
  })
})
