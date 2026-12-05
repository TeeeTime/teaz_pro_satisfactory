<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { Icon } from '@teeetime/teaz-pro-ui'
import ItemIcon from './ItemIcon.vue'
import { MAX_CLOCK, buildingName, itemName } from '@/planner/gameData'
import { MIN_STEP_CLOCK, clampStepClock, shardsFor, splitMachines, type PlanNode } from '@/planner/plan'
import { fmtClock } from '@/planner/format'
import { usePopover } from '@/composables/usePopover'

/*
 * Popover setting the clock speed of one step (one machine group), apart
 * from the line's. Previews the machines and shards it takes; the step's
 * output stays the same, only how many machines make it changes.
 */
const props = defineProps<{ node: PlanNode; lineClock: number; anchor: HTMLElement }>()
const emit = defineEmits<{ select: [clock: number | null]; close: [] }>()

const root = ref<HTMLElement>()
const draft = ref(props.node.clock)

/** One machine's output at 100%, from the current split. */
const perMachine = computed(() => {
  const at100 = props.node.machines.reduce((s, g) => s + (g.count * g.clock) / 100, 0)
  return at100 > 0 ? props.node.rate / at100 : 0
})

const preview = computed(() => {
  const groups = splitMachines(props.node.rate, perMachine.value, clampStepClock(draft.value))
  return {
    groups,
    count: groups.reduce((s, g) => s + g.count, 0),
    shards: groups.reduce((s, g) => s + g.count * shardsFor(g.clock), 0),
  }
})

function setDraft(value: string) {
  const n = Number(value.replace(',', '.'))
  if (Number.isFinite(n) && n > 0) draft.value = clampStepClock(n)
}

function apply() {
  const clock = clampStepClock(draft.value)
  emit('select', Math.abs(clock - props.lineClock) < 1e-9 ? null : clock)
}

const { sheet, style } = usePopover(props.anchor, 320, 260)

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
  // Ready to type with a keyboard; on touch that would pop up the on-screen keyboard over the slider.
  if (!matchMedia('(pointer: coarse)').matches) root.value?.querySelector<HTMLInputElement>('input[type="number"]')?.select()
})
onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onOutside)
  document.removeEventListener('keydown', onKey)
})
</script>

<template>
  <div
    ref="root"
    class="clockpick"
    :class="{ 'clockpick--sheet': sheet }"
    :style="style"
    role="dialog"
    :aria-label="`Clock speed for the ${itemName(node.item)} step`"
  >
    <header class="clockpick__head">
      <ItemIcon :id="node.building!" :size="24" />
      <div>
        <div class="clockpick__title">Clock speed: {{ itemName(node.item) }}</div>
        <div class="clockpick__hint">
          Only this {{ node.kind === 'extract' ? 'extraction group' : 'step' }}; the line runs at
          {{ fmtClock(lineClock) }}.
        </div>
      </div>
      <button type="button" class="clockpick__close" aria-label="Close" @click="emit('close')">
        <Icon name="x" />
      </button>
    </header>

    <form class="clockpick__body" @submit.prevent="apply">
      <div class="clockpick__slider">
        <input
          type="range"
          :min="MIN_STEP_CLOCK"
          :max="MAX_CLOCK"
          step="1"
          :value="draft"
          aria-label="Clock speed"
          @input="setDraft(($event.target as HTMLInputElement).value)"
        />
        <label class="clockpick__value">
          <input
            type="number"
            :min="MIN_STEP_CLOCK"
            :max="MAX_CLOCK"
            step="any"
            inputmode="decimal"
            :value="draft"
            aria-label="Clock speed in percent"
            @input="setDraft(($event.target as HTMLInputElement).value)"
          />
          %
        </label>
      </div>
      <div class="clockpick__presets">
        <button v-for="p in [50, 100, 150, 200, 250]" :key="p" type="button" @click="draft = p">{{ p }}%</button>
      </div>
      <p class="clockpick__preview">
        {{ preview.count }} × {{ buildingName(node.building!) }}
        <span class="clockpick__groups">
          (<span v-for="(g, i) in preview.groups" :key="i">{{ i ? ' + ' : '' }}{{ g.count }} @ {{ fmtClock(g.clock) }}</span>)
        </span>
        · {{ preview.shards }} shard{{ preview.shards === 1 ? '' : 's' }}
      </p>
      <div class="clockpick__actions">
        <button v-if="node.clockOverride" type="button" class="clockpick__link" @click="emit('select', null)">
          Use the line's {{ fmtClock(lineClock) }}
        </button>
        <button type="submit" class="clockpick__apply">Apply</button>
      </div>
    </form>
  </div>
</template>

<style scoped>
.clockpick {
  position: fixed;
  z-index: 50;
  max-width: calc(100vw - 16px);
  overflow-y: auto;
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  box-shadow: 0 12px 32px var(--color-shadow-strong);
  font-size: 0.85rem;
}

/* Phones: a sheet along the bottom edge, full width, clear of the home indicator. */
.clockpick--sheet {
  left: 0;
  right: 0;
  bottom: 0;
  max-width: none;
  padding-bottom: env(safe-area-inset-bottom);
  border-width: 1px 0 0;
}

.clockpick__head {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 12px;
  border-bottom: 1px solid var(--color-border);
}

.clockpick__head > div {
  flex: 1;
  min-width: 0;
}

.clockpick__title {
  font-weight: 600;
}

.clockpick__hint {
  color: var(--color-text-secondary);
  font-size: 0.75rem;
}

.clockpick__close {
  display: inline-flex;
  padding: 6px;
  border: 0;
  background: transparent;
  color: var(--color-text-secondary);
  cursor: pointer;
}

.clockpick__close:hover {
  background: var(--color-surface-hover);
}

.clockpick__close :deep(svg) {
  width: 16px;
  height: 16px;
}

.clockpick__body {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px;
}

.clockpick__slider {
  display: flex;
  align-items: center;
  gap: 10px;
}

.clockpick__slider input[type='range'] {
  flex: 1;
  min-width: 0;
  accent-color: var(--color-accent);
}

.clockpick__value {
  display: flex;
  align-items: center;
  gap: 4px;
}

.clockpick__value input {
  width: 76px;
  height: 32px;
  padding: 0 8px;
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  color: var(--color-text-primary);
  font: inherit;
}

.clockpick__value input:focus {
  outline: none;
  border-color: var(--color-accent);
}

.clockpick__presets {
  display: flex;
  gap: 4px;
}

.clockpick__presets button {
  flex: 1;
  height: 28px;
  border: 1px solid var(--color-border);
  background: var(--color-surface);
  color: var(--color-text-primary);
  font: inherit;
  font-size: 0.78rem;
  cursor: pointer;
}

.clockpick__presets button:hover {
  border-color: var(--color-accent);
}

.clockpick__preview {
  padding: 8px 10px;
  background: var(--color-surface-hover);
  font-variant-numeric: tabular-nums;
}

.clockpick__groups {
  color: var(--color-text-secondary);
}

.clockpick__actions {
  display: flex;
  align-items: center;
  gap: 10px;
}

.clockpick__link {
  padding: 0;
  border: 0;
  background: none;
  color: var(--color-accent);
  font: inherit;
  font-size: 0.8rem;
  cursor: pointer;
}

.clockpick__link:hover {
  text-decoration: underline;
}

.clockpick__apply {
  height: 32px;
  margin-left: auto;
  padding: 0 16px;
  border: 0;
  background: var(--color-accent);
  color: var(--color-text-on-accent);
  font: inherit;
  font-weight: 600;
  cursor: pointer;
}

.clockpick__apply:hover {
  background: var(--color-accent-hover);
}

/* Inputs under 16px make iOS zoom the page on focus. */
@media (pointer: coarse) {
  .clockpick__value input {
    font-size: 16px;
  }

  .clockpick__presets button {
    height: 40px;
  }

  .clockpick__apply {
    height: 44px;
  }
}
</style>
