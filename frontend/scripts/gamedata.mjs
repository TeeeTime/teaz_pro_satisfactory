#!/usr/bin/env node
// Generates src/data/gamedata.json from the game's own data export
// (CommunityResources/Docs/en-US.json in the Satisfactory install folder).
//
//   npm run gamedata                       # default Steam install path
//   npm run gamedata -- "D:/Games/Satisfactory/CommunityResources/Docs/en-US.json"
//
// Re-run after a game update, then `npm run icons` for new items.

import { readFileSync, writeFileSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const DEFAULT_DOCS =
  'C:/Program Files (x86)/Steam/steamapps/common/Satisfactory/CommunityResources/Docs/en-US.json'
const docsPath = process.argv[2] ?? DEFAULT_DOCS
const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'data', 'gamedata.json')

// The file is UTF-16 LE with a BOM.
const raw = readFileSync(docsPath)
const text = (raw[0] === 0xff ? raw.toString('utf16le') : raw.toString('utf8')).replace(/^\uFEFF/, '')
const groups = JSON.parse(text)
const all = groups.flatMap((g) => g.Classes.map((c) => ({ ...c, _native: g.NativeClass })))
const byNative = (name) => all.filter((c) => c._native.includes(`.${name}'`))

// Buildings that run recipes. Everything else (workbench, build gun, ...) is ignored.
const MANUFACTURERS = [...byNative('FGBuildableManufacturer'), ...byNative('FGBuildableManufacturerVariablePower')]
const VARIABLE_POWER = new Set(byNative('FGBuildableManufacturerVariablePower').map((b) => b.ClassName))

const round = (n) => Math.round(n * 1e6) / 1e6
const classOf = (path) => path.match(/\.(\w+)'?"?$/)?.[1] ?? path

/** "((ItemClass=\"...Desc_X.Desc_X_C'\",Amount=7),(...))" -> [{ item, amount }] */
function parseAmounts(s) {
  if (!s) return []
  return [...s.matchAll(/ItemClass="[^"]*?\.(\w+)'",Amount=(\d+)/g)].map((m) => ({
    item: m[1],
    amount: Number(m[2]),
  }))
}

// --- items: every descriptor with a display name and a form
const FORMS = { RF_SOLID: 'solid', RF_LIQUID: 'liquid', RF_GAS: 'gas' }
const descriptors = new Map()
for (const c of all) {
  if (c.mForm && c.mDisplayName && FORMS[c.mForm]) descriptors.set(c.ClassName, c)
}
const resourceIds = byNative('FGResourceDescriptor').map((r) => r.ClassName)

// --- recipes produced in a manufacturer
const manufacturerIds = new Set(MANUFACTURERS.map((b) => b.ClassName))
const recipes = {}
for (const r of byNative('FGRecipe')) {
  const producedIn = (r.mProducedIn.match(/\.(\w+)"/g) ?? []).map((p) => p.slice(1, -1))
  const building = producedIn.find((b) => manufacturerIds.has(b))
  if (!building) continue
  const ingredients = parseAmounts(r.mIngredients)
  const products = parseAmounts(r.mProduct)
  if (!products.length) continue
  // Fluids are stored in liters; the game shows m³.
  const scale = ({ item, amount }) => {
    const fluid = descriptors.get(item)?.mForm !== 'RF_SOLID'
    return { item, amount: round(fluid ? amount / 1000 : amount) }
  }
  const recipe = {
    name: r.mDisplayName.replace(/^Alternate: /, ''),
    alternate: r.ClassName.includes('Alternate') || r.mDisplayName.startsWith('Alternate:'),
    time: Number(r.mManufactoringDuration),
    building,
    in: ingredients.map(scale),
    out: products.map(scale),
  }
  if (VARIABLE_POWER.has(building)) {
    // Power cycles between constant and constant + factor; the average is what the grid sees.
    recipe.power = round(Number(r.mVariablePowerConsumptionConstant) + Number(r.mVariablePowerConsumptionFactor) / 2)
  }
  recipes[r.ClassName] = recipe
}

// --- items referenced by recipes, plus all raw resources
const usedItems = new Set(resourceIds)
for (const r of Object.values(recipes)) for (const { item } of [...r.in, ...r.out]) usedItems.add(item)
const items = {}
for (const id of [...usedItems].sort()) {
  const d = descriptors.get(id)
  if (!d) {
    console.warn(`  no descriptor for ${id}, skipped`)
    continue
  }
  items[id] = {
    name: d.mDisplayName,
    form: FORMS[d.mForm],
    sink: Number(d.mResourceSinkPoints) || 0,
  }
}

// --- buildings: manufacturers and extractors
const buildings = {}
for (const b of MANUFACTURERS) {
  buildings[b.ClassName] = {
    name: b.mDisplayName,
    power: Number(b.mPowerConsumption),
    powerExponent: Number(b.mPowerConsumptionExponent),
  }
}
const EXTRACTORS = [
  ...byNative('FGBuildableResourceExtractor'),
  ...byNative('FGBuildableWaterPump'),
  ...byNative('FGBuildableFrackingExtractor'),
]
for (const b of EXTRACTORS) {
  const fluid = !b.mAllowedResourceForms.includes('RF_SOLID')
  const perCycle = Number(b.mItemsPerCycle) / (fluid ? 1000 : 1)
  buildings[b.ClassName] = {
    name: b.mDisplayName,
    power: Number(b.mPowerConsumption),
    powerExponent: Number(b.mPowerConsumptionExponent),
    // Per minute on a normal node at 100%.
    extractRate: round((perCycle * 60) / Number(b.mExtractCycleTime)),
    resources:
      b.mOnlyAllowCertainResources === 'True'
        ? (b.mAllowedResources.match(/\.(\w+)'"/g) ?? []).map((p) => classOf(p.slice(0, -2)))
        : null,
  }
}
// The Resource Well Pressurizer powers the satellite extractors of a well.
const pressurizer = byNative('FGBuildableFrackingActivator')[0]
if (pressurizer) {
  buildings[pressurizer.ClassName] = {
    name: pressurizer.mDisplayName,
    power: Number(pressurizer.mPowerConsumption),
    powerExponent: Number(pressurizer.mPowerConsumptionExponent),
  }
}

const data = {
  source: `Satisfactory Docs, ${statSync(docsPath).mtime.toISOString().slice(0, 10)}`,
  resources: resourceIds.filter((id) => items[id]),
  items,
  buildings,
  recipes,
}
writeFileSync(out, JSON.stringify(data))
console.log(
  `Wrote ${out}: ${Object.keys(items).length} items, ${Object.keys(recipes).length} recipes ` +
    `(${Object.values(recipes).filter((r) => r.alternate).length} alternates), ${Object.keys(buildings).length} buildings.`,
)
