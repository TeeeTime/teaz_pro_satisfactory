/*
 * Typed access to src/data/gamedata.json, generated from the game's own data
 * export by scripts/gamedata.mjs. Ids are the game's class names
 * (Desc_IronIngot_C, Recipe_Alternate_PureIronIngot_C, Build_SmelterMk1_C).
 * Fluid amounts are in m³, rates in units per minute.
 */
import raw from '../data/gamedata.json'

export type Form = 'solid' | 'liquid' | 'gas'

export interface Item {
  name: string
  form: Form
  sink: number
}

export interface Amount {
  item: string
  amount: number
}

export interface Recipe {
  name: string
  alternate: boolean
  /** Seconds per cycle at 100%. */
  time: number
  building: string
  in: Amount[]
  out: Amount[]
  /** Average MW for variable-power buildings (Particle Accelerator, ...); otherwise the building's. */
  power?: number
}

export interface Building {
  name: string
  power: number
  powerExponent: number
  /** Extractors: per minute on a normal node at 100%. */
  extractRate?: number
  /** Extractors limited to certain resources; null = any solid resource (miners). */
  resources?: string[] | null
}

interface GameData {
  source: string
  resources: string[]
  items: Record<string, Item>
  buildings: Record<string, Building>
  recipes: Record<string, Recipe>
}

export const game = raw as GameData

/** Max clock speed with all three power shards. */
export const MAX_CLOCK = 250

export const MINERS = ['Build_MinerMk1_C', 'Build_MinerMk2_C', 'Build_MinerMk3_C'] as const
export type MinerId = (typeof MINERS)[number]

export const WATER = 'Desc_Water_C'
export const CRUDE_OIL = 'Desc_LiquidOil_C'
export const NITROGEN = 'Desc_NitrogenGas_C'
export const WATER_EXTRACTOR = 'Build_WaterPump_C'
export const OIL_EXTRACTOR = 'Build_OilPump_C'
export const WELL_EXTRACTOR = 'Build_FrackingExtractor_C'

export type Purity = 'impure' | 'normal' | 'pure'
export const PURITY_FACTOR: Record<Purity, number> = { impure: 0.5, normal: 1, pure: 2 }

const resourceSet = new Set(game.resources)
export const isResource = (item: string) => resourceSet.has(item)
/** Water extractors work anywhere, so water has no node purity. */
export const hasPurity = (item: string) => isResource(item) && item !== WATER

export const itemName = (id: string) => game.items[id]?.name ?? id
export const buildingName = (id: string) => game.buildings[id]?.name ?? id
export const isFluid = (id: string) => game.items[id]?.form !== 'solid'
export const unit = (id: string) => (isFluid(id) ? 'm³/min' : '/min')
export const iconUrl = (id: string) => `/icons/${id}.png`

/** Recipes that have `item` among their products, the default one first. */
const recipesByItem = new Map<string, string[]>()
for (const [id, r] of Object.entries(game.recipes)) {
  for (const { item } of r.out) {
    const list = recipesByItem.get(item) ?? []
    list.push(id)
    recipesByItem.set(item, list)
  }
}

/**
 * Default recipe for an item: a standard (non-alternate) recipe whose main
 * product it is, preferring the one named like the item; then any standard
 * recipe producing it (e.g. as a byproduct), then the first alternate.
 */
function rankDefault(item: string, id: string): number {
  const r = game.recipes[id]!
  let rank = 0
  if (r.alternate) rank += 100
  if (r.out[0]!.item !== item) rank += 10
  if (r.name !== itemName(item)) rank += 1
  // Unpacking only makes sense after packaging the same fluid: never the default
  // (Heavy Oil Residue defaults to the Plastic byproduct, not "Unpackage Heavy Oil Residue").
  if (r.name.startsWith('Unpackage ')) rank += 150
  return rank
}

/** Where the ranking picks something silly: Compacted Coal would come from Rocket Fuel as a byproduct. */
const DEFAULT_OVERRIDES: Record<string, string> = {
  Desc_CompactedCoal_C: 'Recipe_Alternate_EnrichedCoal_C',
}
for (const [item, list] of recipesByItem) {
  const name = (id: string) => game.recipes[id]!.name
  list.sort((a, b) => rankDefault(item, a) - rankDefault(item, b) || name(a).localeCompare(name(b)))
  const preferred = DEFAULT_OVERRIDES[item]
  if (preferred && list.includes(preferred)) list.sort((a, b) => Number(b === preferred) - Number(a === preferred))
}

export function recipesFor(item: string): string[] {
  return recipesByItem.get(item) ?? []
}

/** Marks "extract from a node" as the recipe choice of a raw resource. */
export const EXTRACT = 'extract'

export function defaultRecipe(item: string): string | null {
  if (isResource(item)) return EXTRACT
  return recipesFor(item)[0] ?? null
}

/** Items that can be planned: anything with a recipe, plus raw resources. */
export const plannableItems: string[] = Object.keys(game.items)
  .filter((id) => isResource(id) || recipesFor(id).length > 0)
  .sort((a, b) => itemName(a).localeCompare(itemName(b)))

export function amountOf(list: Amount[], item: string): number {
  return list.find((a) => a.item === item)?.amount ?? 0
}

/** Units of `item` one building makes per minute at 100% with this recipe. */
export function perMinute(recipeId: string, item: string, list: 'in' | 'out' = 'out'): number {
  const r = game.recipes[recipeId]!
  return (amountOf(r[list], item) * 60) / r.time
}

/** Building power at a clock speed (percent). */
export function powerAt(basePower: number, exponent: number, clock: number): number {
  return basePower * Math.pow(clock / 100, exponent)
}

export function recipePower(recipeId: string): number {
  const r = game.recipes[recipeId]!
  return r.power ?? game.buildings[r.building]?.power ?? 0
}
