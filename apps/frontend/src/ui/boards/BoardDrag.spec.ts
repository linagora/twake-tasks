import type {
  Active,
  ClientRect,
  DroppableContainer,
  Modifier
} from '@dnd-kit/core'
import { describe, expect, it } from 'vitest'

import { COLUMN } from '@/ds/Sortable'
import { atPointer, collisionsAfter, inWindow } from '@/ui/boards/BoardDrag'

const rect = (left: number, width: number): ClientRect => ({
  left,
  top: 100,
  width,
  height: 32,
  right: left + width,
  bottom: 132
})

const drag = (
  modifier: Modifier,
  {
    pointerX,
    previewLeft = 16,
    previewWidth,
    windowWidth,
    movedX = 0
  }: {
    pointerX: number
    previewLeft?: number
    previewWidth: number
    windowWidth: number
    movedX?: number
  }
) => {
  const preview = rect(previewLeft, previewWidth)
  const transform = modifier({
    activatorEvent: new MouseEvent('mousedown', {
      clientX: pointerX,
      clientY: 110
    }),
    active: null,
    activeNodeRect: null,
    containerNodeRect: null,
    draggingNodeRect: preview,
    over: null,
    overlayNodeRect: preview,
    scrollableAncestors: [],
    scrollableAncestorRects: [],
    windowRect: rect(0, windowWidth),
    transform: { x: movedX, y: 0, scaleX: 1, scaleY: 1 }
  })
  return preview.left + transform.x
}

describe('atPointer', () => {
  const move = (pointerX: number, previewWidth: number, windowWidth: number) =>
    drag(atPointer, { pointerX, previewWidth, windowWidth })

  it('puts the preview just right of the pointer', () => {
    expect(move(100, 200, 390)).toBe(108)
  })

  it('keeps the preview inside the window near its right edge', () => {
    expect(move(300, 200, 390)).toBe(182)
  })
})

describe('inWindow', () => {
  const card = { pointerX: 1000, previewLeft: 940, previewWidth: 264 }

  it('keeps the card where it was grabbed', () => {
    expect(drag(inWindow, { ...card, windowWidth: 1440, movedX: 100 })).toBe(
      1040
    )
  })

  it('keeps the card inside the window near its right edge', () => {
    expect(drag(inWindow, { ...card, windowWidth: 1440, movedX: 430 })).toBe(
      1176
    )
  })

  it('keeps the card inside the window near its left edge', () => {
    expect(drag(inWindow, { ...card, windowWidth: 1440, movedX: -1000 })).toBe(
      0
    )
  })

  it('does not move a card grabbed past the right edge of the window', () => {
    expect(drag(inWindow, { ...card, windowWidth: 1100 })).toBe(940)
  })

  it('does not move a card grabbed past the left edge of the window', () => {
    expect(
      drag(inWindow, { ...card, previewLeft: -40, windowWidth: 1440 })
    ).toBe(-40)
  })
})

describe('collisionsAfter', () => {
  const at = (left: number): ClientRect => ({
    ...rect(left, 200),
    top: 0,
    bottom: 32
  })
  const droppable = (id: string, type?: string): DroppableContainer => ({
    id,
    key: id,
    data: { current: type ? { type } : {} },
    disabled: false,
    node: { current: null },
    rect: { current: at(id.endsWith('b') ? 300 : 0) }
  })
  const over = (activeId: string, crossed: boolean, type?: string) => {
    const containers = [
      droppable(activeId, type),
      droppable(`${activeId}b`, type)
    ]
    const active = {
      id: activeId,
      data: { current: type ? { type } : {} },
      rect: { current: { initial: at(0), translated: at(300) } }
    } as Active
    return collisionsAfter(crossed, {
      active,
      collisionRect: at(300),
      droppableRects: new Map(
        containers.map(each => [each.id, each.rect.current ?? at(0)])
      ),
      droppableContainers: containers,
      pointerCoordinates: { x: 400, y: 16 }
    })[0]?.id
  }

  it('finds the card under the dragged one', () => {
    expect(over('a', false)).toBe('ab')
  })

  it('keeps a card that just changed column over itself', () => {
    expect(over('a', true)).toBe('a')
  })

  it('still moves a column that just changed place', () => {
    expect(over('column:a', true, COLUMN)).toBe('column:ab')
  })
})
