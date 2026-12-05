<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { Icon } from '@teeetime/teaz-pro-ui'
import ItemIcon from './ItemIcon.vue'
import {
  EXTRACT,
  buildingName,
  defaultRecipe,
  game,
  isResource,
  itemName,
  perMinute,
  recipesFor,
} from '@/planner/gameData'
import { fmtRate } from '@/planner/format'
import { usePopover } from '@/composables/usePopover'

/*
 * Popover listing every recipe for an item, standard and alternate, with
 * per-machine rates at 100%. The choice applies to every step making this
 * item in the line.
 */
const props = defineProps<{ item: string; current: string | null; anchor: HTMLElement }>()
const emit = defineEmits<{ select: [recipe: string]; close: [] }>()

const root = ref<HTMLElement>()

const options = computed(() => {
  const list = recipesFor(props.item)
  return isResource(props.item) ? [EXTRACT, ...list] : list
})

const { sheet, style } = usePopover(props.anchor, 380, 320)

function onOutside(e: PointerEvent) {
  if (!root.value?.contains(e.target as Node)) emit('close')
}
function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape') emit('close')
}
onMounted(() => {
  // Next tick, so the click that opened it doesn't close it.
  setTimeout(() => document.addEventListener('pointerdown', onOutside))
  document.addEventListener('keydown', onKey)
  root.value?.querySelector<HTMLElement>('.is-current, .picker__option')?.focus()
})
onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onOutside)
  document.removeEventListener('keydown', onKey)
})
</script>

<template>
  <div
    ref="root"
    class="picker"
    :class="{ 'picker--sheet': sheet }"
    :style="style"
    role="dialog"
    :aria-label="`Recipes for ${itemName(item)}`"
  >
    <header class="picker__head">
      <ItemIcon :id="item" :size="24" />
      <div>
        <div class="picker__title">Recipe for {{ itemName(item) }}</div>
        <div class="picker__hint">Applies to every {{ itemName(item) }} step in this line.</div>
      </div>
      <button type="button" class="picker__close" aria-label="Close" @click="emit('close')">
        <Icon name="x" />
      </button>
    </header>

    <ul class="picker__list">
      <li v-for="id in options" :key="id">
        <button
          type="button"
          class="picker__option"
          :class="{ 'is-current': id === current }"
          @click="emit('select', id)"
        >
          <template v-if="id === EXTRACT">
            <div class="picker__row">
              <span class="picker__name">Extract from a resource node</span>
              <span v-if="id === defaultRecipe(item)" class="picker__default">default</span>
              <Icon v-if="id === current" name="check" class="picker__check" />
            </div>
            <div class="picker__meta">Miner, extractor or resource well (set tier and purity in the options)</div>
          </template>
          <template v-else>
            <div class="picker__row">
              <span class="picker__name">{{ game.recipes[id]!.name }}</span>
              <span v-if="game.recipes[id]!.alternate" class="picker__tag">ALT</span>
              <span v-if="id === defaultRecipe(item)" class="picker__default">default</span>
              <Icon v-if="id === current" name="check" class="picker__check" />
            </div>
            <div class="picker__meta">
              <ItemIcon :id="game.recipes[id]!.building" :size="16" />
              {{ buildingName(game.recipes[id]!.building) }} · per machine at 100%
            </div>
            <div class="picker__flow">
              <span v-for="a in game.recipes[id]!.in" :key="a.item" class="picker__amount" :title="itemName(a.item)">
                <ItemIcon :id="a.item" :size="18" />{{ fmtRate(perMinute(id, a.item, 'in')) }}
                <span class="picker__amount-name">{{ itemName(a.item) }}</span>
              </span>
              <span v-if="!game.recipes[id]!.in.length" class="picker__amount">nothing</span>
              <Icon name="chevron-right" class="picker__arrow" />
              <span
                v-for="a in game.recipes[id]!.out"
                :key="a.item"
                class="picker__amount"
                :class="{ 'is-target': a.item === item }"
                :title="itemName(a.item)"
              >
                <ItemIcon :id="a.item" :size="18" />{{ fmtRate(perMinute(id, a.item)) }}
                <span class="picker__amount-name">{{ itemName(a.item) }}</span>
              </span>
            </div>
          </template>
        </button>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.picker {
  position: fixed;
  z-index: 50;
  display: flex;
  flex-direction: column;
  max-width: calc(100vw - 16px);
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  box-shadow: 0 12px 32px var(--color-shadow-strong);
  font-size: 0.85rem;
}

/* Phones: a sheet along the bottom edge, full width, clear of the home indicator. */
.picker--sheet {
  left: 0;
  right: 0;
  bottom: 0;
  max-width: none;
  max-height: 75dvh;
  padding-bottom: env(safe-area-inset-bottom);
  border-width: 1px 0 0;
}

.picker__head {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 12px;
  border-bottom: 1px solid var(--color-border);
}

.picker__head > div {
  flex: 1;
  min-width: 0;
}

.picker__title {
  font-weight: 600;
}

.picker__hint {
  color: var(--color-text-secondary);
  font-size: 0.75rem;
}

.picker__close {
  display: inline-flex;
  padding: 6px;
  border: 0;
  background: transparent;
  color: var(--color-text-secondary);
  cursor: pointer;
}

.picker__close:hover {
  background: var(--color-surface-hover);
}

.picker__close :deep(svg) {
  width: 16px;
  height: 16px;
}

.picker__list {
  margin: 0;
  padding: 4px 0;
  list-style: none;
  overflow-y: auto;
}

.picker__option {
  display: flex;
  flex-direction: column;
  gap: 3px;
  width: 100%;
  padding: 8px 12px;
  border: 0;
  border-left: 3px solid transparent;
  background: transparent;
  color: var(--color-text-primary);
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.picker__option:hover,
.picker__option:focus-visible {
  background: var(--color-surface-hover);
  outline: none;
}

.picker__option.is-current {
  border-left-color: var(--color-accent);
  background: var(--color-surface-active);
}

.picker__row {
  display: flex;
  align-items: center;
  gap: 6px;
}

.picker__name {
  font-weight: 600;
}

.picker__tag {
  padding: 0 5px;
  background: var(--color-accent);
  color: var(--color-text-on-accent);
  font-size: 0.68rem;
  font-weight: 700;
}

.picker__default {
  color: var(--color-text-secondary);
  font-size: 0.75rem;
}

.picker__check {
  width: 16px;
  height: 16px;
  margin-left: auto;
  color: var(--color-accent);
}

.picker__meta {
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--color-text-secondary);
  font-size: 0.78rem;
}

.picker__flow {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 10px;
  font-variant-numeric: tabular-nums;
}

.picker__amount {
  display: inline-flex;
  align-items: center;
  gap: 3px;
}

.picker__amount.is-target {
  font-weight: 700;
}

/* The item names are tooltips with a mouse; touch has no hover, so show them. */
.picker__amount-name {
  display: none;
  color: var(--color-text-secondary);
  font-weight: 400;
}

@media (hover: none) {
  .picker__amount-name {
    display: inline;
  }
}

.picker__arrow {
  width: 14px;
  height: 14px;
  color: var(--color-text-secondary);
}
</style>
