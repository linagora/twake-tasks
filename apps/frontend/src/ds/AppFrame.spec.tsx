import { screen } from '@testing-library/react'
import { useContext, type ReactElement } from 'react'
import { createPortal } from 'react-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { AppFrame } from '@/ds/AppFrame'
import { PanelHostContext } from '@/ds/SidePanel'
import { renderWithProviders } from '@/testing/renderWithProviders'

describe('AppFrame', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('renders without leaking style props to the DOM', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)

    renderWithProviders(
      <AppFrame
        topBar={<header>Top</header>}
        sidebar={<nav>Side</nav>}
        menu={{ label: 'Menu', open: false, setOpen: () => undefined }}
        fab={null}
        skipLabel="Skip to content"
      >
        <p>Body</p>
      </AppFrame>
    )

    expect(await screen.findByText('Body')).toBeInTheDocument()
    expect(error).not.toHaveBeenCalled()
  })

  it('keeps the scrollbar gutter on a page that fits, as on one that scrolls', async () => {
    renderWithProviders(
      <AppFrame
        topBar={<header>Top</header>}
        sidebar={<nav>Side</nav>}
        menu={{ label: 'Menu', open: false, setOpen: () => undefined }}
        fab={null}
        skipLabel="Skip to content"
      >
        <p>Body</p>
      </AppFrame>
    )

    expect((await screen.findByText('Body')).parentElement).toHaveStyle({
      overflow: 'auto',
      scrollbarGutter: 'stable'
    })
  })

  it('opens a task under the top bar, which stays in reach', async () => {
    function OpenTask(): ReactElement | null {
      const host = useContext(PanelHostContext)
      return host && createPortal(<div>Task</div>, host)
    }

    renderWithProviders(
      <AppFrame
        topBar={<header>Top</header>}
        sidebar={<nav>Side</nav>}
        menu={{ label: 'Menu', open: false, setOpen: () => undefined }}
        fab={null}
        skipLabel="Skip to content"
      >
        <OpenTask />
      </AppFrame>
    )

    const host = (await screen.findByText('Task')).parentElement
    expect(host).toHaveStyle({ position: 'absolute', top: '0px' })
    expect(host?.parentElement).toHaveStyle({ position: 'relative' })
    expect(host?.parentElement).not.toContainElement(screen.getByText('Top'))
    expect(host?.parentElement).toContainElement(screen.getByText('Side'))
  })
})
