import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { ApiError } from '@/application/boards'
import type { Role } from '@/domain/board'
import { aBoard, aProject, fakeBoardsApi } from '@/testing/fakeBoardsApi'
import { findEmptyState } from '@/testing/emptyState'
import { renderRoute } from '@/testing/renderWithProviders'

const NO_DETAILS = {
  description: '',
  priority: null,
  labelIds: [],
  assigneeIds: []
}

function aSetup(role: Role = 'editor') {
  const design = aBoard({
    name: 'Product Design',
    members: [{ userId: 'u-ana', email: 'ana@example.com', name: 'Ana Lopez' }],
    labels: [{ id: 'l1', name: 'ops', color: null }]
  })
  const boardsApi = fakeBoardsApi([design])
  boardsApi.projects.push({ ...design.project, role })
  return { design, boardsApi }
}

const templatesRegion = () =>
  within(screen.getByRole('region', { name: 'Templates' }))

describe('SettingsScreen', () => {
  it('says there are no templates yet', async () => {
    renderRoute('/settings#templates', aSetup())

    expect(await findEmptyState('No templates for now')).toBeVisible()
    expect(
      screen.getByRole('heading', { level: 1, name: 'Settings' })
    ).toBeVisible()
  })

  it('lists each project’s templates', async () => {
    const { design, boardsApi } = aSetup()
    await boardsApi.createTemplate(design.project.id, {
      ...NO_DETAILS,
      title: 'Monthly report',
      priority: 2,
      labelIds: ['l1']
    })
    await boardsApi.createTemplate(design.project.id, {
      ...NO_DETAILS,
      title: 'Weekly review'
    })
    renderRoute('/settings#templates', { boardsApi })

    const project = await screen.findByRole('region', { name: 'Design' })

    expect(within(project).getByText('Monthly report')).toBeVisible()
    expect(within(project).getByText('P2 · 1 label')).toBeVisible()
    expect(within(project).getByText('Weekly review')).toBeVisible()
    expect(within(project).getByText('Title only')).toBeVisible()
  })

  it('creates a template in the only project the person edits', async () => {
    const { design, boardsApi } = aSetup()
    renderRoute('/settings#templates', { boardsApi })

    fireEvent.click(await screen.findByRole('button', { name: 'New template' }))
    const dialog = within(
      await screen.findByRole('dialog', { name: 'New template' })
    )
    fireEvent.change(dialog.getByRole('textbox', { name: 'Task title' }), {
      target: { value: 'Weekly review' }
    })
    expect(dialog.queryByRole('combobox', { name: 'Available in' })).toBe(null)
    fireEvent.click(dialog.getByRole('button', { name: 'Create template' }))

    expect(
      await within(
        await screen.findByRole('region', { name: 'Design' })
      ).findByText('Weekly review')
    ).toBeVisible()
    expect(await boardsApi.listTemplates()).toMatchObject([
      { projectId: design.project.id, title: 'Weekly review' }
    ])
  })

  it('creates a template from its project’s card, in that project', async () => {
    const { design, boardsApi } = aSetup()
    const ops = aBoard({ name: 'Ops', project: aProject({ name: 'Ops' }) })
    boardsApi.projects.unshift({ ...ops.project, role: 'editor' })
    await boardsApi.createTemplate(design.project.id, {
      ...NO_DETAILS,
      title: 'Monthly report'
    })
    renderRoute('/settings#templates', { boardsApi })

    fireEvent.click(
      await screen.findByRole('button', { name: 'New template in Design' })
    )
    const dialog = within(
      await screen.findByRole('dialog', { name: 'New template' })
    )
    fireEvent.change(dialog.getByRole('textbox', { name: 'Task title' }), {
      target: { value: 'Weekly review' }
    })
    expect(dialog.queryByRole('combobox', { name: 'Available in' })).toBe(null)
    fireEvent.click(dialog.getByRole('button', { name: 'Create template' }))

    expect(
      await within(
        await screen.findByRole('region', { name: 'Design' })
      ).findByText('Weekly review')
    ).toBeVisible()
  })

  it('shows one tab at a time, named in the address', async () => {
    const { router } = renderRoute('/settings', aSetup())
    const tabs = within(
      await screen.findByRole('tablist', { name: 'Settings sections' })
    )

    expect(tabs.getByRole('tab', { name: 'Notifications' })).toHaveAttribute(
      'aria-selected',
      'true'
    )
    expect(
      await screen.findByRole('region', { name: 'Notifications' })
    ).toBeVisible()
    expect(screen.queryByRole('region', { name: 'Templates' })).toBe(null)

    fireEvent.click(tabs.getByRole('tab', { name: 'Templates' }))

    expect(
      await screen.findByRole('region', { name: 'Templates' })
    ).toBeVisible()
    expect(screen.queryByRole('region', { name: 'Notifications' })).toBe(null)
    expect(router.state.location.hash).toBe('#templates')
  })

  it('starts a template from a quick start, with its title', async () => {
    const { design, boardsApi } = aSetup()
    renderRoute('/settings#templates', { boardsApi })

    fireEvent.click(
      await screen.findByRole('button', { name: 'New member arrival' })
    )
    const dialog = within(
      await screen.findByRole('dialog', { name: 'New template' })
    )
    expect(dialog.getByRole('textbox', { name: 'Task title' })).toHaveValue(
      'New member arrival'
    )
    fireEvent.click(dialog.getByRole('button', { name: 'Create template' }))

    await waitFor(async () => {
      expect(await boardsApi.listTemplates()).toMatchObject([
        { projectId: design.project.id, title: 'New member arrival' }
      ])
    })
  })

  it('picks the business days, or every day, in one click', async () => {
    const { boardsApi } = aSetup()
    renderRoute('/settings#templates', { boardsApi })

    fireEvent.click(await screen.findByRole('button', { name: 'New template' }))
    const dialog = within(
      await screen.findByRole('dialog', { name: 'New template' })
    )
    fireEvent.change(dialog.getByRole('textbox', { name: 'Task title' }), {
      target: { value: 'Standup notes' }
    })
    fireEvent.click(dialog.getByLabelText('Automatic creation'))
    const repeat = within(dialog.getByRole('group', { name: 'Repeat' }))
    fireEvent.click(repeat.getByRole('button', { name: 'Every week' }))
    expect(repeat.getByRole('button', { name: 'Every week' })).toBePressed()
    expect(repeat.getByRole('button', { name: 'Every day' })).not.toBePressed()
    fireEvent.click(dialog.getByRole('button', { name: 'Business days' }))

    for (const day of ['Monday', 'Friday']) {
      expect(dialog.getByRole('button', { name: day })).toBePressed()
    }
    expect(dialog.getByRole('button', { name: 'Sunday' })).not.toBePressed()

    fireEvent.click(dialog.getByRole('button', { name: 'All' }))

    expect(dialog.getByRole('button', { name: 'Sunday' })).toBePressed()
    fireEvent.click(dialog.getByRole('button', { name: 'Create template' }))
    await waitFor(() => {
      expect(
        boardsApi.createTemplate.mock.lastCall?.[1].schedule
      ).toMatchObject({
        rule: { kind: 'weekly', weekdays: [1, 2, 3, 4, 5, 6, 7] }
      })
    })
  })

  it('turns the schedule on from its title, and keeps it to working days', async () => {
    const { boardsApi } = aSetup()
    renderRoute('/settings#templates', { boardsApi })

    fireEvent.click(await screen.findByRole('button', { name: 'New template' }))
    const dialog = within(
      await screen.findByRole('dialog', { name: 'New template' })
    )
    fireEvent.change(dialog.getByRole('textbox', { name: 'Task title' }), {
      target: { value: 'Standup notes' }
    })
    fireEvent.click(dialog.getByText('Automatic creation'))

    expect(
      dialog.getByRole('switch', { name: 'Automatic creation' })
    ).toBeChecked()
    expect(dialog.getByRole('button', { name: 'Advanced' })).toHaveAttribute(
      'aria-expanded',
      'false'
    )
    expect(dialog.getByRole('checkbox', { name: 'Paused' })).not.toBeChecked()
    fireEvent.click(dialog.getByRole('button', { name: 'Every day' }))
    fireEvent.click(
      dialog.getByRole('checkbox', {
        name: 'Working days only, Monday to Friday'
      })
    )
    fireEvent.click(dialog.getByRole('button', { name: 'Create template' }))

    await waitFor(() => {
      expect(
        boardsApi.createTemplate.mock.lastCall?.[1].schedule
      ).toMatchObject({ rule: { kind: 'daily' }, workingDays: true })
    })
  })

  it('ends a schedule on a date, once the date is picked', async () => {
    const { boardsApi } = aSetup()
    renderRoute('/settings#templates', { boardsApi })

    fireEvent.click(await screen.findByRole('button', { name: 'New template' }))
    const dialog = within(
      await screen.findByRole('dialog', { name: 'New template' })
    )
    fireEvent.change(dialog.getByRole('textbox', { name: 'Task title' }), {
      target: { value: 'Yearly review' }
    })
    fireEvent.click(dialog.getByLabelText('Automatic creation'))
    fireEvent.click(dialog.getByRole('button', { name: 'Every year' }))
    const ends = within(dialog.getByRole('group', { name: 'End' }))
    fireEvent.click(ends.getByRole('button', { name: 'On a date' }))
    fireEvent.click(dialog.getByRole('button', { name: 'Create template' }))

    expect(await dialog.findByText('Pick the end date.')).toBeVisible()
    expect(boardsApi.createTemplate).not.toHaveBeenCalled()
    fireEvent.click(ends.getByRole('button', { name: 'Never' }))
    fireEvent.click(dialog.getByRole('button', { name: 'Create template' }))

    await waitFor(() => {
      expect(
        boardsApi.createTemplate.mock.lastCall?.[1].schedule
      ).toMatchObject({ rule: { kind: 'yearly' }, endsOn: null })
    })
  })

  it('offers no new template to someone who edits no project', async () => {
    renderRoute('/settings#templates', aSetup('viewer'))

    expect(await findEmptyState('No templates for now')).toBeVisible()
    expect(screen.queryByRole('button', { name: 'New template' })).toBe(null)
  })

  it('creates a template in the project picked, with an assignee', async () => {
    const { design, boardsApi } = aSetup()
    const ops = aBoard({ name: 'Ops', project: aProject({ name: 'Ops' }) })
    boardsApi.projects.unshift({ ...ops.project, role: 'editor' })
    renderRoute('/settings#templates', { boardsApi })

    fireEvent.click(await screen.findByRole('button', { name: 'New template' }))
    const dialog = within(
      await screen.findByRole('dialog', { name: 'New template' })
    )
    fireEvent.change(dialog.getByRole('textbox', { name: 'Task title' }), {
      target: { value: 'Monthly report' }
    })
    fireEvent.mouseDown(dialog.getByRole('combobox', { name: 'Available in' }))
    fireEvent.click(await screen.findByRole('option', { name: 'Design' }))
    fireEvent.click(
      await dialog.findByRole('button', { name: 'Add assignees' })
    )
    const assign = await screen.findByRole('dialog', {
      name: 'Assign the tasks made from it'
    })
    fireEvent.click(
      within(assign).getByRole('menuitemcheckbox', { name: /Ana Lopez/ })
    )
    fireEvent.keyDown(assign, { key: 'Escape' })
    expect(await dialog.findByText('Ana Lopez')).toBeVisible()
    fireEvent.click(dialog.getByRole('button', { name: 'Create template' }))

    await waitFor(async () => {
      expect(await boardsApi.listTemplates()).toMatchObject([
        { projectId: design.project.id, assigneeIds: ['u-ana'] }
      ])
    })
  })

  it('edits and deletes a template from its menu', async () => {
    const { design, boardsApi } = aSetup()
    await boardsApi.createTemplate(design.project.id, {
      ...NO_DETAILS,
      title: 'Weekly review'
    })
    renderRoute('/settings#templates', { boardsApi })

    fireEvent.click(
      await screen.findByRole('button', { name: 'Options for Weekly review' })
    )
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Edit' }))
    const dialog = within(
      await screen.findByRole('dialog', { name: 'Edit template' })
    )
    fireEvent.change(dialog.getByRole('textbox', { name: 'Task title' }), {
      target: { value: 'Sprint review' }
    })
    fireEvent.click(dialog.getByRole('button', { name: 'Save' }))
    fireEvent.click(
      await screen.findByRole('button', { name: 'Options for Sprint review' })
    )
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Delete' }))
    fireEvent.click(
      within(
        await screen.findByRole('dialog', { name: 'Delete Sprint review?' })
      ).getByRole('button', { name: 'Delete' })
    )

    expect(await findEmptyState('No templates for now')).toBeVisible()
  })

  it('shows a project’s templates to a viewer, without changing them', async () => {
    const { design, boardsApi } = aSetup('viewer')
    await boardsApi.createTemplate(design.project.id, {
      ...NO_DETAILS,
      title: 'Monthly report'
    })
    renderRoute('/settings#templates', { boardsApi })

    const project = await screen.findByRole('region', { name: 'Design' })

    expect(within(project).getByText('View only')).toBeVisible()
    expect(
      templatesRegion().queryByRole('button', {
        name: 'Options for Monthly report'
      })
    ).toBe(null)
  })

  it('creates a template on a schedule and sums the schedule up', async () => {
    const { design, boardsApi } = aSetup()
    renderRoute('/settings#templates', { boardsApi })

    fireEvent.click(await screen.findByRole('button', { name: 'New template' }))
    const dialog = within(
      await screen.findByRole('dialog', { name: 'New template' })
    )
    fireEvent.change(dialog.getByRole('textbox', { name: 'Task title' }), {
      target: { value: 'Standup notes' }
    })
    fireEvent.click(dialog.getByLabelText('Automatic creation'))
    fireEvent.click(dialog.getByRole('button', { name: 'Monday' }))
    fireEvent.click(dialog.getByRole('button', { name: 'Create template' }))
    expect(await dialog.findByText('Pick at least one day.')).toBeVisible()
    fireEvent.click(dialog.getByRole('button', { name: 'Friday' }))
    fireEvent.click(dialog.getByRole('button', { name: 'Create template' }))

    expect(
      await screen.findByText('Every week on Friday at 09:00')
    ).toBeVisible()
    expect(boardsApi.createTemplate).toHaveBeenLastCalledWith(
      design.project.id,
      expect.objectContaining({
        schedule: {
          boardId: design.id,
          rule: { kind: 'weekly', every: 1, weekdays: [5] },
          time: '09:00',
          zone: expect.any(String) as string,
          workingDays: false,
          endsOn: null,
          paused: false,
          due: null,
          previous: 'keep'
        }
      })
    )
  })

  it('sets when a scheduled task is due and what happens to the previous one', async () => {
    const { boardsApi } = aSetup()
    renderRoute('/settings#templates', { boardsApi })

    fireEvent.click(await screen.findByRole('button', { name: 'New template' }))
    const dialog = within(
      await screen.findByRole('dialog', { name: 'New template' })
    )
    fireEvent.change(dialog.getByRole('textbox', { name: 'Task title' }), {
      target: { value: 'Monthly report' }
    })
    fireEvent.click(dialog.getByLabelText('Automatic creation'))
    fireEvent.click(dialog.getByRole('button', { name: 'Advanced' }))
    fireEvent.mouseDown(dialog.getByRole('combobox', { name: 'Due' }))
    fireEvent.click(
      await screen.findByRole('option', { name: 'On a day of the month' })
    )
    fireEvent.change(dialog.getByRole('spinbutton', { name: 'After' }), {
      target: { value: '1' }
    })
    fireEvent.mouseDown(
      dialog.getByRole('combobox', { name: 'Day of the month' })
    )
    fireEvent.click(await screen.findByRole('option', { name: '5' }))
    fireEvent.mouseDown(
      dialog.getByRole('combobox', {
        name: 'If the previous task is still open'
      })
    )
    fireEvent.click(await screen.findByRole('option', { name: 'Cancel it' }))
    fireEvent.click(dialog.getByRole('button', { name: 'Create template' }))

    expect(
      await screen.findByText(
        'Every week on Monday at 09:00, due on day 5, 1 month later'
      )
    ).toBeVisible()
    expect(boardsApi.createTemplate.mock.lastCall?.[1].schedule).toMatchObject({
      due: { kind: 'monthDay', after: 1, day: 5, time: null },
      previous: 'overwrite'
    })
  })

  it('keeps the schedule out of an edit that leaves it as it is', async () => {
    const { design, boardsApi } = aSetup()
    await boardsApi.createTemplate(design.project.id, {
      ...NO_DETAILS,
      title: 'Monthly report',
      schedule: {
        boardId: design.id,
        rule: { kind: 'monthly', every: 1, day: 25 },
        time: '08:00',
        zone: 'Europe/Paris',
        workingDays: false,
        endsOn: null,
        paused: false,
        due: { kind: 'monthDay', after: 1, day: 5, time: '18:00' },
        previous: 'overwrite'
      }
    })
    renderRoute('/settings#templates', { boardsApi })

    fireEvent.click(
      await screen.findByRole('button', { name: 'Options for Monthly report' })
    )
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Edit' }))
    const dialog = within(
      await screen.findByRole('dialog', { name: 'Edit template' })
    )
    fireEvent.change(dialog.getByRole('textbox', { name: 'Task title' }), {
      target: { value: 'Month report' }
    })
    fireEvent.click(dialog.getByRole('button', { name: 'Save' }))

    expect(await screen.findByText('Month report')).toBeVisible()
    expect(boardsApi.editTemplate.mock.lastCall?.[1]).not.toHaveProperty(
      'schedule'
    )
  })

  it('shows a schedule its author stopped, and resumes it on save', async () => {
    const { design, boardsApi } = aSetup()
    const template = await boardsApi.createTemplate(design.project.id, {
      ...NO_DETAILS,
      title: 'Monthly report',
      schedule: {
        boardId: design.id,
        rule: { kind: 'daily', every: 1 },
        time: '08:00',
        zone: 'Europe/Paris',
        workingDays: true,
        endsOn: null,
        paused: false,
        due: null,
        previous: 'keep'
      }
    })
    boardsApi.listTemplates.mockResolvedValue([
      {
        ...template,
        schedule: template.schedule && {
          ...template.schedule,
          paused: true,
          pausedBy: 'author',
          nextRunAt: null
        }
      }
    ])
    renderRoute('/settings#templates', { boardsApi })

    expect(
      await screen.findByText(/^Paused · Every working day at 08:00/)
    ).toBeVisible()
    fireEvent.click(
      screen.getByRole('button', { name: 'Options for Monthly report' })
    )
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Edit' }))
    const dialog = within(
      await screen.findByRole('dialog', { name: 'Edit template' })
    )
    expect(dialog.getByText(/its author can no longer add tasks/)).toBeVisible()
    expect(dialog.getByRole('checkbox', { name: 'Paused' })).not.toBeChecked()
    expect(
      dialog.getByRole('checkbox', {
        name: 'Working days only, Monday to Friday'
      })
    ).toBeChecked()
    fireEvent.click(dialog.getByRole('button', { name: 'Save' }))

    await waitFor(() => {
      expect(boardsApi.editTemplate.mock.lastCall?.[1]).toMatchObject({
        schedule: { boardId: design.id, paused: false }
      })
    })
  })

  it('offers to try again when templates cannot load', async () => {
    const { boardsApi } = aSetup()
    // A refusal, which is not retried before the page shows it
    boardsApi.listTemplates.mockRejectedValueOnce(
      new ApiError(403, 'forbidden')
    )
    renderRoute('/settings#templates', { boardsApi })

    const failed = await screen.findByRole('alert')
    fireEvent.click(within(failed).getByRole('button', { name: 'Try again' }))

    expect(await findEmptyState('No templates for now')).toBeVisible()
  })
})
