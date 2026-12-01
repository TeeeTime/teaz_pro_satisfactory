/*
 * Positions the plan's tree for the canvas: the final product on the right,
 * its ingredients in columns to the left, down to the extractors. Each node's
 * height is computed from its content with the same row heights PlanNodeCard
 * uses, so the layout needs no DOM measuring.
 *
 * Extracted raw resources aren't tree cards: each resource has one shared
 * extraction group, placed in a column left of the whole tree, level with
 * the lines it feeds, with a split edge to each of them.
 *
 * Byproducts get output cards like the final product, in its column (above
 * or below it, near the steps making them), with an edge from each source.
 *
 * Coordinates are anchored at the root (x = 0, vertical center y = 0), so a
 * recipe change that reshapes the tree doesn't move the view.
 *
 * Edges are routed orthogonally around the cards (see routeEdges).
 */
import type { PlanNode } from './plan'

export const CARD_WIDTH = 330
const GAP_X = 130
const GAP_Y = 28
/** Every card sits in a column at x = -col * PITCH. */
const PITCH = CARD_WIDTH + GAP_X

// Row heights, mirrored in PlanNodeCard.vue's CSS.
export const ROW = {
  padding: 10,
  header: 44,
  recipe: 34,
  line: 22,
}

export function cardHeight(node: PlanNode): number {
  const lines =
    Math.max(node.machines.length, node.kind === 'external' ? 1 : 0) +
    node.byproducts.length +
    (node.loopFallback ? 1 : 0) +
    ((node.consumers ?? 0) > 1 ? 1 : 0) + // "split to N lines"
    ((node.sources ?? 0) > 1 ? 1 : 0) + // "from N steps"
    (node.kind === 'external' ? 0 : 1) // power, or the byproduct's "what to do" hint
  // + 2: the 1px border on both sides (border-box).
  return ROW.padding * 2 + ROW.header + ROW.recipe + lines * ROW.line + 2
}

export interface LaidOutNode {
  node: PlanNode
  x: number
  y: number
  width: number
  height: number
}

export interface Edge {
  key: string
  item: string
  rate: number
  /** From the child's right edge... */
  x1: number
  y1: number
  /** ...to a port on the parent's left edge (one per input, spread out). */
  x2: number
  y2: number
  /** Split from an extraction group: the label sits at the consumer's end. */
  split?: boolean
  /** From a step to a byproduct output card. */
  byproduct?: boolean
  /** The routed polyline from (x1, y1) to (x2, y2), right angles only. */
  points: [number, number][]
}

type RawEdge = Omit<Edge, 'points'>

export interface TreeLayout {
  nodes: LaidOutNode[]
  edges: Edge[]
  bounds: { minX: number; minY: number; maxX: number; maxY: number }
}

export function layoutTree(root: PlanNode, extraction: PlanNode[], byproducts: PlanNode[] = []): TreeLayout {
  const nodes: LaidOutNode[] = []
  const edges: RawEdge[] = []
  const subtreeHeight = new Map<PlanNode, number>()
  /** Where each extracted resource enters the tree: parent ports. */
  const demands = new Map<string, { key: string; rate: number; x2: number; y2: number }[]>()
  const inTree = (n: PlanNode) => n.kind !== 'extract'
  const treeKids = (n: PlanNode) => n.children.filter(inTree)

  // A raw resource as the target: just its extraction group.
  if (!inTree(root)) {
    const group = extraction[0]
    const laid = group ? [{ node: group, x: 0, y: -cardHeight(group) / 2, width: CARD_WIDTH, height: cardHeight(group) }] : []
    return { nodes: laid, edges: [], bounds: boundsOf(laid) }
  }

  function measure(n: PlanNode): number {
    const own = cardHeight(n)
    const kids = treeKids(n)
    const kidsH = kids.reduce((s, c) => s + measure(c), 0) + GAP_Y * Math.max(0, kids.length - 1)
    const h = Math.max(own, kidsH)
    subtreeHeight.set(n, h)
    return h
  }

  function place(n: PlanNode, depth: number, top: number): LaidOutNode {
    const h = subtreeHeight.get(n)!
    const height = cardHeight(n)
    const laid: LaidOutNode = {
      node: n,
      x: -depth * (CARD_WIDTH + GAP_X),
      y: top + h / 2 - height / 2,
      width: CARD_WIDTH,
      height,
    }
    nodes.push(laid)
    const kids = treeKids(n)
    const kidsHeight = kids.reduce((s, c) => s + subtreeHeight.get(c)!, 0) + GAP_Y * Math.max(0, kids.length - 1)
    let y = top + (h - kidsHeight) / 2
    n.children.forEach((c, i) => {
      const portY = laid.y + 16 + ((height - 32) * (i + 1)) / (n.children.length + 1)
      if (!inTree(c)) {
        const list = demands.get(c.item) ?? []
        list.push({ key: c.key, rate: c.rate, x2: laid.x, y2: portY })
        demands.set(c.item, list)
        return
      }
      const child = place(c, depth + 1, y)
      edges.push({
        key: c.key,
        item: c.item,
        rate: c.rate,
        x1: child.x + child.width,
        y1: child.y + child.height / 2,
        x2: laid.x,
        y2: portY,
      })
      y += subtreeHeight.get(c)! + GAP_Y
    })
    return laid
  }

  const total = measure(root)
  place(root, 0, -total / 2)

  // Extraction column: left of the leftmost card, each group level with the
  // average of the ports it feeds, pushed down where they'd overlap.
  const columnX = Math.min(...nodes.map((n) => n.x)) - (CARD_WIDTH + GAP_X)
  const wanted = extraction
    .filter((g) => demands.has(g.item))
    .map((g) => {
      const ports = demands.get(g.item)!
      const height = cardHeight(g)
      return { g, height, y: ports.reduce((s, p) => s + p.y2, 0) / ports.length - height / 2 }
    })
    .sort((a, b) => a.y - b.y)
  let bottom = -Infinity
  for (const w of wanted) {
    const y = Math.max(w.y, bottom + GAP_Y)
    bottom = y + w.height
    const laid: LaidOutNode = { node: w.g, x: columnX, y, width: CARD_WIDTH, height: w.height }
    nodes.push(laid)
    const ports = demands.get(w.g.item)!
    ports.forEach((p, i) => {
      edges.push({
        key: p.key,
        item: w.g.item,
        rate: p.rate,
        x1: laid.x + laid.width,
        y1: laid.y + 16 + ((laid.height - 32) * (i + 1)) / (ports.length + 1),
        x2: p.x2,
        y2: p.y2,
        split: true,
      })
    })
  }

  placeByproducts(nodes, edges, byproducts)
  return { nodes, edges: routeEdges(nodes, edges), bounds: boundsOf(nodes) }
}

/**
 * Byproduct output cards in the final product's column: each wants to sit
 * level with the steps making it; those wanting to be above the product
 * stack upwards from it, the rest downwards.
 */
function placeByproducts(nodes: LaidOutNode[], edges: RawEdge[],byproducts: PlanNode[]) {
  const rootCard = nodes[0]
  if (!rootCard || !byproducts.length) return
  const treeCards = nodes.filter((n) => n.node.kind === 'recipe')
  const wanted = byproducts.map((b) => {
    const sources = treeCards.filter((n) => n.node.byproducts.some((x) => x.item === b.item))
    const height = cardHeight(b)
    const center = sources.length
      ? sources.reduce((s, n) => s + n.y + n.height - 16, 0) / sources.length
      : rootCard.y + rootCard.height
    return { b, sources, height, center }
  })
  const rootCenter = rootCard.y + rootCard.height / 2
  const placed: { laid: LaidOutNode; sources: LaidOutNode[] }[] = []

  const below = wanted.filter((w) => w.center >= rootCenter).sort((a, b) => a.center - b.center)
  let bottom = rootCard.y + rootCard.height
  for (const w of below) {
    const y = Math.max(w.center - w.height / 2, bottom + GAP_Y)
    bottom = y + w.height
    placed.push({ laid: { node: w.b, x: rootCard.x, y, width: CARD_WIDTH, height: w.height }, sources: w.sources })
  }
  const above = wanted.filter((w) => w.center < rootCenter).sort((a, b) => b.center - a.center)
  let top = rootCard.y
  for (const w of above) {
    const y = Math.min(w.center - w.height / 2, top - GAP_Y - w.height)
    top = y
    placed.push({ laid: { node: w.b, x: rootCard.x, y, width: CARD_WIDTH, height: w.height }, sources: w.sources })
  }

  for (const { laid, sources } of placed) {
    nodes.push(laid)
    sources.forEach((src, i) => {
      edges.push({
        key: `${src.node.key}>${laid.node.item}`,
        item: laid.node.item,
        rate: src.node.byproducts.find((x) => x.item === laid.node.item)!.rate,
        // Leaves the step low on its right side, below its main output.
        x1: src.x + src.width,
        y1: src.y + src.height - 16,
        x2: laid.x,
        y2: laid.y + 16 + ((laid.height - 32) * (i + 1)) / (sources.length + 1),
        byproduct: true,
      })
    })
  }
}

/*
 * Orthogonal edge routing. Every card sits in a column of the same width, so
 * the gaps between columns ("channels") never hold a card: vertical runs
 * there are always safe. An edge leaves its source's right side into one
 * channel and enters its target's left side from another; for each column in
 * between it crosses horizontally through a free gap in that column (between
 * two cards, or above/below all of them — so one always exists).
 *
 * Edges crossing the same gap get separate tracks, and edges whose vertical
 * runs overlap in a channel get separate lanes, so lines don't merge.
 */
const CLEAR = 8 // Distance kept from cards when crossing a column.
const TRACK = 8 // Spacing of edges crossing through the same gap.
const LANE = 12 // Max spacing of vertical lanes in a channel.
const LANE_INSET = 20 // Lanes keep off the channel's sides.

const colOf = (x: number) => Math.round(-x / PITCH)
const colX = (c: number) => -c * PITCH
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

function routeEdges(nodes: LaidOutNode[], raw: RawEdge[]): Edge[] {
  // Free vertical intervals of each column, top to bottom.
  const gapCache = new Map<number, [number, number][]>()
  const gaps = (col: number) => {
    let list = gapCache.get(col)
    if (!list) {
      const cards = nodes.filter((n) => colOf(n.x) === col).sort((a, b) => a.y - b.y)
      list = []
      let top = -Infinity
      for (const c of cards) {
        if (c.y - CLEAR > top) list.push([top, c.y - CLEAR])
        top = Math.max(top, c.y + c.height + CLEAR)
      }
      list.push([top, Infinity])
      gapCache.set(col, list)
    }
    return list
  }

  // Channel j lies between column j + 1 (left) and column j (right). Each
  // edge passes through channels `from`..`to`, crossing a column between two.
  const plans = raw.map((e) => {
    const from = colOf(e.x1 - CARD_WIDTH) - 1
    const to = colOf(e.x2)
    const step = from > to ? -1 : 1
    const channels: number[] = []
    for (let j = from; ; j += step) {
      channels.push(j)
      if (j === to) break
    }
    // Rightwards from channel j crosses column j; leftwards, column j + 1.
    const crossings = channels.slice(1).map((_, i) => channels[i]! + (step < 0 ? 0 : 1))
    /** The y of each horizontal: the exit, each crossing, the entry. */
    const ys: number[] = [e.y1]
    return { e, channels, crossings, ys }
  })
  type Plan = (typeof plans)[number]

  // Each crossing takes the gap costing the least detour on the way to y2,
  // going straight on where that's free (fewer bends).
  type Slot = { plan: Plan; index: number; pref: number }
  const slots = new Map<string, { gap: [number, number]; list: Slot[] }>()
  for (const plan of plans) {
    let cur = plan.e.y1
    plan.crossings.forEach((col, index) => {
      let best = { gi: 0, y: 0, cost: Infinity }
      gaps(col).forEach(([lo, hi], gi) => {
        for (const y of [clamp(cur, lo, hi), clamp(plan.e.y2, lo, hi)]) {
          const cost = Math.abs(cur - y) + Math.abs(y - plan.e.y2)
          if (cost < best.cost - 0.01) best = { gi, y, cost }
        }
      })
      const key = `${col}:${best.gi}`
      const slot = slots.get(key) ?? { gap: gaps(col)[best.gi]!, list: [] }
      slot.list.push({ plan, index, pref: best.y })
      slots.set(key, slot)
      cur = best.y
    })
  }

  // Separate tracks within each gap, as near their preferred y as fits.
  for (const { gap, list } of slots.values()) {
    const [lo, hi] = gap
    list.sort((a, b) => a.pref - b.pref || a.plan.e.y2 - b.plan.e.y2)
    const ys = list.map((s) => s.pref)
    const n = ys.length
    if (hi - lo < (n - 1) * TRACK) {
      for (let i = 0; i < n; i++) ys[i] = lo + ((hi - lo) * (i + 1)) / (n + 1)
    } else {
      for (let i = 1; i < n; i++) ys[i] = Math.max(ys[i]!, ys[i - 1]! + TRACK)
      ys[n - 1] = Math.min(ys[n - 1]!, hi)
      for (let i = n - 2; i >= 0; i--) ys[i] = Math.min(ys[i]!, ys[i + 1]! - TRACK)
    }
    list.forEach((s, i) => (s.plan.ys[s.index + 1] = ys[i]!))
  }
  for (const plan of plans) plan.ys.push(plan.e.y2)

  // Vertical runs per channel, with the horizontal stubs at their ends: each
  // stub reaches from the channel's left or right side to the run's lane.
  type Run = { plan: Plan; index: number; lo: number; hi: number; left: number[]; right: number[] }
  const runs = new Map<number, Run[]>()
  for (const plan of plans) {
    const { channels, crossings, ys } = plan
    channels.forEach((j, index) => {
      const a = ys[index]!
      const b = ys[index + 1]!
      // The source is left of the first channel, the target right of the last;
      // a crossing is on the right if it's column j, else on the left.
      const startRight = index > 0 && crossings[index - 1] === j
      const endRight = index === channels.length - 1 || crossings[index] === j
      const run: Run = { plan, index, lo: Math.min(a, b), hi: Math.max(a, b), left: [], right: [] }
      ;(startRight ? run.right : run.left).push(a)
      ;(endRight ? run.right : run.left).push(b)
      const list = runs.get(j) ?? []
      list.push(run)
      runs.set(j, list)
    })
  }

  // Lanes: runs overlapping vertically get different lanes, and where a stub
  // from the left meets one from the right at the same height, the left one's
  // lane comes first so the two stubs don't overlap.
  const laneOf = new Map<Plan, number[]>()
  const near = (a: number[], b: number[]) => a.some((y) => b.some((z) => Math.abs(y - z) < TRACK / 2))
  for (const [j, list] of runs) {
    list.sort((a, b) => a.lo - b.lo || a.hi - b.hi)
    const after = new Map<Run, Run[]>(list.map((r) => [r, list.filter((o) => o !== r && near(o.left, r.right))]))
    const lane = new Map<Run, number>()
    const lanes: Run[][] = []
    while (lane.size < list.length) {
      const todo = list.filter((r) => !lane.has(r))
      // The topmost run whose predecessors are placed (any, on a cycle).
      const r = todo.find((t) => after.get(t)!.every((o) => lane.has(o))) ?? todo[0]!
      let l = Math.max(0, ...after.get(r)!.map((o) => (lane.get(o) ?? -1) + 1))
      while (lanes[l]?.some((o) => o.lo - TRACK < r.hi && r.lo - TRACK < o.hi)) l++
      ;(lanes[l] ??= []).push(r)
      lane.set(r, l)
    }
    const left = colX(j + 1) + CARD_WIDTH + LANE_INSET
    const right = colX(j) - LANE_INSET
    const spacing = lanes.length > 1 ? Math.min(LANE, (right - left) / (lanes.length - 1)) : 0
    const start = (left + right) / 2 - (spacing * (lanes.length - 1)) / 2
    for (const r of list) {
      const xs = laneOf.get(r.plan) ?? []
      xs[r.index] = start + lane.get(r)! * spacing
      laneOf.set(r.plan, xs)
    }
  }

  return plans.map((plan) => {
    const { e, ys } = plan
    const xs = laneOf.get(plan)!
    const pts: [number, number][] = [[e.x1, e.y1]]
    xs.forEach((x, i) => pts.push([x, ys[i]!], [x, ys[i + 1]!]))
    pts.push([e.x2, e.y2])
    return { ...e, points: simplify(pts) }
  })
}

/** Drops repeated points and the middle of straight runs. */
function simplify(pts: [number, number][]): [number, number][] {
  const near = (a: number, b: number) => Math.abs(a - b) < 0.01
  const out: [number, number][] = []
  for (const p of pts) {
    const last = out[out.length - 1]
    if (last && near(last[0], p[0]) && near(last[1], p[1])) continue
    const prev = out[out.length - 2]
    if (prev && last) {
      const sameX = near(prev[0], last[0]) && near(last[0], p[0])
      const sameY = near(prev[1], last[1]) && near(last[1], p[1])
      if (sameX || sameY) out.pop()
    }
    out.push(p)
  }
  return out
}

function boundsOf(nodes: LaidOutNode[]) {
  const bounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity }
  for (const n of nodes) {
    bounds.minX = Math.min(bounds.minX, n.x)
    bounds.minY = Math.min(bounds.minY, n.y)
    bounds.maxX = Math.max(bounds.maxX, n.x + n.width)
    bounds.maxY = Math.max(bounds.maxY, n.y + n.height)
  }
  return bounds
}
