import { useLayoutEffect, type RefObject } from 'react'

const viewKey = (id: string, view: string): string => `liftink:note-view:${view}:${id}`

export function readNoteView<T>(id: string, view: string, valid: (value: T) => boolean): T | null {
  try {
    const value = JSON.parse(localStorage.getItem(viewKey(id, view)) ?? 'null') as T | null
    return value !== null && valid(value) ? value : null
  } catch {
    return null
  }
}

export function saveNoteView<T>(id: string, view: string, value: T): void {
  try {
    localStorage.setItem(viewKey(id, view), JSON.stringify(value))
  } catch {
    // View state is optional and must not interrupt document editing.
  }
}

export type CanvasPosition = { pageId: string; pageIndex: number; offset: number; left: number; zoom: number }

export function readCanvasPosition(id: string): CanvasPosition | null {
  return readNoteView<CanvasPosition>(id, 'canvas', (value) => typeof value.pageId === 'string' &&
    Number.isInteger(value.pageIndex) && value.pageIndex >= 0 && Number.isFinite(value.offset) &&
    Math.abs(value.offset) <= 1 && Number.isFinite(value.left) && value.left >= 0 &&
    Number.isFinite(value.zoom) && value.zoom >= 0.25 && value.zoom <= 4)
}

export function visiblePaper(scroll: HTMLElement): { paper: HTMLElement; index: number } | null {
  const papers = scroll.children
  if (!papers.length) return null
  const y = scroll.getBoundingClientRect().top + Math.min(scroll.clientHeight / 3, 120)
  let first = 0
  let last = papers.length - 1
  while (first < last) {
    const middle = Math.floor((first + last) / 2)
    if (papers[middle].getBoundingClientRect().bottom > y) last = middle
    else first = middle + 1
  }
  const paper = papers[first]
  return paper instanceof HTMLElement && paper.dataset.page ? { paper, index: first } : null
}

export function useRememberedTextScroll(id: string, ready: boolean, scrollRef: RefObject<HTMLDivElement | null>): void {
  useLayoutEffect(() => {
    const scroll = scrollRef.current
    const content = scroll?.firstElementChild
    if (!ready || !scroll || !content) return
    const position = readNoteView<number>(id, 'text', (value) => Number.isFinite(value) && value >= 0)
    let restoring = position !== null
    let timer: number | undefined
    const save = (): void => {
      if (!restoring) saveNoteView(id, 'text', scroll.scrollTop)
    }
    const scrolled = (): void => {
      window.clearTimeout(timer)
      timer = window.setTimeout(save, 150)
    }
    const observer = new ResizeObserver(() => restore())
    const restore = (): void => {
      if (!restoring || position === null) return
      scroll.scrollTop = position
      if (Math.abs(scroll.scrollTop - position) < 1) stopRestoring()
    }
    const stopRestoring = (): void => {
      restoring = false
      observer.disconnect()
    }
    observer.observe(content)
    restore()
    scroll.addEventListener('scroll', scrolled)
    scroll.addEventListener('wheel', stopRestoring, { passive: true })
    scroll.addEventListener('pointerdown', stopRestoring)
    scroll.addEventListener('keydown', stopRestoring)
    window.addEventListener('pagehide', save)
    return () => {
      window.clearTimeout(timer)
      save()
      stopRestoring()
      scroll.removeEventListener('scroll', scrolled)
      scroll.removeEventListener('wheel', stopRestoring)
      scroll.removeEventListener('pointerdown', stopRestoring)
      scroll.removeEventListener('keydown', stopRestoring)
      window.removeEventListener('pagehide', save)
    }
  }, [id, ready, scrollRef])
}
