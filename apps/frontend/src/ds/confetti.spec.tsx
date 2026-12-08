import { Button, Drawer } from '@linagora/twake-mui'
import { fireEvent, screen } from '@testing-library/react'
import { useState, type ReactElement } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { throwConfetti } from '@/ds/confetti'
import { ReactionPicker } from '@/ds/ReactionPicker'
import { renderWithProviders } from '@/testing/renderWithProviders'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  document.querySelectorAll('canvas').forEach(canvas => {
    canvas.remove()
  })
})

function Picker(): ReactElement {
  return (
    <ReactionPicker
      quick={[{ unicode: '🎉', label: 'party popper' }]}
      mine={new Set()}
      labels={{ open: 'Add a reaction', quick: 'Usual', more: 'More' }}
      picker={{
        labels: {
          open: 'Emoji',
          search: 'Search',
          list: 'All',
          none: 'None'
        },
        search: () => []
      }}
      onReact={throwConfetti}
    />
  )
}

function PickerInDrawer(): ReactElement {
  const [open, setOpen] = useState(true)
  return (
    <Drawer open={open} anchor="right">
      <Picker />
      <Button
        onClick={() => {
          setOpen(false)
        }}
      >
        Close panel
      </Button>
    </Drawer>
  )
}

function stubAnimation(): FrameRequestCallback[] {
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
  const context: Partial<CanvasRenderingContext2D> = {
    clearRect: () => undefined,
    save: () => undefined,
    translate: () => undefined,
    rotate: () => undefined,
    fillRect: () => undefined,
    restore: () => undefined
  }
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
    context as CanvasRenderingContext2D
  )
  const frames: FrameRequestCallback[] = []
  vi.stubGlobal('requestAnimationFrame', (frame: FrameRequestCallback) => {
    frames.push(frame)
    return frames.length
  })
  return frames
}

async function throwFromPicker(): Promise<FrameRequestCallback[]> {
  fireEvent.click(await screen.findByRole('button', { name: 'Add a reaction' }))
  const tada = await screen.findByRole('button', { name: 'party popper' })
  const frames = stubAnimation()
  fireEvent.click(tada)
  frames.shift()?.(performance.now())
  return frames
}

describe('throwConfetti', () => {
  it('keeps the canvas hidden from assistive technology when thrown from a closing popover', async () => {
    renderWithProviders(<Picker />)
    await throwFromPicker()

    const canvas = document.querySelector('body > canvas')
    expect(canvas).not.toBeNull()
    expect(canvas).toHaveAttribute('aria-hidden', 'true')
  })

  it('keeps the canvas hidden when the drawer around the picker closes while it falls', async () => {
    renderWithProviders(<PickerInDrawer />)
    const frames = await throwFromPicker()

    fireEvent.click(screen.getByRole('button', { name: 'Close panel' }))
    frames.shift()?.(performance.now())

    expect(document.querySelector('body > canvas')).toHaveAttribute(
      'aria-hidden',
      'true'
    )
  })
})
