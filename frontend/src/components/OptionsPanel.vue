<script setup lang="ts">
import { computed } from 'vue'
import { Icon, Switch } from '@teeetime/teaz-pro-ui'
import ItemIcon from './ItemIcon.vue'
import ClockSetting from './ClockSetting.vue'
import {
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
import {
  byproductHint,
  extractMaxClockOf,
  itemsInPlan,
  maxClockOf,
  nodeCapacity,
  type Goal,
  type Plan,
  type PlanConfig,
} from '@/planner/plan'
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

/** Empty or zero goes back to one fully loaded final machine. Typing a rate stops maximizing. */
function setTarget(value: string) {
  const n = Number(value.replace(',', '.'))
  emit('update', { target: value.trim() !== '' && Number.isFinite(n) && n > 0 ? n : undefined, maximize: false })
}

const hasLimits = computed(() => props.plan.leaves.some((l) => l.limit !== undefined))

/** How much of an input's available amount the line uses, in percent. */
const usedPercent = (rate: number, limit: number) => (limit > 0 ? Math.round((rate / limit) * 100) : 0)

function clearLimits() {
  emit('update', { limits: {} })
}

function setPurity(item: string, purity: Purity) {
  emit('update', { purity: { ...props.config.purity, [item]: purity } })
}

/** The listed nodes of a resource, in the order they were added. */
const nodeList = (item: string): Purity[] => props.config.nodes?.[item] ?? []

function setNodes(item: string, list: Purity[]) {
  const nodes = { ...(props.config.nodes ?? {}) }
  if (list.length) nodes[item] = list
  else delete nodes[item]
  emit('update', { nodes })
}

/** The first node takes the purity set so far; later ones copy the last node's. */
function addNode(item: string) {
  const list = nodeList(item)
  setNodes(item, [...list, list[list.length - 1] ?? props.config.purity[item] ?? 'normal'])
}

function setNodePurity(item: string, index: number, purity: Purity) {
  setNodes(item, nodeList(item).map((p, i) => (i === index ? purity : p)))
}

function removeNode(item: string, index: number) {
  setNodes(item, nodeList(item).filter((_, i) => i !== index))
}

/** How many of a resource's nodes the line puts an extractor on. */
function nodesUsed(item: string): number {
  const group = props.plan.extraction.find((g) => g.item === item)
  return group?.machines.reduce((s, g) => s + (g.purity ? g.count : 0), 0) ?? 0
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
      <h2 class="section-label">Output</h2>
      <div class="options__output">
        <ItemIcon :id="config.item" :size="40" />
        <div class="options__output-main">
          <div class="options__output-name">{{ itemName(config.item) }}</div>
          <label class="options__target">
            <input
              class="field"
              type="number"
              min="0"
              step="any"
              inputmode="decimal"
              :value="+plan.rate.toFixed(4)"
              :aria-label="`Wanted ${itemName(config.item)} per minute`"
              @change="setTarget(($event.target as HTMLInputElement).value)"
              @keydown.enter="($event.target as HTMLInputElement).blur()"
            />
            <span>{{ unit(config.item) }}</span>
          </label>
        </div>
      </div>
      <Switch :model-value="!!config.maximize" @update:model-value="(on) => emit('update', { maximize: on })">
        Maximize output from available inputs
      </Switch>
      <p class="options__note">
        <template v-if="plan.maximized && bottleneck">
          Maximized: as much as the available {{ itemName(bottleneck.item) }} ({{ fmtRate(bottleneck.limit!) }}
          {{ unit(bottleneck.item) }}) allows with the current recipes.
        </template>
        <template v-else-if="config.maximize">
          Enter what's available of at least one input under Input streams to maximize the output. Until then:
          one fully loaded final machine ({{ fmtRate(plan.baseRate) }} {{ unit(config.item) }}).
        </template>
        <template v-else-if="plan.target !== undefined && bottleneck">
          Wanted {{ fmtRate(plan.target) }} {{ unit(config.item) }}, but the available
          {{ itemName(bottleneck.item) }} ({{ fmtRate(bottleneck.limit!) }} {{ unit(bottleneck.item) }}) only allows
          this.
        </template>
        <template v-else-if="plan.target !== undefined">Set to {{ fmtRate(plan.target) }} {{ unit(config.item) }}.</template>
        <template v-else-if="bottleneck">
          Scaled to the available {{ itemName(bottleneck.item) }} ({{ fmtRate(bottleneck.limit!) }}
          {{ unit(bottleneck.item) }}).
        </template>
        <template v-else>
          Based on one fully loaded final machine ({{ fmtRate(plan.baseRate) }} {{ unit(config.item) }}). Type a rate
          to scale the line.
        </template>
        <button v-if="plan.target !== undefined" type="button" class="btn btn--link btn--small" @click="setTarget('')">
          Back to one machine
        </button>
        Final step:
        <span v-for="(g, i) in finalMachines" :key="i">{{ i ? ' + ' : '' }}{{ g.count }} @ {{ fmtClock(g.clock) }}</span>.
      </p>
      <template v-if="plan.byproducts.length">
        <h3 class="options__subheading">Byproduct outputs to take care of</h3>
        <ul class="options__list">
          <li v-for="b in plan.byproducts" :key="b.item" class="options__byproduct">
            <ItemIcon :id="b.item" :size="28" />
            <span class="options__list-text">
              <span class="options__byproduct-name">{{ itemName(b.item) }}</span>
              <span class="options__byproduct-hint">{{ byproductHint(b.item, b.rate) }}</span>
            </span>
            <span class="options__byproduct-rate">{{ fmtRate(b.rate) }} {{ unit(b.item) }}</span>
          </li>
        </ul>
      </template>
    </section>

    <section class="options__section">
      <h2 class="section-label">Clock speed</h2>
      <ClockSetting
        label="Production machines"
        :enabled="config.overclock"
        :max-clock="config.maxClock"
        :shards="plan.shardsProduction"
        @enabled="(on) => emit('update', { overclock: on })"
        @max-clock="(c) => emit('update', { maxClock: c })"
      />
      <ClockSetting
        label="Extractors (miners, pumps)"
        :enabled="config.extractOverclock"
        :max-clock="config.extractMaxClock"
        :shards="plan.shardsExtraction"
        @enabled="(on) => emit('update', { extractOverclock: on })"
        @max-clock="(c) => emit('update', { extractMaxClock: c })"
      />
      <p class="options__note">
        Production machines run at {{ fmtClock(maxClockOf(config)) }}, extractors at
        {{ fmtClock(extractMaxClockOf(config)) }}. A step that doesn't fill its last machine gets it underclocked, shown
        on that step. Each raw resource uses as few extractors as possible, split to every line that needs it. Click a
        step's clock in the tree to give just that step its own speed.
      </p>
      <p v-if="plan.clockOverrides" class="options__note options__heading-row">
        <span>{{ plan.clockOverrides }} step{{ plan.clockOverrides === 1 ? '' : 's' }} with their own clock speed</span>
        <button type="button" class="btn btn--link btn--small" @click="emit('update', { clocks: {} })">Reset</button>
      </p>
      <p class="options__shards">
        <strong>{{ plan.shards }}</strong> power shard{{ plan.shards === 1 ? '' : 's' }} needed in total
      </p>
    </section>

    <section class="options__section">
      <div class="options__heading-row">
        <h2 class="section-label">Input streams</h2>
        <button v-if="Object.keys(config.limits).length" type="button" class="btn btn--link btn--small" @click="clearLimits">
          Clear limits
        </button>
      </div>
      <label class="options__field">
        <span>Miners</span>
        <select
          class="field"
          :value="config.miner"
          @change="emit('update', { miner: ($event.target as HTMLSelectElement).value as MinerId })"
        >
          <option v-for="m in MINERS" :key="m" :value="m">{{ buildingName(m) }}</option>
        </select>
      </label>
      <p class="options__note">
        Enter what's available of an input, or list the resource nodes you extract from (one extractor each, purest
        first); the whole line and every other input scale to the tightest one.
        <template v-if="hasLimits && !config.maximize">
          <button type="button" class="btn btn--link btn--small" @click="emit('update', { maximize: true })">
            Maximize output from these
          </button>
        </template>
      </p>
      <ul class="options__inputs">
        <li v-for="leaf in plan.leaves" :key="leaf.item" class="options__input" :class="{ 'is-bottleneck': leaf.bottleneck }">
          <div class="options__input-head">
            <ItemIcon :id="leaf.item" :size="28" />
            <div class="options__input-name">
              <span>{{ itemName(leaf.item) }}</span>
              <span class="options__input-need">
                needs {{ fmtRate(leaf.rate) }} {{ unit(leaf.item) }}
                <template v-if="leaf.limit !== undefined"> · {{ usedPercent(leaf.rate, leaf.limit) }}% of available</template>
                <template v-if="leaf.kind === 'external'"> · supplied externally</template>
              </span>
            </div>
            <span v-if="leaf.bottleneck" class="options__badge">Bottleneck</span>
          </div>
          <template v-if="leaf.kind === 'extract' && nodeList(leaf.item).length">
            <ul class="options__nodes">
              <li v-for="(p, i) in nodeList(leaf.item)" :key="i" class="options__node">
                <span class="options__node-label">Node {{ i + 1 }}</span>
                <select
                  class="field"
                  :value="p"
                  :aria-label="`${itemName(leaf.item)} node ${i + 1} purity`"
                  @change="setNodePurity(leaf.item, i, ($event.target as HTMLSelectElement).value as Purity)"
                >
                  <option v-for="q in PURITIES" :key="q" :value="q">{{ q }}</option>
                </select>
                <span class="options__node-rate">
                  {{ fmtRate(nodeCapacity(leaf.item, p, config)) }} {{ unit(leaf.item) }}
                </span>
                <button
                  type="button"
                  class="btn btn--icon btn--ghost btn--small"
                  :aria-label="`Remove ${itemName(leaf.item)} node ${i + 1}`"
                  title="Remove node"
                  @click="removeNode(leaf.item, i)"
                >
                  <Icon name="x" />
                </button>
              </li>
            </ul>
            <div class="options__nodes-foot">
              <span>
                {{ fmtRate(leaf.limit ?? 0) }} {{ unit(leaf.item) }} available · {{ nodesUsed(leaf.item) }} of
                {{ nodeList(leaf.item).length }} node{{ nodeList(leaf.item).length === 1 ? '' : 's' }} used
              </span>
              <button type="button" class="btn btn--link btn--small" @click="addNode(leaf.item)">Add node</button>
            </div>
          </template>
          <div v-else class="options__input-controls">
            <label class="options__available">
              <span>Available</span>
              <input
                class="field"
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
              class="field"
              :value="config.purity[leaf.item] ?? 'normal'"
              :aria-label="`${itemName(leaf.item)} node purity`"
              @change="setPurity(leaf.item, ($event.target as HTMLSelectElement).value as Purity)"
            >
              <option v-for="p in PURITIES" :key="p" :value="p">{{ p }}</option>
            </select>
            <button
              v-if="leaf.kind === 'extract' && hasPurity(leaf.item)"
              type="button"
              class="btn btn--small"
              :title="`List the ${itemName(leaf.item)} nodes you extract from, each with its purity`"
              @click="addNode(leaf.item)"
            >
              Nodes
            </button>
          </div>
        </li>
      </ul>
    </section>

    <section class="options__section">
      <div class="options__heading-row">
        <h2 class="section-label">Recipes</h2>
        <button v-if="customRecipes.length" type="button" class="btn btn--link btn--small" @click="emit('resetRecipes')">
          Reset to defaults
        </button>
      </div>
      <label class="options__field">
        <span>Optimize for</span>
        <select class="field" :value="config.goal" @change="emit('update', { goal: ($event.target as HTMLSelectElement).value as Goal })">
          <option v-for="(label, goal) in GOAL_LABELS" :key="goal" :value="goal">{{ label }}</option>
        </select>
      </label>
      <button type="button" class="btn btn--primary" @click="emit('optimize')">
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
            class="btn btn--icon btn--ghost btn--small"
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
      <h2 class="section-label">Totals</h2>
      <dl class="options__totals">
        <div>
          <dt>Power</dt>
          <dd>{{ fmtPower(plan.power) }}</dd>
        </div>
        <div>
          <dt>Machines</dt>
          <dd>{{ plan.machines }}</dd>
        </div>
        <div>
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

.options__output-main {
  flex: 1;
  min-width: 0;
}

.options__target {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 4px;
  color: var(--color-text-secondary);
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

.options__nodes {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.options__node {
  display: flex;
  align-items: center;
  gap: 8px;
}

.options__node-label {
  flex: none;
  width: 52px;
  color: var(--color-text-secondary);
  font-size: 0.8rem;
}

.options__node select {
  flex: none;
  width: 96px;
}

.options__node-rate {
  flex: 1;
  min-width: 0;
  color: var(--color-text-secondary);
  font-size: 0.8rem;
  font-variant-numeric: tabular-nums;
  text-align: right;
  white-space: nowrap;
}

.options__nodes-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  color: var(--color-text-secondary);
  font-size: 0.78rem;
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

.options__shards {
  padding: 8px 10px;
  background: var(--color-surface-hover);
}

.options__byproduct {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 6px 8px;
  border-left: 3px solid var(--color-content-orange);
  background: var(--color-surface-hover);
}

.options__byproduct-name {
  display: block;
  font-weight: 600;
}

.options__byproduct-hint {
  display: block;
  color: var(--color-text-secondary);
  font-size: 0.75rem;
}

.options__byproduct-rate {
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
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

/* The wanted rate: bigger than a plain .field. */
.options .options__target input {
  width: 130px;
  font-size: 1.15rem;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

</style>
