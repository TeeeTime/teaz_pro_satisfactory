/*
 * Turns a PlanConfig (what the user chose) into a Plan (the production tree
 * with machine counts, clock speeds, power and totals).
 *
 * The tree is a pure tree: an intermediate needed by two consumers gets two
 * separate sub-chains. Rates are per minute. The base rate is one fully
 * loaded final machine (at the max clock when overclocking is on); input
 * limits then scale the whole line to the tightest of them.
 */
import {
  CRUDE_OIL,
  EXTRACT,
  MAX_CLOCK,
  NITROGEN,
  OIL_EXTRACTOR,
  PURITY_FACTOR,
  WATER,
  WATER_EXTRACTOR,
  WELL_EXTRACTOR,
  amountOf,
  defaultRecipe,
  game,
  isResource,
  perMinute,
  powerAt,
  recipePower,
  recipesFor,
  type MinerId,
  type Purity,
} from './gameData'

export type Goal = 'resources' | 'machines' | 'power'

/** Everything a saved production line stores. Keep backwards compatible: it's in users' libraries. */
export interface PlanConfig {
  version: 1
  /** Target item. */
  item: string
  /** Recipe per item, only where it differs from the default. */
  recipes: Record<string, string>
  overclock: boolean
  /** Max clock in percent when overclocking (101-250). */
  maxClock: number
  miner: MinerId
  /** Node purity per raw resource; missing = normal. */
  purity: Record<string, Purity>
  /** Available input per leaf item (raw resource or external input), per minute. */
  limits: Record<string, number>
  goal: Goal
}

export function newConfig(item: string, previous?: PlanConfig): PlanConfig {
  return {
    version: 1,
    item,
    // Recipe and clock preferences carry over when switching items; limits don't.
    recipes: previous ? { ...previous.recipes } : {},
    overclock: previous?.overclock ?? false,
    maxClock: previous?.maxClock ?? MAX_CLOCK,
    miner: previous?.miner ?? 'Build_MinerMk2_C',
    purity: previous ? { ...previous.purity } : {},
    limits: {},
    goal: previous?.goal ?? 'resources',
  }
}

/** Fills in fields a stored config may lack (older saves, hand-edited JSON). */
export function normalizeConfig(c: Partial<PlanConfig> & { item: string }): PlanConfig {
  const base = newConfig(c.item)
  return {
    ...base,
    ...c,
    version: 1,
    recipes: { ...(c.recipes ?? {}) },
    purity: { ...(c.purity ?? {}) },
    limits: { ...(c.limits ?? {}) },
    maxClock: Math.min(MAX_CLOCK, Math.max(100, Number(c.maxClock) || MAX_CLOCK)),
  }
}

export interface MachineGroup {
  count: number
  /** Percent. */
  clock: number
}

export type NodeKind = 'recipe' | 'extract' | 'external'

export interface PlanNode {
  /** Stable within one plan: the path of child indices from the root ("0.2.1"). */
  key: string
  item: string
  /** What this node delivers to its parent (or as the final output), per minute. */
  rate: number
  kind: NodeKind
  recipe?: string
  building?: string
  /** Full machines first, then at most one partly loaded machine. */
  machines: MachineGroup[]
  machineCount: number
  power: number
  shards: number
  /** Per minute, for this node's machines in total. */
  inputs: { item: string; rate: number }[]
  byproducts: { item: string; rate: number }[]
  children: PlanNode[]
  /**
   * The chosen recipe would loop back to an item this branch is already
   * making (e.g. Unpackage Fuel under Packaged Fuel), so another one is used.
   */
  loopFallback?: { chosen: string }
}

export interface LeafTotal {
  item: string
  rate: number
  kind: 'extract' | 'external'
  limit?: number
  /** This input's limit is the one the line is scaled to. */
  bottleneck: boolean
}

export interface BuildingTotal {
  building: string
  count: number
  /** Machines not running at the max clock (the one partly loaded machine per step). */
  partial: number
  power: number
}

export interface Plan {
  root: PlanNode
  /** Final output per minute. */
  rate: number
  /** Output of one fully loaded final machine. */
  baseRate: number
  leaves: LeafTotal[]
  buildings: BuildingTotal[]
  byproducts: { item: string; rate: number }[]
  power: number
  shards: number
  machines: number
  nodes: number
}

const EPS = 1e-9
/** Guards against runaway recursion; real chains are < 20 deep. */
const MAX_DEPTH = 40

export function maxClockOf(config: PlanConfig): number {
  return config.overclock ? config.maxClock : 100
}

/** Which extractor a raw resource uses, and its output per machine at 100%. */
export function extractorFor(item: string, config: PlanConfig): { building: string; perMachine: number } {
  const purity = PURITY_FACTOR[config.purity[item] ?? 'normal']
  const building =
    item === WATER ? WATER_EXTRACTOR : item === CRUDE_OIL ? OIL_EXTRACTOR : item === NITROGEN ? WELL_EXTRACTOR : config.miner
  const base = game.buildings[building]!.extractRate!
  return { building, perMachine: base * (item === WATER ? 1 : purity) }
}

/** Splits a rate into full machines at maxClock plus one partly loaded machine. */
export function splitMachines(rate: number, perMachine: number, maxClock: number): MachineGroup[] {
  if (rate <= EPS || perMachine <= 0) return []
  const capacity = (perMachine * maxClock) / 100
  const exact = rate / capacity
  const full = Math.floor(exact + EPS)
  const rest = rate - full * capacity
  const groups: MachineGroup[] = []
  if (full > 0) groups.push({ count: full, clock: maxClock })
  if (rest / capacity > 1e-6) groups.push({ count: 1, clock: (rest / perMachine) * 100 })
  return groups
}

export function shardsFor(clock: number): number {
  return clock > 100 + EPS ? Math.ceil((clock - 100) / 50 - EPS) : 0
}

function machineStats(groups: MachineGroup[], basePower: number, exponent: number) {
  let count = 0
  let power = 0
  let shards = 0
  for (const g of groups) {
    count += g.count
    power += g.count * powerAt(basePower, exponent, g.clock)
    shards += g.count * shardsFor(g.clock)
  }
  return { count, power, shards }
}

/** The recipe actually used for `item` below `path`: the chosen one unless it would loop. */
function resolveRecipe(item: string, config: PlanConfig, path: Set<string>): { recipe: string | null; chosen: string | null } {
  const chosen = config.recipes[item] ?? defaultRecipe(item)
  const loops = (id: string) => game.recipes[id]!.in.some((a) => a.item === item || path.has(a.item))
  const candidates = [chosen, defaultRecipe(item), ...recipesFor(item)]
  for (const id of candidates) {
    if (id === null) continue
    if (id === EXTRACT || !loops(id)) return { recipe: id, chosen }
  }
  return { recipe: null, chosen }
}

function buildNode(item: string, rate: number, config: PlanConfig, path: Set<string>, key: string): PlanNode {
  const node: PlanNode = {
    key,
    item,
    rate,
    kind: 'external',
    machines: [],
    machineCount: 0,
    power: 0,
    shards: 0,
    inputs: [],
    byproducts: [],
    children: [],
  }
  const maxClock = maxClockOf(config)
  const { recipe, chosen } = path.size > MAX_DEPTH ? { recipe: null, chosen: null } : resolveRecipe(item, config, path)
  if (recipe && chosen && recipe !== chosen) node.loopFallback = { chosen }

  if (recipe === EXTRACT && isResource(item)) {
    const { building, perMachine } = extractorFor(item, config)
    const b = game.buildings[building]!
    node.kind = 'extract'
    node.building = building
    node.machines = splitMachines(rate, perMachine, maxClock)
    Object.assign(node, statsOf(node.machines, b.power, b.powerExponent))
    return node
  }
  if (!recipe) return node

  const r = game.recipes[recipe]!
  const out = amountOf(r.out, item)
  node.kind = 'recipe'
  node.recipe = recipe
  node.building = r.building
  node.machines = splitMachines(rate, perMinute(recipe, item), maxClock)
  Object.assign(node, statsOf(node.machines, recipePower(recipe), game.buildings[r.building]?.powerExponent ?? 1.321929))
  node.inputs = r.in.map((a) => ({ item: a.item, rate: (rate * a.amount) / out }))
  node.byproducts = r.out.filter((a) => a.item !== item).map((a) => ({ item: a.item, rate: (rate * a.amount) / out }))

  const childPath = new Set(path).add(item)
  node.children = node.inputs.map((input, i) => buildNode(input.item, input.rate, config, childPath, `${key}.${i}`))
  return node
}

function statsOf(groups: MachineGroup[], basePower: number, exponent: number) {
  const { count, power, shards } = machineStats(groups, basePower, exponent)
  return { machineCount: count, power, shards }
}

function walk(node: PlanNode, visit: (n: PlanNode) => void) {
  visit(node)
  for (const c of node.children) walk(c, visit)
}

function leafTotals(root: PlanNode): Map<string, { rate: number; kind: 'extract' | 'external' }> {
  const totals = new Map<string, { rate: number; kind: 'extract' | 'external' }>()
  walk(root, (n) => {
    if (n.kind === 'recipe') return
    const t = totals.get(n.item) ?? { rate: 0, kind: n.kind }
    t.rate += n.rate
    totals.set(n.item, t)
  })
  return totals
}

/** Output of one fully loaded final machine. */
export function baseRateOf(config: PlanConfig): number {
  const maxClock = maxClockOf(config)
  const recipe = resolveRecipe(config.item, config, new Set()).recipe
  if (recipe === EXTRACT) return (extractorFor(config.item, config).perMachine * maxClock) / 100
  if (!recipe) return 60
  return (perMinute(recipe, config.item) * maxClock) / 100
}

export function buildPlan(config: PlanConfig): Plan {
  const baseRate = baseRateOf(config)

  // Leaf rates are linear in the output rate, so one pass at the base rate
  // tells how far every limit allows scaling.
  const baseLeaves = leafTotals(buildNode(config.item, baseRate, config, new Set(), '0'))
  let scale = Infinity
  let bottleneck: string | null = null
  for (const [item, limit] of Object.entries(config.limits)) {
    const need = baseLeaves.get(item)?.rate
    if (!need || !(limit >= 0)) continue
    if (limit / need < scale) {
      scale = limit / need
      bottleneck = item
    }
  }
  if (!Number.isFinite(scale)) scale = 1
  const rate = baseRate * scale

  const root = buildNode(config.item, rate, config, new Set(), '0')

  const leaves: LeafTotal[] = [...leafTotals(root)].map(([item, t]) => ({
    item,
    rate: t.rate,
    kind: t.kind,
    limit: config.limits[item],
    bottleneck: item === bottleneck,
  }))
  // Raw resources first, then external inputs; biggest first.
  leaves.sort((a, b) => (a.kind === b.kind ? b.rate - a.rate : a.kind === 'extract' ? -1 : 1))

  const buildings = new Map<string, BuildingTotal>()
  const byproducts = new Map<string, number>()
  let power = 0
  let shards = 0
  let machines = 0
  let nodes = 0
  const maxClock = maxClockOf(config)
  walk(root, (n) => {
    nodes++
    power += n.power
    shards += n.shards
    machines += n.machineCount
    for (const b of n.byproducts) byproducts.set(b.item, (byproducts.get(b.item) ?? 0) + b.rate)
    if (!n.building || !n.machineCount) return
    const t = buildings.get(n.building) ?? { building: n.building, count: 0, partial: 0, power: 0 }
    t.count += n.machineCount
    t.power += n.power
    t.partial += n.machines.filter((g) => Math.abs(g.clock - maxClock) > 1e-6).reduce((s, g) => s + g.count, 0)
    buildings.set(n.building, t)
  })

  return {
    root,
    rate,
    baseRate,
    leaves,
    buildings: [...buildings.values()].sort((a, b) => b.count - a.count),
    byproducts: [...byproducts].map(([item, rate]) => ({ item, rate })).sort((a, b) => b.rate - a.rate),
    power,
    shards,
    machines,
    nodes,
  }
}

/** Items that appear as a recipe node anywhere in the plan. */
export function itemsInPlan(plan: Plan): Set<string> {
  const items = new Set<string>()
  walk(plan.root, (n) => items.add(n.item))
  return items
}

export { walk as walkPlan }
