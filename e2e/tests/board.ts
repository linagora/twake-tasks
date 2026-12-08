import { expect, type Page } from '@playwright/test'

// The stack keeps its database between runs: names and key prefixes are new each time.
export const unique = () => Math.random().toString(36).slice(2, 7).toUpperCase()

export async function newBoard(page: Page) {
  const prefix = `E${unique()}`
  const name = `Launch ${prefix}`
  await page
    .getByRole('button', { name: /^Create a board/ })
    .first()
    .click()
  const dialog = page.getByRole('dialog', { name: 'New board' })
  await dialog.getByLabel('Board name').fill(name)
  await dialog.getByLabel('Task prefix').fill(prefix)
  await dialog.getByRole('button', { name: 'Create board' }).click()
  await expect(
    page.getByRole('navigation', { name: 'Where the page is' })
  ).toContainText(name)
  return { name, prefix }
}

export async function addTask(page: Page, title: string) {
  await page
    .getByRole('button', { name: /^Add a task to / })
    .first()
    .click()
  await page.getByLabel('Task title').fill(title)
  await page.getByRole('button', { name: 'Add', exact: true }).click()
}

export async function invite(page: Page, board: string, email: string) {
  await page.getByRole('button', { name: 'Share' }).click()
  const share = page.getByRole('dialog', { name: `Share ${board}` })
  await share.getByLabel('Email').fill(email)
  await share.getByRole('button', { name: /^Role: / }).click()
  await page.getByRole('menuitemradio', { name: 'Editor' }).click()
  await share.getByRole('button', { name: 'Share' }).click()
  await expect(share).toContainText(email)
  await share.getByRole('button', { name: 'Close' }).click()
}
