/*
 * "Choose the most efficient recipes": picks, for every item, the recipe with
 * the lowest cost per unit for the selected goal, counting the whole chain
 * below it. Costs are recursive (an item's cost depends on its ingredients'),
 * so they're found by repeated relaxation until nothing gets cheaper, like a
 * shortest-path search over the recipe graph. Byproducts are not credited:
 * the planner doesn't feed them back either.
 */
import { EXTRACT, defaultRecipe, game, isResource, recipePower, recipesFor, amountOf, WATER } from './gameData'
import { buildPlan, extractorFor, itemsInPlan, type Goal, type PlanConfig } from './plan'

/**
 * Approximate total extraction available on the 1.0 map per resource
 * (all nodes, Mk.3 miners at 250%, per minute). Scarcer resources weigh more,
 * the usual community weighting. Water is unlimited and weighs nothing.
 */
const MAP_LIMITS: Record<string, number> = {
  Desc_OreIron_C: 92100,
  Desc_OreCopper_C: 36900,
  Desc_Stone_C: 69300,
  Desc_Coal_C: 42300,
  Desc_OreGold_C: 15000,
  Desc_RawQuartz_C: 13500,
  Desc_Sulfur_C: 10800,
  Desc_OreBauxite_C: 12300,
  Desc_OreUranium_C: 2100,
  Desc_SAM_C: 10200,
  Desc_LiquidOil_C: 12600,
  Desc_NitrogenGas_C: 12000,
}

/** Items no recipe makes (Uranium Waste, Leaves, ...): avoided whenever there's another way. */
const EXTERNAL_COST = 1000

export const GOAL_LABELS: Record<Goal, string> = {
  resources: 'Fewest raw resources',
  machines: 'Fewest machines',
  power: 'Lowest power',
}

function extractCost(item: string, goal: Goal, config: PlanConfig): number {
  if (goal === 'resources') return item === WATER ? 0 : 10000 / (MAP_LIMITS[item] ?? 10000)
  const { building, perMachine } = extractorFor(item, config)
  return goal === 'machines' ? 1 / perMachine : game.buildings[building]!.power / perMachine
}

/** The building's own cost per cycle of a recipe, for the goal. */
function ownCost(recipeId: string, goal: Goal): number {
  const r = game.recipes[recipeId]!
  if (goal === 'machines') return r.time / 60
  if (goal === 'power') return (recipePower(recipeId) * r.time) / 60
  return 0
}

function recipeCost(recipeId: string, item: string, goal: Goal, cost: Map<string, number>): number {
  const r = game.recipes[recipeId]!
  let total = ownCost(recipeId, goal)
  for (const a of r.in) total += a.amount * (cost.get(a.item) ?? Infinity)
  return total / amountOf(r.out, item)
}

/** Best recipe per item for the goal, over every item in the game. */
export function bestRecipes(config: PlanConfig): Map<string, string> {
  const goal = config.goal
  const items = Object.keys(game.items)
  const cost = new Map<string, number>()
  const best = new Map<string, string>()
  for (const item of items) {
    if (isResource(item)) {
      cost.set(item, extractCost(item, goal, config))
      best.set(item, EXTRACT)
    } else if (!recipesFor(item).length) {
      cost.set(item, EXTERNAL_COST)
    } else {
      cost.set(item, Infinity)
    }
  }

  // Relax until stable. Every round can only lower costs; chains are short, so this ends quickly.
  for (let round = 0; round < 100; round++) {
    let changed = false
    for (const item of items) {
      let current = cost.get(item)!
      for (const id of recipesFor(item)) {
        const c = recipeCost(id, item, goal, cost)
        // Strictly cheaper only (relative margin), so ties keep the default/earlier recipe.
        if (c < current * (1 - 1e-9) - 1e-12) {
          current = c
          cost.set(item, c)
          best.set(item, id)
          changed = true
        }
      }
    }
    if (!changed) break
  }
  return best
}

/**
 * New recipe choices for the config's line: the best recipe for every item
 * that ends up in the line, stored only where it isn't the default.
 */
export function optimizeRecipes(config: PlanConfig): Record<string, string> {
  const best = bestRecipes(config)
  const recipes: Record<string, string> = {}
  for (const [item, id] of best) if (id !== defaultRecipe(item)) recipes[item] = id
  // Keep the saved config small: only choices for items the optimized line uses.
  const used = itemsInPlan(buildPlan({ ...config, recipes }))
  return Object.fromEntries(Object.entries(recipes).filter(([item]) => used.has(item)))
}
