import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { fakeBoardsApi } from '@/testing/fakeBoardsApi'
import { renderRoute } from '@/testing/renderWithProviders'

const section = async () =>
  within(await screen.findByRole('region', { name: 'Notifications' }))

describe('notification settings', () => {
  it('starts with every notification on, emailed immediately', async () => {
    renderRoute('/settings')
    const settings = await section()

    for (const name of [
      'Changes to followed tasks, in the app',
      'Changes to followed tasks, by email'
    ]) {
      expect(await settings.findByRole('switch', { name })).toBeChecked()
    }
    expect(
      settings.getByRole('columnheader', { name: 'Event' })
    ).toBeInTheDocument()
    expect(settings.getByText('Status, due date, assignment…')).toBeVisible()
    expect(
      settings.getByRole('combobox', { name: /^Email frequency/ })
    ).toHaveTextContent('Immediately')
  })

  it('turns off the email of a kind and says it is saved', async () => {
    const boardsApi = fakeBoardsApi()
    renderRoute('/settings#notifications', { boardsApi })
    const settings = await section()

    fireEvent.click(
      await settings.findByRole('switch', {
        name: 'Comments on followed tasks, by email'
      })
    )

    expect(await screen.findByText('Saved')).toBeVisible()
    expect(boardsApi.keepNotificationPreferences).toHaveBeenCalledWith({
      mutedInApp: [],
      mutedEmail: ['comments'],
      emailFrequency: 'instant'
    })
  })

  it('turns off the email too when a kind is off in the app', async () => {
    renderRoute('/settings')
    const settings = await section()
    const inApp = await settings.findByRole('switch', {
      name: 'My reminders, in the app'
    })

    fireEvent.click(inApp)

    const email = settings.getByRole('switch', {
      name: 'My reminders, by email'
    })
    await waitFor(() => {
      expect(email).not.toBeChecked()
    })
    expect(inApp).not.toBeChecked()
    expect(email).toBeDisabled()
    expect(settings.getByText('Turn on in the app first.')).toBeVisible()

    fireEvent.click(inApp)

    await waitFor(() => {
      expect(email).toBeChecked()
    })
    expect(email).toBeEnabled()
  })

  it('switches to one daily summary', async () => {
    const boardsApi = fakeBoardsApi()
    renderRoute('/settings', { boardsApi })
    const settings = await section()

    fireEvent.mouseDown(await settings.findByRole('combobox'))
    fireEvent.click(
      await screen.findByRole('option', { name: 'One daily summary at 8:00' })
    )

    await waitFor(() => {
      expect(boardsApi.keepNotificationPreferences).toHaveBeenCalledWith(
        expect.objectContaining({ emailFrequency: 'daily' })
      )
    })
  })

  it('puts the switch back when saving fails', async () => {
    const boardsApi = fakeBoardsApi()
    boardsApi.keepNotificationPreferences.mockRejectedValueOnce(
      new Error('offline')
    )
    renderRoute('/settings', { boardsApi })
    const settings = await section()
    const email = await settings.findByRole('switch', {
      name: 'Changes to followed tasks, by email'
    })

    fireEvent.click(email)

    expect(
      await screen.findByText('Your settings could not be saved.')
    ).toBeVisible()
    expect(email).toBeChecked()
  })
})
