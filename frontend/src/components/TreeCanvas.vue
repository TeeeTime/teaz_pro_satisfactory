<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Icon } from '@teeetime/teaz-pro-ui'
import PlanNodeCard from './PlanNodeCard.vue'
import { layoutTree } from '@/planner/layout'
import { fmtRate } from '@/planner/format'
import { isFluid } from '@/planner/gameData'
import type { PlanNode } from '@/planner/plan'

/*
 * The production tree on a pannable, zoomable canvas: drag anywhere to move
 * (one finger on touch), wheel or pinch to zoom around the pointer.
 * `fitKey` changing (a new item or a loaded line) fits the whole tree into
 * view; other changes (recipes, clocks, inputs) keep the current view.
 */
const props = defineProps<{
  root: PlanNode
  extraction: PlanNode[]
  byproducts: PlanNode[]
  purity: Record<string, string>
  fitKey: string
}>()

const emit = defineEmits<{
  pickRecipe: [node: PlanNode, anchor: HTMLElement]
  pickClock: [node: PlanNode, anchor: HTMLElement]
}>()

const layout = computed(() => layoutTree(props.root, props.extraction, props.byproducts))

const viewport = ref<HTMLElement>()
const view = ref({ x: 0, y: 0, k: 1 })
const MIN_K = 0.08
const MAX_K = 2.5

const clamp = (k: number) => Math.min(MAX_K, Math.max(MIN_K, k))

/** The automatic view on screen, until the user pans or zooms; a resize redoes it. */
let autoView: 'initial' | 'fit' | null = null

function zoomAt(k: number, cx: number, cy: number) {
  const v = view.value
  const next = clamp(k)
  view.value = { x: cx - ((cx - v.x) * next) / v.k, y: cy - ((cy - v.y) * next) / v.k, k: next }
  autoView = null
}

function panBy(dx: number, dy: number) {
  view.value = { ...view.value, x: view.value.x + dx, y: view.value.y + dy }
  autoView = null
}

function zoomBy(factor: number) {
  const el = viewport.value!
  zoomAt(view.value.k * factor, el.clientWidth / 2, el.clientHeight / 2)
}

function fit() {
  const el = viewport.value
  if (!el) return
  const { minX, minY, maxX, maxY } = layout.value.bounds
  const pad = 40
  const w = maxX - minX
  const h = maxY - minY
  const k = clamp(Math.min((el.clientWidth - pad * 2) / w, (el.clientHeight - pad * 2) / h, 1))
  view.value = {
    k,
    x: (el.clientWidth - w * k) / 2 - minX * k,
    y: (el.clientHeight - h * k) / 2 - minY * k,
  }
  autoView = 'fit'
}

defineExpose({ fit })

/** Below this width, a fitted tree is too small to read or tap. */
const PHONE = 640
/** Zoom a phone opens a line at: cards readable, their buttons tappable. */
const PHONE_K = 0.8

/**
 * Where a new line opens. With room, the whole tree; on a phone, the final
 * product at a readable size on the right edge, with its inputs to the left
 * to pan to. "Fit" still shows the whole tree.
 */
function initialView() {
  const el = viewport.value
  if (!el) return
  const { minX, maxX, minY, maxY } = layout.value.bounds
  const pad = 40
  const fitK = Math.min((el.clientWidth - pad * 2) / (maxX - minX), (el.clientHeight - pad * 2) / (maxY - minY), 1)
  const root = layout.value.nodes.find(
    (n) => n.node === props.root || (props.root.kind === 'extract' && n.node.item === props.root.item),
  )
  if (el.clientWidth >= PHONE || fitK >= PHONE_K || !root) fit()
  else {
    const k = Math.min(PHONE_K, (el.clientWidth - 24) / root.width)
    view.value = {
      k,
      x: el.clientWidth - 12 - (root.x + root.width) * k,
      y: el.clientHeight / 2 - (root.y + root.height / 2) * k,
    }
  }
  autoView = 'initial'
}

/*
 * On a resize (a phone turning, a panel opening, the window changing): an
 * automatic view is redone for the new size; a view the user moved keeps
 * what was in the middle of the screen in the middle.
 */
let size = { w: 0, h: 0 }
const resizeObserver = new ResizeObserver(() => {
  const el = viewport.value
  if (!el) return
  const next = { w: el.clientWidth, h: el.clientHeight }
  if (size.w && size.h && (next.w !== size.w || next.h !== size.h)) {
    if (autoView === 'initial') initialView()
    else if (autoView === 'fit') fit()
    else view.value = { ...view.value, x: view.value.x + (next.w - size.w) / 2, y: view.value.y + (next.h - size.h) / 2 }
  }
  size = next
})
onMounted(() => resizeObserver.observe(viewport.value!))
onBeforeUnmount(() => resizeObserver.disconnect())

watch(
  () => props.fitKey,
  () => requestAnimationFrame(initialView),
)
onMounted(() => requestAnimationFrame(initialView))

function onWheel(e: WheelEvent) {
  e.preventDefault()
  const rect = viewport.value!.getBoundingClientRect()
  // Trackpad pinch arrives as ctrl+wheel with small deltas; scale those up.
  const delta = e.ctrlKey ? e.deltaY * 8 : e.deltaY
  zoomAt(view.value.k * Math.exp(-delta * 0.0015), e.clientX - rect.left, e.clientY - rect.top)
}

// --- dragging and pinching
/*
 * A press starting on a card's button is a tap until it moves past
 * DRAG_SLOP or a second finger joins: then it pans or pinches, and the
 * button's click is swallowed. So gestures work from anywhere on the tree,
 * which on a phone is mostly buttons.
 */
const DRAG_SLOP = 6
const pointers = new Map<number, { x: number; y: number }>()
let pressStart: { x: number; y: number } | null = null
let pinchStart: { dist: number; k: number } | null = null
const dragging = ref(false)
let swallowClick = false

function startDrag() {
  if (dragging.value) return
  dragging.value = true
  swallowClick = true
  for (const id of pointers.keys()) {
    try {
      viewport.value!.setPointerCapture(id)
    } catch {
      // Pointer already gone.
    }
  }
}

function onPointerDown(e: PointerEvent) {
  if (e.button !== 0 && e.pointerType === 'mouse') return
  if (!pointers.size) {
    swallowClick = false
    pressStart = { x: e.clientX, y: e.clientY }
  }
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
  // Off the buttons, dragging starts right away; a second finger always pinches.
  if (pointers.size === 2 || !(e.target as HTMLElement).closest('button, a, input, select')) startDrag()
  if (pointers.size === 2) {
    const [a, b] = [...pointers.values()]
    pinchStart = { dist: Math.hypot(a!.x - b!.x, a!.y - b!.y), k: view.value.k }
  }
}

function onClickCapture(e: MouseEvent) {
  if (!swallowClick) return
  swallowClick = false
  e.stopPropagation()
  e.preventDefault()
}

function onPointerMove(e: PointerEvent) {
  const last = pointers.get(e.pointerId)
  if (!last) return
  const current = { x: e.clientX, y: e.clientY }
  if (!dragging.value) {
    if (!pressStart || Math.hypot(current.x - pressStart.x, current.y - pressStart.y) < DRAG_SLOP) return
    startDrag()
  }
  if (pointers.size === 1) {
    panBy(current.x - last.x, current.y - last.y)
  }
  pointers.set(e.pointerId, current)
  if (pointers.size === 2 && pinchStart) {
    const [a, b] = [...pointers.values()]
    const rect = viewport.value!.getBoundingClientRect()
    const dist = Math.hypot(a!.x - b!.x, a!.y - b!.y)
    zoomAt((pinchStart.k * dist) / pinchStart.dist, (a!.x + b!.x) / 2 - rect.left, (a!.y + b!.y) / 2 - rect.top)
  }
}

function onPointerUp(e: PointerEvent) {
  pointers.delete(e.pointerId)
  if (pointers.size < 2) pinchStart = null
  if (!pointers.size) {
    dragging.value = false
    pressStart = null
    // The click (if any) follows pointerup right away; a later one, e.g. from the keyboard, goes through.
    setTimeout(() => (swallowClick = false))
  }
}

function onKey(e: KeyboardEvent) {
  if ((e.target as HTMLElement).closest('input, select, textarea')) return
  const step = 60
  const moves: Record<string, [number, number]> = {
    ArrowLeft: [step, 0],
    ArrowRight: [-step, 0],
    ArrowUp: [0, step],
    ArrowDown: [0, -step],
  }
  if (moves[e.key]) {
    const [dx, dy] = moves[e.key]!
    panBy(dx, dy)
    e.preventDefault()
  } else if (e.key === '+' || e.key === '=') zoomBy(1.2)
  else if (e.key === '-') zoomBy(1 / 1.2)
  else if (e.key === '0') fit()
}

// Wheel must be non-passive to prevent page zoom/scroll.
onMounted(() => viewport.value!.addEventListener('wheel', onWheel, { passive: false }))
onBeforeUnmount(() => viewport.value?.removeEventListener('wheel', onWheel))

/** The routed right-angle polyline, with slightly rounded corners. */
function edgePath(points: [number, number][]): string {
  const R = 6
  const [first, ...rest] = points
  let d = `M${first![0]},${first![1]}`
  rest.forEach((p, i) => {
    const next = rest[i + 1]
    if (!next) {
      d += ` L${p[0]},${p[1]}`
      return
    }
    const prev = points[i]!
    const r = Math.min(R, Math.hypot(p[0] - prev[0], p[1] - prev[1]) / 2, Math.hypot(next[0] - p[0], next[1] - p[1]) / 2)
    const toward = (q: [number, number]) => {
      const len = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1
      return `${p[0] + ((q[0] - p[0]) * r) / len},${p[1] + ((q[1] - p[1]) * r) / len}`
    }
    d += ` L${toward(prev)} Q${p[0]},${p[1]} ${toward(next)}`
  })
  return d
}
</script>

<template>
  <div
    ref="viewport"
    class="canvas"
    :class="{ 'is-dragging': dragging }"
    tabindex="0"
    aria-label="Production tree. Drag to move, scroll to zoom, arrow keys to pan, plus and minus to zoom, 0 to fit."
    @pointerdown="onPointerDown"
    @pointermove="onPointerMove"
    @pointerup="onPointerUp"
    @pointercancel="onPointerUp"
    @click.capture="onClickCapture"
    @keydown="onKey"
  >
    <div class="canvas__layer" :style="{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.k})` }">
      <svg class="canvas__edges" aria-hidden="true">
        <path
          v-for="e in layout.edges"
          :key="e.key"
          :d="edgePath(e.points)"
          class="canvas__edge"
          :class="{ 'canvas__edge--fluid': isFluid(e.item), 'canvas__edge--byproduct': e.byproduct }"
        />
        <!-- Labels after all lines, so no line runs over one. -->
        <g v-for="e in layout.edges" :key="`${e.key}:label`">
          <text v-if="e.split" :x="e.x2 - 8" :y="e.y2 - 5" text-anchor="end" class="canvas__label">
            {{ fmtRate(e.rate) }}/min
          </text>
          <text v-else-if="e.byproduct" :x="e.x1 + 8" :y="e.y1 + 14" class="canvas__label canvas__label--byproduct">
            {{ fmtRate(e.rate) }}/min
          </text>
          <text v-else :x="e.x1 + 8" :y="e.y1 - 6" class="canvas__label">{{ fmtRate(e.rate) }}/min</text>
        </g>
      </svg>
      <PlanNodeCard
        v-for="n in layout.nodes"
        :key="n.node.key"
        :node="n.node"
        :purity="purity[n.node.item]"
        :is-root="n.node === root || (root.kind === 'extract' && n.node.item === root.item)"
        :style="{ left: `${n.x}px`, top: `${n.y}px`, width: `${n.width}px`, height: `${n.height}px` }"
        @pick-recipe="(node, anchor) => emit('pickRecipe', node, anchor)"
        @pick-clock="(node, anchor) => emit('pickClock', node, anchor)"
      />
    </div>

    <div class="canvas__controls" @pointerdown.stop>
      <button type="button" class="canvas__btn" title="Zoom in (+)" @click="zoomBy(1.25)">
        <Icon name="plus" />
      </button>
      <span class="canvas__zoom">{{ Math.round(view.k * 100) }}%</span>
      <button type="button" class="canvas__btn" title="Zoom out (-)" @click="zoomBy(1 / 1.25)">
        <Icon name="minus" />
      </button>
      <button type="button" class="canvas__btn canvas__btn--text" title="Fit the whole line (0)" @click="fit">Fit</button>
    </div>
  </div>
</template>

<style scoped>
.canvas {
  position: relative;
  width: 100%;
  height: 100%;
  overflow: hidden;
  cursor: grab;
  touch-action: none;
  user-select: none;
  outline: none;
  background-color: var(--color-bg);
  background-image: radial-gradient(var(--color-border) 1px, transparent 1px);
  background-size: 24px 24px;
}

.canvas:focus-visible {
  box-shadow: inset 0 0 0 2px var(--color-accent);
}

.canvas.is-dragging {
  cursor: grabbing;
}

.canvas__layer {
  position: absolute;
  top: 0;
  left: 0;
  transform-origin: 0 0;
}

.canvas__edges {
  position: absolute;
  top: 0;
  left: 0;
  width: 1px;
  height: 1px;
  overflow: visible;
}

.canvas__edge {
  fill: none;
  stroke: var(--color-text-secondary);
  stroke-width: 1.5;
  opacity: 0.6;
}

/* Pipes vs. belts. */
.canvas__edge--fluid {
  stroke: var(--color-accent);
  stroke-dasharray: 6 4;
  opacity: 0.9;
}

/* Byproducts: something to take care of. */
.canvas__edge--byproduct {
  stroke: var(--color-content-orange);
  opacity: 0.9;
}

.canvas__label--byproduct {
  fill: var(--color-content-orange);
}

.canvas__label {
  /* A halo in the background color keeps labels readable over crossing lines. */
  paint-order: stroke;
  stroke: var(--color-bg);
  stroke-width: 4px;
  stroke-linejoin: round;
  fill: var(--color-text-secondary);
  font-size: 11px;
  font-family: var(--font-sans);
}

.canvas__controls {
  position: absolute;
  right: 12px;
  bottom: 12px;
  display: flex;
  align-items: center;
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  box-shadow: 0 2px 8px var(--color-shadow);
  cursor: default;
}

.canvas__btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 36px;
  height: 36px;
  padding: 0 8px;
  border: 0;
  background: transparent;
  color: var(--color-text-primary);
  font: inherit;
  cursor: pointer;
}

.canvas__btn:hover {
  background: var(--color-surface-hover);
}

.canvas__btn :deep(svg) {
  width: 16px;
  height: 16px;
}

.canvas__btn--text {
  border-left: 1px solid var(--color-border);
  font-size: 0.85rem;
}

.canvas__zoom {
  min-width: 44px;
  text-align: center;
  font-size: 0.8rem;
  font-variant-numeric: tabular-nums;
  color: var(--color-text-secondary);
}
</style>
