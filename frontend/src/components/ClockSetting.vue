<script setup lang="ts">
import { Switch } from '@teeetime/teaz-pro-ui'
import { MAX_CLOCK } from '@/planner/gameData'

/** One overclocking switch with its max-clock slider, and the power shards it costs. */
defineProps<{ label: string; enabled: boolean; maxClock: number; shards: number }>()
const emit = defineEmits<{ enabled: [on: boolean]; maxClock: [percent: number] }>()

function setClock(value: string) {
  const n = Math.round(Number(value) * 10000) / 10000
  if (Number.isFinite(n)) emit('maxClock', Math.min(MAX_CLOCK, Math.max(100, n)))
}
</script>

<template>
  <div class="clock">
    <Switch :model-value="enabled" @update:model-value="(on) => emit('enabled', on)">
      <span class="clock__label">{{ label }}</span>
      <span class="clock__shards" :class="{ 'is-zero': !shards }">
        {{ shards }} shard{{ shards === 1 ? '' : 's' }}
      </span>
    </Switch>
    <div v-if="enabled" class="clock__slider">
      <input
        type="range"
        min="100"
        :max="MAX_CLOCK"
        step="5"
        :value="maxClock"
        :aria-label="`${label}: max clock speed`"
        @input="setClock(($event.target as HTMLInputElement).value)"
      />
      <label class="clock__value">
        <input
          class="field"
          type="number"
          min="100"
          :max="MAX_CLOCK"
          step="any"
          :value="maxClock"
          :aria-label="`${label}: max clock speed in percent`"
          @change="setClock(($event.target as HTMLInputElement).value)"
        />
        %
      </label>
    </div>
  </div>
</template>

<style scoped>
.clock {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.clock__label {
  flex: 1;
  min-width: 0;
}

.clock__shards {
  flex: none;
  padding: 1px 6px;
  background: var(--color-surface-active);
  font-size: 0.75rem;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.clock__shards.is-zero {
  color: var(--color-text-secondary);
  font-weight: 400;
}

.clock__slider {
  display: flex;
  align-items: center;
  gap: 10px;
}

.clock__slider input[type='range'] {
  flex: 1;
  min-width: 0;
  accent-color: var(--color-accent);
}

.clock__value {
  display: flex;
  align-items: center;
  gap: 4px;
}

.clock__value .field {
  width: 76px;
}
</style>
