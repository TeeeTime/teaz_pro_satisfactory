<script setup lang="ts">
import { computed } from 'vue'
import { Icon } from '@teeetime/teaz-pro-ui'
import ItemIcon from './ItemIcon.vue'
import { buildingName, game, itemName, unit, hasPurity } from '@/planner/gameData'
import { byproductHint, shardsFor, type PlanNode } from '@/planner/plan'
import { fmtClock, fmtPower, fmtRate } from '@/planner/format'

/*
 * One step of the line: an item, the recipe making it and the machines it
 * takes. Several machines are one box ("3 × Constructor"), with the partly
 * loaded machine listed on its own line. Row heights match layout.ts (ROW).
 */
const props = defineProps<{
  node: PlanNode
  purity?: string
  isRoot: boolean
}>()

const emit = defineEmits<{
  pickRecipe: [node: PlanNode, anchor: HTMLElement]
  pickClock: [node: PlanNode, anchor: HTMLElement]
}>()

/** The clock a full machine of this step runs at. */
const maxClock = computed(() => props.node.clock)

const recipe = computed(() => (props.node.recipe ? game.recipes[props.node.recipe] : undefined))
const multiple = computed(() => props.node.machineCount > 1)

const recipeLabel = computed(() => {
  const n = props.node
  if (n.kind === 'extract') {
    const count = n.nodes?.length ?? 0
    const where = count
      ? ` · ${count} node${count === 1 ? '' : 's'}`
      : hasPurity(n.item)
        ? ` · ${props.purity ?? 'normal'} node`
        : ''
    return `${buildingName(n.building!)}${where}`
  }
  if (n.kind === 'external') return 'External input'
  if (n.kind === 'byproduct') return 'Byproduct output'
  return recipe.value!.name
})

function clockNote(clock: number): string {
  if (Math.abs(clock - maxClock.value) < 1e-6) {
    if (clock > 100) return `${shardsFor(clock)} shard${shardsFor(clock) === 1 ? '' : 's'} each`
    return clock < 100 - 1e-6 ? 'underclocked' : 'full load'
  }
  if (clock < 100 - 1e-6) return 'underclocked'
  return `partly loaded · ${shardsFor(clock)} shard${shardsFor(clock) === 1 ? '' : 's'}`
}

function onPick(e: MouseEvent) {
  emit('pickRecipe', props.node, e.currentTarget as HTMLElement)
}

function onPickClock(e: MouseEvent) {
  emit('pickClock', props.node, e.currentTarget as HTMLElement)
}
</script>

<template>
  <article
    class="card"
    :class="{
      'card--group': multiple,
      'card--root': isRoot,
      'card--external': node.kind === 'external',
      'card--byproduct': node.kind === 'byproduct',
    }"
  >
    <header class="card__header">
      <ItemIcon :id="node.item" :size="36" />
      <div class="card__title">
        <span class="card__name">{{ itemName(node.item) }}</span>
        <span class="card__rate">{{ fmtRate(node.rate) }} {{ unit(node.item) }}</span>
      </div>
      <span v-if="node.machineCount" class="card__count" :title="`${node.machineCount} machines`">
        ×{{ node.machineCount }}
      </span>
    </header>

    <button
      v-if="node.kind === 'recipe' || node.kind === 'extract'"
      type="button"
      class="card__recipe"
      :title="`Change the recipe for ${itemName(node.item)}`"
      @click="onPick"
    >
      <ItemIcon :id="node.building!" :size="22" />
      <span class="card__recipe-name">{{ recipeLabel }}</span>
      <span v-if="recipe?.alternate" class="card__tag">ALT</span>
      <Icon name="chevron-down" class="card__chevron" />
    </button>
    <div v-else class="card__recipe card__recipe--static">
      <Icon :name="node.kind === 'byproduct' ? 'arrow-up' : 'external'" class="card__chevron" />
      <span class="card__recipe-name">{{ recipeLabel }}</span>
    </div>

    <ul class="card__lines">
      <li v-if="node.kind === 'external'" class="card__line card__line--muted">No recipe makes this; supply it.</li>
      <li
        v-for="(g, i) in node.machines"
        :key="i"
        class="card__line"
        :class="{ 'card__line--partial': Math.abs(g.clock - maxClock) > 1e-6 }"
      >
        <span>{{ g.count }} × {{ buildingName(node.building!) }}</span>
        <span class="card__clock">@ {{ fmtClock(g.clock) }}</span>
        <span class="card__note">{{ g.purity ? `${g.purity} · ` : '' }}{{ clockNote(g.clock) }}</span>
      </li>
      <li v-if="(node.sources ?? 0) > 1" class="card__line card__line--muted">
        <span>From {{ node.sources }} steps</span>
      </li>
      <li v-if="node.kind === 'byproduct'" class="card__line card__line--hint">
        <span>{{ byproductHint(node.item, node.rate) }}</span>
      </li>
      <li v-if="(node.consumers ?? 0) > 1" class="card__line card__line--muted">
        <span>Split to {{ node.consumers }} lines</span>
      </li>
      <li v-for="b in node.byproducts" :key="b.item" class="card__line card__line--muted">
        <ItemIcon :id="b.item" :size="16" />
        <span>+ {{ fmtRate(b.rate) }} {{ itemName(b.item) }} (byproduct)</span>
      </li>
      <li v-if="node.loopFallback" class="card__line card__line--warn">
        {{ game.recipes[node.loopFallback.chosen]?.name ?? 'Chosen recipe' }} would loop here
      </li>
      <li v-if="node.kind === 'recipe' || node.kind === 'extract'" class="card__line card__line--muted">
        <span>{{ fmtPower(node.power) }}</span>
        <span v-if="node.shards">· {{ node.shards }} power shard{{ node.shards === 1 ? '' : 's' }}</span>
        <button
          type="button"
          class="card__clock-btn"
          :class="{ 'is-override': node.clockOverride }"
          :title="
            node.clockOverride
              ? `This step runs at its own ${fmtClock(node.clock)}; click to change`
              : `Set a clock speed for just this step`
          "
          @click="onPickClock"
        >
          <Icon name="pencil" />
          {{ fmtClock(node.clock) }}
        </button>
      </li>
    </ul>
  </article>
</template>

<style scoped>
/* Heights here must match ROW in src/planner/layout.ts. */
.card {
  position: absolute;
  padding: 10px 12px;
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  box-shadow: 0 1px 3px var(--color-shadow);
  overflow: hidden;
  font-size: 0.82rem;
  line-height: 1.3;
}

/* Several machines of one step: a stacked box. */
.card--group {
  box-shadow:
    4px 4px 0 -1px var(--color-surface),
    4px 4px 0 0 var(--color-border),
    0 1px 3px var(--color-shadow);
  overflow: visible;
}

.card--root {
  border-color: var(--color-accent);
}

/* A byproduct output: like the final product, but something still to deal with. */
.card--byproduct {
  border-color: var(--color-content-orange);
}

.card__line--hint {
  color: var(--color-content-orange);
}

.card--external {
  border-style: dashed;
}

.card__header {
  display: flex;
  align-items: center;
  gap: 10px;
  height: 44px;
}

.card__title {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-width: 0;
}

.card__name {
  font-weight: 600;
  font-size: 0.92rem;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.card__rate {
  color: var(--color-text-secondary);
}

.card__count {
  padding: 2px 8px;
  background: var(--color-surface-active);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.card__recipe {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  height: 30px;
  margin: 2px 0;
  padding: 0 8px;
  background: var(--color-surface-hover);
  border: 1px solid transparent;
  border-radius: var(--radius-sm);
  color: var(--color-text-primary);
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.card__recipe:hover,
.card__recipe:focus-visible {
  border-color: var(--color-accent);
}

.card__recipe--static {
  cursor: default;
  color: var(--color-text-secondary);
}

.card__recipe-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.card__tag {
  padding: 0 5px;
  background: var(--color-accent);
  color: var(--color-text-on-accent);
  font-size: 0.68rem;
  font-weight: 700;
  letter-spacing: 0.04em;
}

.card__chevron {
  width: 14px;
  height: 14px;
  flex: none;
  color: var(--color-text-secondary);
}

.card__lines {
  margin: 0;
  padding: 0;
  list-style: none;
}

.card__line {
  display: flex;
  align-items: center;
  gap: 6px;
  height: 22px;
  white-space: nowrap;
  overflow: hidden;
}

.card__line > span:first-child {
  flex: none;
}

/* Byproduct names may be long: those shrink, machine lines don't. */
.card__line--muted > span:last-child {
  overflow: hidden;
  text-overflow: ellipsis;
}

.card__clock {
  font-variant-numeric: tabular-nums;
  font-weight: 600;
}

.card__note {
  margin-left: auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  color: var(--color-text-secondary);
  font-size: 0.75rem;
}

.card__line--partial .card__note {
  color: var(--color-content-orange);
  font-weight: 600;
}

.card__line--muted {
  color: var(--color-text-secondary);
}

.card__line--warn {
  color: var(--color-content-red);
}

/* Per-step clock speed: subtle until it's set, then accented. */
.card__clock-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex: none;
  height: 20px;
  margin-left: auto;
  padding: 0 6px;
  border: 1px solid transparent;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--color-text-secondary);
  font: inherit;
  font-size: 0.75rem;
  font-variant-numeric: tabular-nums;
  cursor: pointer;
}

.card__clock-btn:hover,
.card__clock-btn:focus-visible {
  border-color: var(--color-accent);
  color: var(--color-text-primary);
}

.card__clock-btn.is-override {
  background: var(--color-accent);
  color: var(--color-text-on-accent);
  font-weight: 600;
}

.card__clock-btn :deep(svg) {
  width: 11px;
  height: 11px;
}
</style>
