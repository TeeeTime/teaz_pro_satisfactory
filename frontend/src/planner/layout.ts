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
 */
import type { PlanNode } from './plan'

export const CARD_WIDTH = 330
const GAP_X = 110
const GAP_Y = 22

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
}

export interface TreeLayout {
  nodes: LaidOutNode[]
  edges: Edge[]
  bounds: { minX: number; minY: number; maxX: number; maxY: number }
}

export function layoutTree(root: PlanNode, extraction: PlanNode[], byproducts: PlanNode[] = []): TreeLayout {
  const nodes: LaidOutNode[] = []
  const edges: Edge[] = []
  const subtreeHeight = new Map<PlanNode, number>()
  /** Where each extracted resource enters the tree: parent ports. */
  const demands = new Map<string, { key: string; rate: number; x2: number; y2: number }[]>()
  const inTree = (n: PlanNode) => n.kind !== 'extract'
  const treeKids = (n: PlanNode) => n.children.filter(inTree)

  // A raw resource as the target: just its extraction group.
  if (!inTree(root)) {
    const group = extraction[0]
    const laid = group ? [{ node: group, x: 0, y: -cardHeight(group) / 2, width: CARD_WIDTH, height: cardHeight(group) }] : []
    return { nodes: laid, edges, bounds: boundsOf(laid) }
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
  return { nodes, edges, bounds: boundsOf(nodes) }
}

/**
 * Byproduct output cards in the final product's column: each wants to sit
 * level with the steps making it; those wanting to be above the product
 * stack upwards from it, the rest downwards.
 */
function placeByproducts(nodes: LaidOutNode[], edges: Edge[], byproducts: PlanNode[]) {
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
