<script setup lang="ts">
import { computed } from 'vue'
import { Icon } from '@teeetime/teaz-pro-ui'
import ItemIcon from './ItemIcon.vue'
import {
  MAX_CLOCK,
  MINERS,
  NITROGEN,
  buildingName,
  defaultRecipe,
  game,
  hasPurity,
  itemName,
  unit,
  type MinerId,
  type Purity,
} from '@/planner/gameData'
import { itemsInPlan, maxClockOf, type Goal, type Plan, type PlanConfig } from '@/planner/plan'
import { GOAL_LABELS } from '@/planner/optimize'
import { fmtClock, fmtPower, fmtRate } from '@/planner/format'

const props = defineProps<{ config: PlanConfig; plan: Plan }>()
const emit = defineEmits<{
  update: [patch: Partial<PlanConfig>]
  optimize: []
  resetRecipes: []
}>()

const PURITIES: Purity[] = ['impure', 'normal', 'pure']

const bottleneck = computed(() => props.plan.leaves.find((l) => l.bottleneck))
const finalMachines = computed(() => props.plan.root.machines)
const usesNitrogenWells = computed(() => props.plan.leaves.some((l) => l.item === NITROGEN && l.kind === 'extract'))

/** Non-default recipe choices that the current line actually uses. */
const customRecipes = computed(() => {
  const used = itemsInPlan(props.plan)
  return Object.entries(props.config.recipes)
    .filter(([item, id]) => used.has(item) && id !== defaultRecipe(item))
    .map(([item, id]) => ({ item, id }))
})

function setLimit(item: string, value: string) {
  const limits = { ...props.config.limits }
  const n = Number(value.replace(',', '.'))
  if (value.trim() === '' || !Number.isFinite(n) || n <= 0) delete limits[item]
  else limits[item] = n
  emit('update', { limits })
}

function clearLimits() {
  emit('update', { limits: {} })
}

function setPurity(item: string, purity: Purity) {
  emit('update', { purity: { ...props.config.purity, [item]: purity } })
}

function setMaxClock(value: string) {
  const n = Math.round(Number(value) * 10000) / 10000
  if (Number.isFinite(n)) emit('update', { maxClock: Math.min(MAX_CLOCK, Math.max(100, n)) })
}

function revertRecipe(item: string) {
  const recipes = { ...props.config.recipes }
  delete recipes[item]
  emit('update', { recipes })
}
</script>

<template>
  <div class="options">
    <section class="options__section">
      <h2 class="options__heading">Output</h2>
      <div class="options__output">
        <ItemIcon :id="config.item" :size="40" />
        <div>
          <div class="options__output-name">{{ itemName(config.item) }}</div>
          <div class="options__output-rate">{{ fmtRate(plan.rate) }} {{ unit(config.item) }}</div>
        </div>
      </div>
      <p class="options__note">
        <template v-if="bottleneck">
          Scaled to the available {{ itemName(bottleneck.item) }} ({{ fmtRate(bottleneck.limit!) }}
          {{ unit(bottleneck.item) }}).
        </template>
        <template v-else>
          Based on one fully loaded final machine ({{ fmtRate(plan.baseRate) }} {{ unit(config.item) }}).
        </template>
        Final step:
        <span v-for="(g, i) in finalMachines" :key="i">{{ i ? ' + ' : '' }}{{ g.count }} @ {{ fmtClock(g.clock) }}</span>.
      </p>
    </section>

    <section class="options__section">
      <h2 class="options__heading">Clock speed</h2>
      <label class="options__switch">
        <input
          type="checkbox"
          :checked="config.overclock"
          @change="emit('update', { overclock: ($event.target as HTMLInputElement).checked })"
        />
        <span class="options__switch-track" aria-hidden="true" />
        <span>Overclocking (power shards)</span>
      </label>
      <div v-if="config.overclock" class="options__clock">
        <input
          type="range"
          min="100"
          :max="MAX_CLOCK"
          step="5"
          :value="config.maxClock"
          aria-label="Max clock speed"
          @input="setMaxClock(($event.target as HTMLInputElement).value)"
        />
        <label class="options__clock-value">
          <input
            type="number"
            min="100"
            :max="MAX_CLOCK"
            step="any"
            :value="config.maxClock"
            aria-label="Max clock speed in percent"
            @change="setMaxClock(($event.target as HTMLInputElement).value)"
          />
          %
        </label>
      </div>
      <p class="options__note">
        Full machines run at {{ fmtClock(maxClockOf(config)) }}. A step that doesn't fill its last machine gets it
        underclocked, shown on that step.
      </p>
    </section>

    <section class="options__section">
      <div class="options__heading-row">
        <h2 class="options__heading">Input streams</h2>
        <button v-if="Object.keys(config.limits).length" type="button" class="options__link" @click="clearLimits">
          Clear limits
        </button>
      </div>
      <label class="options__field">
        <span>Miners</span>
        <select
          :value="config.miner"
          @change="emit('update', { miner: ($event.target as HTMLSelectElement).value as MinerId })"
        >
          <option v-for="m in MINERS" :key="m" :value="m">{{ buildingName(m) }}</option>
        </select>
      </label>
      <p class="options__note">
        Enter what's available of an input; the whole line and every other input scale to the tightest one.
      </p>
      <ul class="options__inputs">
        <li v-for="leaf in plan.leaves" :key="leaf.item" class="options__input" :class="{ 'is-bottleneck': leaf.bottleneck }">
          <div class="options__input-head">
            <ItemIcon :id="leaf.item" :size="28" />
            <div class="options__input-name">
              <span>{{ itemName(leaf.item) }}</span>
              <span class="options__input-need">
                needs {{ fmtRate(leaf.rate) }} {{ unit(leaf.item) }}
                <template v-if="leaf.kind === 'external'"> · supplied externally</template>
              </span>
            </div>
            <span v-if="leaf.bottleneck" class="options__badge">Bottleneck</span>
          </div>
          <div class="options__input-controls">
            <label class="options__available">
              <span>Available</span>
              <input
                type="number"
                min="0"
                step="any"
                inputmode="decimal"
                placeholder="unlimited"
                :value="config.limits[leaf.item] ?? ''"
                :aria-label="`Available ${itemName(leaf.item)} per minute`"
                @change="setLimit(leaf.item, ($event.target as HTMLInputElement).value)"
                @keydown.enter="($event.target as HTMLInputElement).blur()"
              />
            </label>
            <select
              v-if="leaf.kind === 'extract' && hasPurity(leaf.item)"
              :value="config.purity[leaf.item] ?? 'normal'"
              :aria-label="`${itemName(leaf.item)} node purity`"
              @change="setPurity(leaf.item, ($event.target as HTMLSelectElement).value as Purity)"
            >
              <option v-for="p in PURITIES" :key="p" :value="p">{{ p }}</option>
            </select>
          </div>
        </li>
      </ul>
    </section>

    <section class="options__section">
      <div class="options__heading-row">
        <h2 class="options__heading">Recipes</h2>
        <button v-if="customRecipes.length" type="button" class="options__link" @click="emit('resetRecipes')">
          Reset to defaults
        </button>
      </div>
      <label class="options__field">
        <span>Optimize for</span>
        <select :value="config.goal" @change="emit('update', { goal: ($event.target as HTMLSelectElement).value as Goal })">
          <option v-for="(label, goal) in GOAL_LABELS" :key="goal" :value="goal">{{ label }}</option>
        </select>
      </label>
      <button type="button" class="options__primary" @click="emit('optimize')">
        <Icon name="star" />
        Choose most efficient recipes
      </button>
      <p class="options__note">
        Picks from all {{ Object.values(game.recipes).filter((r) => r.alternate).length }} alternates. Change any step's
        recipe by clicking it in the tree.
      </p>
      <ul v-if="customRecipes.length" class="options__list">
        <li v-for="r in customRecipes" :key="r.item" class="options__list-row">
          <ItemIcon :id="r.item" :size="20" />
          <span class="options__list-text">
            {{ itemName(r.item) }}: <strong>{{ r.id === 'extract' ? 'Extract' : game.recipes[r.id]?.name }}</strong>
          </span>
          <button
            type="button"
            class="options__icon-btn"
            :aria-label="`Back to the default recipe for ${itemName(r.item)}`"
            title="Back to default"
            @click="revertRecipe(r.item)"
          >
            <Icon name="x" />
          </button>
        </li>
      </ul>
    </section>

    <section class="options__section">
      <h2 class="options__heading">Totals</h2>
      <dl class="options__totals">
        <div>
          <dt>Power</dt>
          <dd>{{ fmtPower(plan.power) }}</dd>
        </div>
        <div>
          <dt>Machines</dt>
          <dd>{{ plan.machines }}</dd>
        </div>
        <div v-if="plan.shards">
          <dt>Power shards</dt>
          <dd>{{ plan.shards }}</dd>
        </div>
      </dl>
      <ul class="options__list">
        <li v-for="b in plan.buildings" :key="b.building" class="options__list-row">
          <ItemIcon :id="b.building" :size="20" />
          <span class="options__list-text">{{ b.count }} × {{ buildingName(b.building) }}</span>
          <span class="options__list-meta">
            <template v-if="b.partial">{{ b.partial }} partly loaded · </template>{{ fmtPower(b.power) }}
          </span>
        </li>
      </ul>
      <template v-if="plan.byproducts.length">
        <h3 class="options__subheading">Byproducts</h3>
        <ul class="options__list">
          <li v-for="b in plan.byproducts" :key="b.item" class="options__list-row">
            <ItemIcon :id="b.item" :size="20" />
            <span class="options__list-text">{{ itemName(b.item) }}</span>
            <span class="options__list-meta">{{ fmtRate(b.rate) }} {{ unit(b.item) }}</span>
          </li>
        </ul>
      </template>
      <p v-if="usesNitrogenWells" class="options__note">
        Nitrogen comes from resource wells: add a Resource Well Pressurizer per well (150 MW, not included above).
      </p>
    </section>
  </div>
</template>

<style scoped>
.options {
  display: flex;
  flex-direction: column;
  font-size: 0.88rem;
}

.options__section {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 16px;
  border-bottom: 1px solid var(--color-border);
}

.options__heading {
  font-size: 0.75rem;
  font-weight: 600;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--color-text-secondary);
}

.options__subheading {
  margin-top: 4px;
  font-size: 0.8rem;
  font-weight: 600;
}

.options__heading-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.options__note {
  color: var(--color-text-secondary);
  font-size: 0.8rem;
  line-height: 1.45;
}

.options__output {
  display: flex;
  align-items: center;
  gap: 12px;
}

.options__output-name {
  font-weight: 600;
}

.options__output-rate {
  font-size: 1.25rem;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.options__switch {
  display: flex;
  align-items: center;
  gap: 10px;
  cursor: pointer;
}

.options__switch input {
  position: absolute;
  opacity: 0;
  pointer-events: none;
}

.options__switch-track {
  position: relative;
  flex: none;
  width: 36px;
  height: 20px;
  background: var(--color-surface-active);
  border: 1px solid var(--color-border);
  transition: background var(--transition-fast);
}

.options__switch-track::after {
  content: '';
  position: absolute;
  top: 2px;
  left: 2px;
  width: 14px;
  height: 14px;
  background: var(--color-text-secondary);
  transition: transform var(--transition-fast);
}

.options__switch input:checked + .options__switch-track {
  background: var(--color-accent);
  border-color: var(--color-accent);
}

.options__switch input:checked + .options__switch-track::after {
  background: var(--color-text-on-accent);
  transform: translateX(16px);
}

.options__switch input:focus-visible + .options__switch-track {
  outline: 2px solid var(--color-accent);
  outline-offset: 2px;
}

.options__clock {
  display: flex;
  align-items: center;
  gap: 10px;
}

.options__clock input[type='range'] {
  flex: 1;
  accent-color: var(--color-accent);
}

.options__clock-value {
  display: flex;
  align-items: center;
  gap: 4px;
}

.options__clock-value input {
  width: 72px;
}

.options input[type='number'],
.options select {
  height: 32px;
  padding: 0 8px;
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  color: var(--color-text-primary);
  font: inherit;
}

.options input[type='number']:focus,
.options select:focus {
  outline: none;
  border-color: var(--color-accent);
}

.options__field {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.options__field select {
  flex: 1;
  max-width: 200px;
}

.options__inputs {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.options__input {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px;
  background: var(--color-surface-hover);
  border-left: 3px solid transparent;
}

.options__input.is-bottleneck {
  border-left-color: var(--color-accent);
}

.options__input-head {
  display: flex;
  align-items: center;
  gap: 10px;
}

.options__input-name {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-width: 0;
  font-weight: 600;
}

.options__input-need {
  color: var(--color-text-secondary);
  font-size: 0.78rem;
  font-weight: 400;
}

.options__badge {
  padding: 1px 6px;
  background: var(--color-accent);
  color: var(--color-text-on-accent);
  font-size: 0.7rem;
  font-weight: 700;
}

.options__input-controls {
  display: flex;
  gap: 8px;
}

.options__available {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 1;
  color: var(--color-text-secondary);
  font-size: 0.8rem;
}

.options__available input {
  flex: 1;
  width: 0;
  min-width: 0;
}

.options__input-controls select {
  flex: none;
  width: 96px;
}

.options__primary {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  height: 36px;
  padding: 0 14px;
  border: 0;
  background: var(--color-accent);
  color: var(--color-text-on-accent);
  font: inherit;
  font-weight: 600;
  cursor: pointer;
}

.options__primary:hover {
  background: var(--color-accent-hover);
}

.options__primary :deep(svg) {
  width: 16px;
  height: 16px;
}

.options__link {
  padding: 0;
  border: 0;
  background: none;
  color: var(--color-accent);
  font: inherit;
  font-size: 0.8rem;
  cursor: pointer;
}

.options__link:hover {
  text-decoration: underline;
}

.options__list {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.options__list-row {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 28px;
}

.options__list-text {
  flex: 1;
  min-width: 0;
}

.options__list-meta {
  color: var(--color-text-secondary);
  font-size: 0.8rem;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.options__icon-btn {
  display: inline-flex;
  padding: 4px;
  border: 0;
  background: transparent;
  color: var(--color-text-secondary);
  cursor: pointer;
}

.options__icon-btn:hover {
  background: var(--color-surface-active);
  color: var(--color-text-primary);
}

.options__icon-btn :deep(svg) {
  width: 14px;
  height: 14px;
}

.options__totals {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 8px;
  margin: 0;
}

.options__totals div {
  padding: 8px;
  background: var(--color-surface-hover);
}

.options__totals dt {
  color: var(--color-text-secondary);
  font-size: 0.75rem;
}

.options__totals dd {
  margin: 0;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}
</style>
