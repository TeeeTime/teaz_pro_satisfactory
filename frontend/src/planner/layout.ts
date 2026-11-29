/*
 * Positions the plan's tree for the canvas: the final product on the right,
 * its ingredients in columns to the left, down to the extractors. Each node's
 * height is computed from its content with the same row heights PlanNodeCard
 * uses, so the layout needs no DOM measuring.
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
    (node.kind === 'external' ? 0 : 1) // power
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
}

export interface TreeLayout {
  nodes: LaidOutNode[]
  edges: Edge[]
  bounds: { minX: number; minY: number; maxX: number; maxY: number }
}

export function layoutTree(root: PlanNode): TreeLayout {
  const nodes: LaidOutNode[] = []
  const edges: Edge[] = []
  const subtreeHeight = new Map<PlanNode, number>()

  function measure(n: PlanNode): number {
    const own = cardHeight(n)
    const kids = n.children.reduce((s, c) => s + measure(c), 0) + GAP_Y * Math.max(0, n.children.length - 1)
    const h = Math.max(own, kids)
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
    const kidsHeight =
      n.children.reduce((s, c) => s + subtreeHeight.get(c)!, 0) + GAP_Y * Math.max(0, n.children.length - 1)
    let y = top + (h - kidsHeight) / 2
    n.children.forEach((c, i) => {
      const child = place(c, depth + 1, y)
      edges.push({
        key: c.key,
        item: c.item,
        rate: c.rate,
        x1: child.x + child.width,
        y1: child.y + child.height / 2,
        x2: laid.x,
        y2: laid.y + 16 + ((height - 32) * (i + 1)) / (n.children.length + 1),
      })
      y += subtreeHeight.get(c)! + GAP_Y
    })
    return laid
  }

  const total = measure(root)
  place(root, 0, -total / 2)

  const bounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity }
  for (const n of nodes) {
    bounds.minX = Math.min(bounds.minX, n.x)
    bounds.minY = Math.min(bounds.minY, n.y)
    bounds.maxX = Math.max(bounds.maxX, n.x + n.width)
    bounds.maxY = Math.max(bounds.maxY, n.y + n.height)
  }
  return { nodes, edges, bounds }
}
