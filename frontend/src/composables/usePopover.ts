import { computed, onBeforeUnmount, onMounted, ref, type CSSProperties } from 'vue'

/** Below this window width a popover is a bottom sheet instead. */
export const SHEET_BELOW = 640

/**
 * Placement of a popover next to the button that opened it: below it, or
 * above when there's more room there; on phones a sheet along the bottom
 * edge instead. Follows the window: on a resize or a phone turning, it
 * measures the button again (or switches between popover and sheet).
 */
export function usePopover(anchor: HTMLElement, width: number, roomBelow: number) {
  const viewport = ref({ w: window.innerWidth, h: window.innerHeight })
  let lastRect = anchor.getBoundingClientRect()

  let frame = 0
  function onResize() {
    viewport.value = { w: window.innerWidth, h: window.innerHeight }
    // The tree moves its cards after the resize event (its own ResizeObserver):
    // measure the button again once that has happened.
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => (viewport.value = { ...viewport.value }))
    })
  }
  onMounted(() => window.addEventListener('resize', onResize))
  onBeforeUnmount(() => {
    window.removeEventListener('resize', onResize)
    cancelAnimationFrame(frame)
  })

  const sheet = computed(() => viewport.value.w < SHEET_BELOW)

  const style = computed<CSSProperties | undefined>(() => {
    const { w, h } = viewport.value
    if (sheet.value) return undefined
    // A button that's gone (its card re-rendered) keeps its last place.
    if (anchor.isConnected) lastRect = anchor.getBoundingClientRect()
    const rect = lastRect
    const margin = 8
    const left = `${Math.min(Math.max(margin, rect.left), w - width - margin)}px`
    const below = h - rect.bottom
    return below > roomBelow || below > rect.top
      ? { width: `${width}px`, left, top: `${rect.bottom + 4}px`, maxHeight: `${below - margin - 4}px` }
      : { width: `${width}px`, left, bottom: `${h - rect.top + 4}px`, maxHeight: `${rect.top - margin - 4}px` }
  })

  return { sheet, style }
}
