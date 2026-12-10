import { use, useLayoutEffect } from 'react'
import type { RefObject } from 'react'

import { ScrollHostContext } from '@/ds/CrumbBar'

/** The CSS variable that holds the room, in pixels. */
export const ROOM_TO_BOTTOM = '--room-to-bottom'

const px = (value: string) => Number.parseFloat(value) || 0

const OUT_OF_FLOW = new Set(['absolute', 'fixed'])

/** The height a box takes in its parent's flow, its gap before it included. */
function inFlow(box: Element, gap: number): number {
  const style = getComputedStyle(box)
  if (OUT_OF_FLOW.has(style.position) || style.display === 'none') return 0
  return (
    gap +
    px(style.marginTop) +
    box.getBoundingClientRect().height +
    px(style.marginBottom)
  )
}

/**
 * What the page holds under the element, down to the end of its content: the
 * boxes after it and after each of its parents, their gaps, margins and
 * paddings. A parent stretched down the page adds nothing, or the room would
 * keep the height it was first given.
 */
function below(element: HTMLElement, host: HTMLElement): number {
  let room = 0
  let child: Element = element
  for (;;) {
    const parent = child.parentElement
    if (!parent) return room
    const style = getComputedStyle(parent)
    const gap = /flex|grid/.test(style.display) ? px(style.rowGap) : 0
    room += px(getComputedStyle(child).marginBottom)
    for (let next = child.nextElementSibling; next;) {
      room += inFlow(next, gap)
      next = next.nextElementSibling
    }
    room += px(style.paddingBottom)
    if (parent === host) return room
    room += px(style.borderBottomWidth)
    child = parent
  }
}

/**
 * Sets on the element the height that keeps the page it scrolls in from
 * scrolling too: from the element's top down to the bottom of the page's
 * scroll box, less what the page holds under it. A pane that scrolls on its
 * own, as the Gantt, then shows one scroll bar however tall the header
 * above it grows (a filter bar, a wrapped title). Out of a page's scroll box,
 * in an embed, the variable stays unset.
 */
export function useRoomToBottom(ref: RefObject<HTMLElement | null>): void {
  const host = use(ScrollHostContext)
  useLayoutEffect(() => {
    const element = ref.current
    if (!host || !element) return
    const measure = () => {
      const top =
        element.getBoundingClientRect().top -
        host.getBoundingClientRect().top +
        host.scrollTop
      const room = host.clientHeight - top - below(element, host)
      element.style.setProperty(ROOM_TO_BOTTOM, `${String(Math.floor(room))}px`)
    }
    measure()
    // `below` reads the style of every box under the element: at most once
    // a frame, however many scroll events the frame holds.
    let frame = 0
    const remeasure = () => {
      if (frame) return
      frame = requestAnimationFrame(() => {
        frame = 0
        measure()
      })
    }
    // A page that grew back scrolls home after the sizes were read.
    host.addEventListener('scroll', remeasure, { passive: true })
    // The scroll box follows the window; its content, the header above.
    const observer =
      typeof ResizeObserver === 'undefined'
        ? null
        : new ResizeObserver(remeasure)
    observer?.observe(host)
    for (const child of host.children) observer?.observe(child)
    return () => {
      host.removeEventListener('scroll', remeasure)
      observer?.disconnect()
      cancelAnimationFrame(frame)
    }
  }, [host, ref])
}
