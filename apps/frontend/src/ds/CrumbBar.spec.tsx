import { screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { CrumbRow, CrumbTrail } from '@/ds/CrumbBar'
import { renderWithProviders } from '@/testing/renderWithProviders'

describe('CrumbRow', () => {
  it('keeps its title in place with or without actions or a subtitle', async () => {
    renderWithProviders(
      <>
        <CrumbRow subtitle="Due today">
          <h1>Today</h1>
        </CrumbRow>
        <CrumbRow subtitle="Due later" actions={<button>New task</button>}>
          <h1>Future</h1>
        </CrumbRow>
        <CrumbRow actions={<button>Mark all as read</button>}>
          <h1>Notifications</h1>
        </CrumbRow>
      </>
    )

    const titles = await screen.findAllByRole('heading', { level: 1 })
    const above = titles.map(title => {
      const box = title.parentElement
      return [box, box?.parentElement].map(
        each => getComputedStyle(each ?? document.body).paddingTop
      )
    })
    expect(above).toEqual([above[0], above[0], above[0]])
  })
})

describe('CrumbTrail', () => {
  it('shrinks below its content in a row, for the actions beside it to stay', async () => {
    renderWithProviders(
      <CrumbTrail aria-label="Task">
        <span>Design</span>
        <span>DES-1</span>
      </CrumbTrail>
    )

    const trail = await screen.findByRole('navigation', { name: 'Task' })
    expect(getComputedStyle(trail).minWidth).toBe('0px')
  })
})
