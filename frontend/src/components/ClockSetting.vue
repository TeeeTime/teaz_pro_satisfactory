<script setup lang="ts">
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
    <label class="clock__switch">
      <input type="checkbox" :checked="enabled" @change="emit('enabled', ($event.target as HTMLInputElement).checked)" />
      <span class="clock__track" aria-hidden="true" />
      <span class="clock__label">{{ label }}</span>
      <span class="clock__shards" :class="{ 'is-zero': !shards }">
        {{ shards }} shard{{ shards === 1 ? '' : 's' }}
      </span>
    </label>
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

.clock__switch {
  display: flex;
  align-items: center;
  gap: 10px;
  cursor: pointer;
}

.clock__switch input {
  position: absolute;
  opacity: 0;
  pointer-events: none;
}

.clock__track {
  position: relative;
  flex: none;
  width: 36px;
  height: 20px;
  background: var(--color-surface-active);
  border: 1px solid var(--color-border);
  transition: background var(--transition-fast);
}

.clock__track::after {
  content: '';
  position: absolute;
  top: 2px;
  left: 2px;
  width: 14px;
  height: 14px;
  background: var(--color-text-secondary);
  transition: transform var(--transition-fast);
}

.clock__switch input:checked + .clock__track {
  background: var(--color-accent);
  border-color: var(--color-accent);
}

.clock__switch input:checked + .clock__track::after {
  background: var(--color-text-on-accent);
  transform: translateX(16px);
}

.clock__switch input:focus-visible + .clock__track {
  outline: 2px solid var(--color-accent);
  outline-offset: 2px;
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

.clock__value input {
  width: 72px;
  height: 32px;
  padding: 0 8px;
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  color: var(--color-text-primary);
  font: inherit;
}

.clock__value input:focus {
  outline: none;
  border-color: var(--color-accent);
}

/* Inputs under 16px make iOS zoom the page on focus. */
@media (pointer: coarse) {
  .clock__value input {
    height: 40px;
    font-size: 16px;
  }
}
</style>
