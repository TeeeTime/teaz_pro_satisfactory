<script setup lang="ts">
import { computed, ref } from 'vue'
import { Icon } from '@teeetime/teaz-pro-ui'
import ItemIcon from './ItemIcon.vue'
import { game, isResource, itemName, plannableItems, recipesFor } from '@/planner/gameData'

const emit = defineEmits<{ select: [item: string] }>()

const query = ref('')
const open = ref(false)
const active = ref(0)
const input = ref<HTMLInputElement>()

const MAX_RESULTS = 40

const results = computed(() => {
  const q = query.value.trim().toLowerCase()
  if (!q) return []
  const starts: string[] = []
  const contains: string[] = []
  for (const id of plannableItems) {
    const name = itemName(id).toLowerCase()
    if (name.startsWith(q)) starts.push(id)
    else if (name.includes(q)) contains.push(id)
  }
  return [...starts, ...contains].slice(0, MAX_RESULTS)
})

function describe(id: string): string {
  if (isResource(id)) return 'Raw resource'
  const n = recipesFor(id).length
  const alts = recipesFor(id).filter((r) => game.recipes[r]!.alternate).length
  return `${n} recipe${n === 1 ? '' : 's'}${alts ? `, ${alts} alternate${alts === 1 ? '' : 's'}` : ''}`
}

function choose(id: string) {
  emit('select', id)
  query.value = ''
  open.value = false
  input.value?.blur()
}

function onKey(e: KeyboardEvent) {
  if (e.key === 'ArrowDown') {
    active.value = Math.min(active.value + 1, results.value.length - 1)
    e.preventDefault()
  } else if (e.key === 'ArrowUp') {
    active.value = Math.max(active.value - 1, 0)
    e.preventDefault()
  } else if (e.key === 'Enter' && results.value[active.value]) {
    choose(results.value[active.value]!)
  } else if (e.key === 'Escape') {
    open.value = false
    input.value?.blur()
  }
}
</script>

<template>
  <div class="search" @focusout="open = false">
    <label class="search__field">
      <Icon name="search" class="search__icon" />
      <input
        ref="input"
        v-model="query"
        class="search__input"
        type="search"
        placeholder="Search an item, e.g. Modular Frame"
        aria-label="Search an item"
        autocomplete="off"
        role="combobox"
        :aria-expanded="open && results.length > 0"
        aria-controls="search-results"
        @focus="open = true"
        @input="
          open = true;
          active = 0
        "
        @keydown="onKey"
      />
    </label>
    <ul v-if="open && query.trim()" id="search-results" class="search__results" role="listbox">
      <li v-if="!results.length" class="search__empty">No item matches "{{ query.trim() }}".</li>
      <li
        v-for="(id, i) in results"
        :key="id"
        role="option"
        :aria-selected="i === active"
        class="search__result"
        :class="{ 'is-active': i === active }"
        @mousedown.prevent="choose(id)"
        @mousemove="active = i"
      >
        <ItemIcon :id="id" :size="28" />
        <span class="search__text">
          <span class="search__name">{{ itemName(id) }}</span>
          <span class="search__meta">{{ describe(id) }}</span>
        </span>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.search {
  position: relative;
  width: 100%;
  max-width: 520px;
}

.search__field {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 40px;
  padding: 0 12px;
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
}

.search__field:focus-within {
  border-color: var(--color-accent);
}

.search__icon {
  width: 18px;
  height: 18px;
  color: var(--color-text-secondary);
  flex: none;
}

.search__input {
  flex: 1;
  min-width: 0;
  height: 100%;
  border: 0;
  outline: 0;
  background: transparent;
  color: var(--color-text-primary);
  font: inherit;
}

.search__results {
  position: absolute;
  z-index: 30;
  top: calc(100% + 4px);
  left: 0;
  right: 0;
  max-height: min(420px, 60vh);
  overflow-y: auto;
  margin: 0;
  padding: 4px 0;
  list-style: none;
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  box-shadow: 0 8px 24px var(--color-shadow-strong);
}

.search__result {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 6px 12px;
  cursor: pointer;
}

.search__result.is-active {
  background: var(--color-surface-hover);
}

.search__text {
  display: flex;
  flex: 1;
  min-width: 0;
  align-items: baseline;
  gap: 10px;
}

.search__name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.search__meta,
.search__empty {
  color: var(--color-text-secondary);
  font-size: 0.8rem;
  white-space: nowrap;
}

.search__empty {
  padding: 8px 12px;
}

/* Narrow (the planner is the container): the note goes under the name instead of squeezing it. */
@container (max-width: 480px) {
  .search__text {
    flex-direction: column;
    align-items: stretch;
    gap: 0;
  }

  .search__result {
    padding: 8px 12px;
  }
}
</style>
