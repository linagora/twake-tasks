import { CalendarPermissions, CalendarToday } from '@linagora/twake-icons'
import { Button } from '@linagora/twake-mui'
import { screen } from '@testing-library/react'
import { useState, type ReactNode } from 'react'
import { describe, expect, it } from 'vitest'

import { CrumbHostContext } from '@/ds/CrumbBar'
import { Crumbs, PageCrumbs } from '@/ui/boards/Crumbs'
import { renderWithProviders } from '@/testing/renderWithProviders'

function InFrame({ children }: { children: ReactNode }) {
  const [host] = useState(() =>
    document.body.appendChild(document.createElement('div'))
  )
  return <CrumbHostContext value={host}>{children}</CrumbHostContext>
}

// What places a title in its strip: each box's padding and alignment, from
// the title up to the strip.
function placing(title: HTMLElement): string[] {
  const boxes: string[] = []
  for (
    let box = title.parentElement;
    box && box !== document.body;
    box = box.parentElement
  ) {
    const style = getComputedStyle(box)
    boxes.push(
      [style.paddingTop, style.alignItems, style.alignContent].join(' ')
    )
  }
  return boxes
}

describe('Crumbs', () => {
  it('keeps a task key on one line, to be cut rather than wrapped', async () => {
    renderWithProviders(<Crumbs label="Task" current="AUD-1" />)

    expect(await screen.findByText('AUD-1')).toHaveStyle({
      whiteSpace: 'nowrap'
    })
  })

  it('lets a field that renames the page wrap, for its label to stay whole', async () => {
    renderWithProviders(
      <Crumbs label="Board" current={<input aria-label="Name" />} />
    )

    const field = await screen.findByRole('textbox', { name: 'Name' })
    expect(field.parentElement).not.toHaveStyle({ whiteSpace: 'nowrap' })
  })
})

describe('PageCrumbs', () => {
  it('keeps a page title in place whether the page has actions or not', async () => {
    renderWithProviders(
      <>
        <InFrame>
          <PageCrumbs
            origin={{ icon: CalendarToday, label: 'Today', to: '/today' }}
            heading
            subtitle="Tasks due today"
          />
        </InFrame>
        <InFrame>
          <PageCrumbs
            origin={{
              icon: CalendarPermissions,
              label: 'Future',
              to: '/upcoming'
            }}
            heading
            subtitle="Tasks due later"
            actions={<Button>New task</Button>}
          />
        </InFrame>
      </>
    )

    const today = await screen.findByRole('heading', {
      level: 1,
      name: 'Today'
    })
    const future = screen.getByRole('heading', { level: 1, name: 'Future' })
    expect(placing(future)).toEqual(placing(today))
  })
})
