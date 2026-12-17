/*
 * Turns a PlanConfig (what the user chose) into a Plan (the production tree
 * with machine counts, clock speeds, power and totals).
 *
 * The tree is a pure tree: an intermediate needed by two consumers gets two
 * separate sub-chains. Extracted raw resources are the exception: the tree
 * only marks where they're needed, and each resource gets one shared
 * extraction group (as few extractors as possible) whose output is split to
 * those lines. A raw resource made by a recipe (Converter, Unpackage Water)
 * stays a normal per-line step. Rates are per minute. The output is either
 * the user's target rate or, without one, one fully loaded final machine (at
 * the max clock when overclocking is on). Input limits scale the line to the
 * tightest of them; with a target they only ever scale it down. "Maximize
 * output" ignores the target and runs the line at whatever the input limits
 * allow, with the recipes as chosen (picking recipes is optimize.ts's job).
 *
 * Every step (one machine group) can override the line's clock speed; those
 * overrides are keyed by the step's item path, see `clockKey`.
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
  /** Overclocking for production machines. */
  overclock: boolean
  /** Max clock in percent when overclocking production machines (100-250). */
  maxClock: number
  /** Overclocking for extractors (miners, pumps, resource wells), separate from production. */
  extractOverclock: boolean
  extractMaxClock: number
  miner: MinerId
  /** Node purity per raw resource; missing = normal. Not used for a resource with `nodes`. */
  purity: Record<string, Purity>
  /** Available input per leaf item (raw resource or external input), per minute. Not used for a resource with `nodes`. */
  limits: Record<string, number>
  /**
   * The resource nodes to extract from, by purity, per raw resource. One
   * extractor per node; what they give at the extractors' clock is what's
   * available, and the purest nodes are used first. Missing or empty = the
   * resource's `purity` and `limits` apply instead.
   */
  nodes?: Record<string, Purity[]>
  goal: Goal
  /** Wanted output per minute; missing = one fully loaded final machine. */
  target?: number
  /** Output as much as the input limits allow, ignoring `target` (kept for switching back). */
  maximize?: boolean
  /** Clock speed in percent per step, by `clockKey`, where it differs from the line's. */
  clocks?: Record<string, number>
}

export function newConfig(item: string, previous?: PlanConfig): PlanConfig {
  return {
    version: 1,
    item,
    // Recipe and clock preferences carry over when switching items; limits don't.
    recipes: previous ? { ...previous.recipes } : {},
    overclock: previous?.overclock ?? false,
    maxClock: previous?.maxClock ?? MAX_CLOCK,
    extractOverclock: previous?.extractOverclock ?? false,
    extractMaxClock: previous?.extractMaxClock ?? MAX_CLOCK,
    miner: previous?.miner ?? 'Build_MinerMk2_C',
    purity: previous ? { ...previous.purity } : {},
    // Nodes are what's available to one line, like limits.
    limits: {},
    nodes: {},
    goal: previous?.goal ?? 'resources',
    // The target, step clocks and maximizing belong to one item's line: they don't carry over.
    clocks: {},
    maximize: false,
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
    nodes: Object.fromEntries(
      Object.entries(c.nodes ?? {})
        .map(([item, list]): [string, Purity[]] => [item, (Array.isArray(list) ? list : []).filter((p) => p in PURITY_FACTOR)])
        .filter(([, list]) => list.length > 0),
    ),
    maxClock: clampClock(c.maxClock),
    // Saves from before the split had one switch for every machine.
    extractOverclock: c.extractOverclock ?? c.overclock ?? false,
    extractMaxClock: clampClock(c.extractMaxClock ?? c.maxClock),
    target: Number(c.target) > 0 ? Number(c.target) : undefined,
    maximize: c.maximize === true,
    clocks: Object.fromEntries(
      Object.entries(c.clocks ?? {})
        .filter(([, v]) => Number(v) > 0)
        .map(([k, v]) => [k, clampStepClock(v)]),
    ),
  }
}

const clampClock = (v: unknown) => Math.min(MAX_CLOCK, Math.max(100, Number(v) || MAX_CLOCK))

/** A single step may run anywhere the game allows: 1-250%. */
export const MIN_STEP_CLOCK = 1
export const clampStepClock = (v: unknown) =>
  Math.min(MAX_CLOCK, Math.max(MIN_STEP_CLOCK, Math.round((Number(v) || 100) * 10000) / 10000))

export interface MachineGroup {
  count: number
  /** Percent. */
  clock: number
  /** Extractors on the resource nodes the user listed: the nodes' purity. */
  purity?: Purity
}

/** 'byproduct': an output card for a byproduct the player has to deal with (sink, store, use). */
export type NodeKind = 'recipe' | 'extract' | 'external' | 'byproduct'

export interface PlanNode {
  /** Stable within one plan: the path of child indices from the root ("0.2.1"). */
  key: string
  /**
   * Identifies the step across recipe changes, for its clock override: the
   * item path from the root ("<root id>><input id>>..."), or "extract:<item>"
   * for an extraction group.
   */
  clockKey: string
  /** The max clock this step's machines run at: the line's, or the step's own. */
  clock: number
  /** `clock` is the step's own setting, not the line's. */
  clockOverride: boolean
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
  /** Extraction groups only: how many lines its output is split to. */
  consumers?: number
  /** Extraction only: the resource nodes the user listed, purest first. */
  nodes?: Purity[]
  /** Extraction only: one extractor's output at 100% on a normal node. */
  baseRate?: number
  /** Byproduct outputs only: how many steps produce it. */
  sources?: number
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
  /** The production tree. Extracted resources are leaves without machines; see `extraction`. */
  root: PlanNode
  /** One shared group of extractors per extracted raw resource, largest first. */
  extraction: PlanNode[]
  /** Final output per minute. */
  rate: number
  /** Output of one fully loaded final machine. */
  baseRate: number
  /** The wanted output, when set and not maximizing; `rate` is lower when an input limit doesn't allow it. */
  target?: number
  /** Maximizing, and an input limit sets the output (false while no limit applies). */
  maximized: boolean
  leaves: LeafTotal[]
  buildings: BuildingTotal[]
  /** Byproducts in total, per minute, largest first. */
  byproducts: { item: string; rate: number }[]
  /**
   * The same as output cards, shown next to the final product: everything the
   * line makes besides the product, which has to be sunk, stored or used.
   */
  byproductOutputs: PlanNode[]
  power: number
  /** Power shards: production machines, extractors, both. */
  shardsProduction: number
  shardsExtraction: number
  shards: number
  machines: number
  nodes: number
  /** Steps running at their own clock speed instead of the line's. */
  clockOverrides: number
}

const EPS = 1e-9
/** Guards against runaway recursion; real chains are < 20 deep. */
const MAX_DEPTH = 40

export function maxClockOf(config: PlanConfig): number {
  return config.overclock ? config.maxClock : 100
}

export function extractMaxClockOf(config: PlanConfig): number {
  return config.extractOverclock ? config.extractMaxClock : 100
}

/** The clock a step runs at: its own setting, else the line's. */
function stepClock(config: PlanConfig, clockKey: string, lineClock: number): { clock: number; clockOverride: boolean } {
  const own = config.clocks?.[clockKey]
  return own ? { clock: own, clockOverride: true } : { clock: lineClock, clockOverride: false }
}

const extractKey = (item: string) => `extract:${item}`

const byPurityDesc = (a: Purity, b: Purity) => PURITY_FACTOR[b] - PURITY_FACTOR[a]

/** The resource nodes listed for a raw resource, purest first; empty when none are. */
export function nodesOf(item: string, config: PlanConfig): Purity[] {
  if (item === WATER) return []
  return [...(config.nodes?.[item] ?? [])].sort(byPurityDesc)
}

/** The extractor building for a raw resource. */
function extractorBuilding(item: string, config: PlanConfig): string {
  return item === WATER ? WATER_EXTRACTOR : item === CRUDE_OIL ? OIL_EXTRACTOR : item === NITROGEN ? WELL_EXTRACTOR : config.miner
}

/** One extractor's output at 100% on a normal node. */
export function extractBaseRate(item: string, config: PlanConfig): number {
  return game.buildings[extractorBuilding(item, config)]!.extractRate!
}

/**
 * Which extractor a raw resource uses, and its output per machine at 100%:
 * on the purest listed node, else on a node of the resource's purity.
 */
export function extractorFor(item: string, config: PlanConfig): { building: string; perMachine: number } {
  const building = extractorBuilding(item, config)
  const base = game.buildings[building]!.extractRate!
  if (item === WATER) return { building, perMachine: base }
  const purity = nodesOf(item, config)[0] ?? config.purity[item] ?? 'normal'
  return { building, perMachine: base * PURITY_FACTOR[purity] }
}

/** The extractors' clock for a raw resource: the extraction group's own, else the line's. */
export function extractClockOf(item: string, config: PlanConfig): number {
  return stepClock(config, extractKey(item), extractMaxClockOf(config)).clock
}

/** What one node of this purity gives at the extractors' clock, per minute. */
export function nodeCapacity(item: string, purity: Purity, config: PlanConfig): number {
  return (extractBaseRate(item, config) * PURITY_FACTOR[purity] * extractClockOf(item, config)) / 100
}

/** What's available of a leaf item: its nodes' output if it has listed nodes, else its limit. */
export function limitOf(item: string, config: PlanConfig): number | undefined {
  const nodes = nodesOf(item, config)
  if (nodes.length) return nodes.reduce((s, p) => s + nodeCapacity(item, p, config), 0)
  return config.limits[item]
}

/**
 * Puts a rate on resource nodes (one extractor each, purest first, so as few
 * as possible) at `maxClock`; the last one used is underclocked. Nodes left
 * over stay unused. More than the nodes give goes on extra normal-node
 * extractors without a purity, which buildPlan never asks for.
 */
export function splitOnNodes(rate: number, nodes: Purity[], base: number, maxClock: number): MachineGroup[] {
  const groups: MachineGroup[] = []
  let rest = rate
  for (const purity of [...nodes].sort(byPurityDesc)) {
    if (rest <= EPS || rest / rate < 1e-9) break
    const perMachine = base * PURITY_FACTOR[purity]
    const used = Math.min(rest, (perMachine * maxClock) / 100)
    rest -= used
    const clock = (used / perMachine) * 100
    const last = groups[groups.length - 1]
    if (last && last.purity === purity && Math.abs(last.clock - clock) < 1e-6) last.count++
    else groups.push({ count: 1, clock, purity })
  }
  if (rest > EPS && rest / rate > 1e-9) groups.push(...splitMachines(rest, base, maxClock))
  return groups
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

function buildNode(
  item: string,
  rate: number,
  config: PlanConfig,
  path: Set<string>,
  key: string,
  clockKey: string,
): PlanNode {
  const node: PlanNode = {
    key,
    clockKey,
    ...stepClock(config, clockKey, maxClockOf(config)),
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
  const { recipe, chosen } = path.size > MAX_DEPTH ? { recipe: null, chosen: null } : resolveRecipe(item, config, path)
  if (recipe && chosen && recipe !== chosen) node.loopFallback = { chosen }

  if (recipe === EXTRACT && isResource(item)) {
    // Machines live in the shared extraction group (buildPlan), not per line.
    node.kind = 'extract'
    node.building = extractorFor(item, config).building
    const nodes = nodesOf(item, config)
    if (nodes.length) node.nodes = nodes
    Object.assign(node, stepClock(config, extractKey(item), extractMaxClockOf(config)))
    return node
  }
  if (!recipe) return node

  const r = game.recipes[recipe]!
  const out = amountOf(r.out, item)
  node.kind = 'recipe'
  node.recipe = recipe
  node.building = r.building
  node.machines = splitMachines(rate, perMinute(recipe, item), node.clock)
  Object.assign(node, statsOf(node.machines, recipePower(recipe), game.buildings[r.building]?.powerExponent ?? 1.321929))
  node.inputs = r.in.map((a) => ({ item: a.item, rate: (rate * a.amount) / out }))
  node.byproducts = r.out.filter((a) => a.item !== item).map((a) => ({ item: a.item, rate: (rate * a.amount) / out }))

  const childPath = new Set(path).add(item)
  node.children = node.inputs.map((input, i) =>
    buildNode(input.item, input.rate, config, childPath, `${key}.${i}`, `${clockKey}>${input.item}`),
  )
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
    if (n.kind !== 'extract' && n.kind !== 'external') return
    const t = totals.get(n.item) ?? { rate: 0, kind: n.kind }
    t.rate += n.rate
    totals.set(n.item, t)
  })
  return totals
}

/** Output of one fully loaded final machine. */
export function baseRateOf(config: PlanConfig): number {
  const recipe = resolveRecipe(config.item, config, new Set()).recipe
  if (recipe === EXTRACT) {
    const { clock } = stepClock(config, extractKey(config.item), extractMaxClockOf(config))
    return (extractorFor(config.item, config).perMachine * clock) / 100
  }
  if (!recipe) return 60
  const { clock } = stepClock(config, config.item, maxClockOf(config))
  return (perMinute(recipe, config.item) * clock) / 100
}

export function buildPlan(config: PlanConfig): Plan {
  const baseRate = baseRateOf(config)
  const maximize = !!config.maximize
  const target = !maximize && config.target && config.target > 0 ? config.target : undefined
  const wanted = target ?? baseRate

  // Leaf rates are linear in the output rate, so one pass at the wanted rate
  // tells how far every limit allows scaling.
  const baseLeaves = leafTotals(buildNode(config.item, wanted, config, new Set(), '0', config.item))
  let scale = Infinity
  let bottleneck: string | null = null
  for (const item of new Set([...Object.keys(config.limits), ...Object.keys(config.nodes ?? {})])) {
    const need = baseLeaves.get(item)?.rate
    const limit = limitOf(item, config)
    if (!need || limit === undefined || !(limit >= 0)) continue
    if (limit / need < scale) {
      scale = limit / need
      bottleneck = item
    }
  }
  // A target is a ceiling: limits may scale it down, never up.
  if (!Number.isFinite(scale) || (target !== undefined && scale >= 1)) {
    scale = 1
    if (target !== undefined) bottleneck = null
  }
  const rate = wanted * scale
  const maximized = maximize && bottleneck !== null

  const root = buildNode(config.item, rate, config, new Set(), '0', config.item)

  const totals = leafTotals(root)
  const extraction = [...totals]
    .filter(([, t]) => t.kind === 'extract')
    .map(([item, t]) => extractionGroup(item, t.rate, config, root))
    .sort((a, b) => b.rate - a.rate)

  const leaves: LeafTotal[] = [...totals].map(([item, t]) => ({
    item,
    rate: t.rate,
    kind: t.kind,
    limit: limitOf(item, config),
    bottleneck: item === bottleneck,
  }))
  // Raw resources first, then external inputs; biggest first.
  leaves.sort((a, b) => (a.kind === b.kind ? b.rate - a.rate : a.kind === 'extract' ? -1 : 1))

  const buildings = new Map<string, BuildingTotal>()
  const byproducts = new Map<string, number>()
  const byproductSources = new Map<string, number>()
  let power = 0
  let shardsProduction = 0
  let shardsExtraction = 0
  let machines = 0
  let nodes = 0
  let clockOverrides = 0
  const count = (n: PlanNode) => {
    if (n.clockOverride) clockOverrides++
    power += n.power
    machines += n.machineCount
    if (!n.building || !n.machineCount) return
    const t = buildings.get(n.building) ?? { building: n.building, count: 0, partial: 0, power: 0 }
    t.count += n.machineCount
    t.power += n.power
    t.partial += n.machines.filter((g) => Math.abs(g.clock - n.clock) > 1e-6).reduce((s, g) => s + g.count, 0)
    buildings.set(n.building, t)
  }
  walk(root, (n) => {
    if (n.kind === 'extract') return
    nodes++
    shardsProduction += n.shards
    for (const b of n.byproducts) {
      byproducts.set(b.item, (byproducts.get(b.item) ?? 0) + b.rate)
      byproductSources.set(b.item, (byproductSources.get(b.item) ?? 0) + 1)
    }
    count(n)
  })
  for (const g of extraction) {
    nodes++
    shardsExtraction += g.shards
    count(g)
  }

  const byproductList = [...byproducts].map(([item, rate]) => ({ item, rate })).sort((a, b) => b.rate - a.rate)

  return {
    root,
    extraction,
    rate,
    baseRate,
    target,
    maximized,
    leaves,
    buildings: [...buildings.values()].sort((a, b) => b.count - a.count),
    byproducts: byproductList,
    byproductOutputs: byproductList.map((b) => ({
      key: `byproduct:${b.item}`,
      clockKey: `byproduct:${b.item}`,
      clock: 100,
      clockOverride: false,
      item: b.item,
      rate: b.rate,
      kind: 'byproduct' as const,
      machines: [],
      machineCount: 0,
      power: 0,
      shards: 0,
      inputs: [],
      byproducts: [],
      children: [],
      sources: byproductSources.get(b.item),
    })),
    power,
    shardsProduction,
    shardsExtraction,
    shards: shardsProduction + shardsExtraction,
    machines,
    nodes,
    clockOverrides,
  }
}

/** All extractors for one raw resource: as few as possible, output split to every line that needs it. */
function extractionGroup(item: string, rate: number, config: PlanConfig, root: PlanNode): PlanNode {
  const { building, perMachine } = extractorFor(item, config)
  const b = game.buildings[building]!
  const clockKey = extractKey(item)
  const clock = stepClock(config, clockKey, extractMaxClockOf(config))
  const nodes = nodesOf(item, config)
  const base = extractBaseRate(item, config)
  const machines = nodes.length ? splitOnNodes(rate, nodes, base, clock.clock) : splitMachines(rate, perMachine, clock.clock)
  let consumers = 0
  walk(root, (n) => {
    if (n.kind === 'extract' && n.item === item && n !== root) consumers++
  })
  return {
    key: clockKey,
    clockKey,
    ...clock,
    item,
    rate,
    kind: 'extract',
    building,
    machines,
    ...statsOf(machines, b.power, b.powerExponent),
    inputs: [],
    byproducts: [],
    children: [],
    consumers,
    ...(nodes.length ? { nodes, baseRate: base } : {}),
  }
}

/** What to do with a byproduct: solids can go to the AWESOME Sink, fluids can't. */
export function byproductHint(item: string, rate: number): string {
  const it = game.items[item]
  if (!it) return 'Sink, store or use it'
  if (it.form !== 'solid') return 'Fluid: store, package or use it'
  return it.sink ? `Sink it (${Math.round(it.sink * rate).toLocaleString('en-US')} points/min) or use it` : 'Store or use it'
}

/** Items that appear as a recipe node anywhere in the plan. */
export function itemsInPlan(plan: Plan): Set<string> {
  const items = new Set<string>()
  walk(plan.root, (n) => items.add(n.item))
  return items
}

export { walk as walkPlan }
