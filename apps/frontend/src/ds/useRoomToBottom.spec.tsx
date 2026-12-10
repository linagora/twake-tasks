import { render, screen } from '@testing-library/react'
import { useRef, type ReactElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ScrollHostContext } from '@/ds/CrumbBar'
import { ROOM_TO_BOTTOM, useRoomToBottom } from '@/ds/useRoomToBottom'

function Pane(): ReactElement {
  const ref = useRef<HTMLDivElement>(null)
  useRoomToBottom(ref)
  return <div ref={ref} data-testid="pane" data-box="pane" />
}

/** The page's boxes, top and bottom in the window. */
function lay(boxes: Record<string, [number, number]>) {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
    function (this: Element) {
      const [top, bottom] = boxes[this.getAttribute('data-box') ?? ''] ?? [0, 0]
      return DOMRect.fromRect({
        x: 0,
        y: top,
        width: 800,
        height: bottom - top
      })
    }
  )
}

function scrollBox(clientHeight: number): HTMLElement {
  const host = document.createElement('div')
  host.dataset.box = 'host'
  Object.defineProperty(host, 'clientHeight', { value: clientHeight })
  document.body.append(host)
  return host
}

const page = (
  <div data-box="page">
    <div data-box="header" />
    <Pane />
    <div data-box="footer" />
  </div>
)

describe('useRoomToBottom', () => {
  beforeEach(() => {
    const style = document.createElement('style')
    style.textContent = '[data-box="page"] { padding-bottom: 16px }'
    document.head.append(style)
  })

  afterEach(() => {
    vi.restoreAllMocks()
    document.body.innerHTML = ''
    document.head.innerHTML = ''
  })

  it('gives a pane the room from its top to the bottom of the page, less what follows it', () => {
    lay({
      host: [64, 764],
      pane: [264, 600],
      footer: [600, 640],
      // Stretched down the page: only what follows the pane counts.
      page: [64, 764]
    })
    const host = scrollBox(700)

    render(<ScrollHostContext value={host}>{page}</ScrollHostContext>, {
      container: host
    })

    // 700 tall, the pane 200 down its content, 56 under it in the page.
    expect(
      screen.getByTestId('pane').style.getPropertyValue(ROOM_TO_BOTTOM)
    ).toBe('444px')
  })

  it('leaves less room under a taller header', () => {
    lay({
      host: [64, 764],
      pane: [312, 600],
      footer: [600, 640],
      page: [64, 656]
    })
    const host = scrollBox(700)

    render(<ScrollHostContext value={host}>{page}</ScrollHostContext>, {
      container: host
    })

    expect(
      screen.getByTestId('pane').style.getPropertyValue(ROOM_TO_BOTTOM)
    ).toBe('396px')
  })

  it('sets nothing out of a page, as in an embed', () => {
    render(page)

    expect(
      screen.getByTestId('pane').style.getPropertyValue(ROOM_TO_BOTTOM)
    ).toBe('')
  })
})
