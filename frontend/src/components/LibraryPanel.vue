<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { Icon } from '@teeetime/teaz-pro-ui'
import ItemIcon from './ItemIcon.vue'
import { game, itemName } from '@/planner/gameData'
import { createLine, deleteLine, getLine, listLines, updateLine, type LineDetail, type LineSummary } from '@/planner/library'
import type { PlanConfig } from '@/planner/plan'

/*
 * The user's own library of saved production lines: save the current line
 * (as new, or over the loaded one), load, rename via save, delete.
 */
const props = defineProps<{
  config: PlanConfig | null
  /** The saved line the planner currently shows, if any. */
  current: { id: string; name: string } | null
  dirty: boolean
}>()

const emit = defineEmits<{
  load: [line: LineDetail]
  saved: [line: LineDetail]
  deleted: [id: string]
  new: []
}>()

const lines = ref<LineSummary[]>([])
const loading = ref(true)
const busy = ref(false)
const error = ref('')
const name = ref('')
const confirmDelete = ref<string | null>(null)

const dateFmt = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' })

async function run<T>(fn: () => Promise<T>): Promise<T | undefined> {
  busy.value = true
  error.value = ''
  try {
    return await fn()
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Something went wrong.'
  } finally {
    busy.value = false
  }
}

async function refresh() {
  await run(async () => (lines.value = await listLines()))
  loading.value = false
}
onMounted(refresh)

// Suggest a name: the loaded line's, otherwise the item's.
watch(
  () => [props.current?.id, props.config?.item],
  () => {
    name.value = props.current?.name ?? (props.config ? itemName(props.config.item) : '')
  },
  { immediate: true },
)

const canSave = computed(() => !!props.config && name.value.trim().length > 0 && !busy.value)

async function save(asNew: boolean) {
  if (!canSave.value) return
  const saved = await run(() =>
    !asNew && props.current
      ? updateLine(props.current.id, name.value.trim(), props.config!)
      : createLine(name.value.trim(), props.config!),
  )
  if (saved) {
    emit('saved', saved)
    await refresh()
  }
}

async function load(id: string) {
  const line = await run(() => getLine(id))
  if (line) emit('load', line)
}

async function remove(id: string) {
  if (confirmDelete.value !== id) {
    confirmDelete.value = id
    return
  }
  confirmDelete.value = null
  await run(() => deleteLine(id))
  emit('deleted', id)
  await refresh()
}
</script>

<template>
  <div class="library">
    <section class="library__section">
      <div class="library__heading-row">
        <h2 class="library__heading">Current line</h2>
        <button v-if="config" type="button" class="library__link" @click="emit('new')">New</button>
      </div>
      <template v-if="config">
        <p v-if="current" class="library__status">
          Loaded <strong>{{ current.name }}</strong>
          <span v-if="dirty" class="library__dirty">· unsaved changes</span>
        </p>
        <label class="library__name">
          <span class="visually-hidden">Name</span>
          <input
            v-model="name"
            type="text"
            maxlength="200"
            placeholder="Name of the line"
            @keydown.enter="save(!current)"
          />
        </label>
        <div class="library__actions">
          <button type="button" class="library__btn library__btn--primary" :disabled="!canSave" @click="save(!current)">
            <Icon name="save" />
            {{ current ? 'Save' : 'Save line' }}
          </button>
          <button v-if="current" type="button" class="library__btn" :disabled="!canSave" @click="save(true)">
            <Icon name="copy" />
            Save as new
          </button>
        </div>
      </template>
      <p v-else class="library__note">Pick an item to plan, then save the line here.</p>
      <p v-if="error" class="library__error" role="alert">{{ error }}</p>
    </section>

    <section class="library__section library__section--grow">
      <h2 class="library__heading">My lines</h2>
      <p v-if="loading" class="library__note">Loading…</p>
      <p v-else-if="!lines.length" class="library__note">No saved lines yet.</p>
      <ul v-else class="library__list">
        <li v-for="l in lines" :key="l.id" class="library__item" :class="{ 'is-current': l.id === current?.id }">
          <button type="button" class="library__open" :title="`Load ${l.name}`" @click="load(l.id)">
            <ItemIcon :id="l.item" :size="28" />
            <span class="library__item-text">
              <span class="library__item-name">{{ l.name }}</span>
              <span class="library__item-meta">
                {{ game.items[l.item] ? itemName(l.item) : 'Unknown item' }} · {{ dateFmt.format(new Date(l.updatedAt)) }}
              </span>
            </span>
          </button>
          <button
            type="button"
            class="library__delete"
            :class="{ 'is-confirm': confirmDelete === l.id }"
            :aria-label="confirmDelete === l.id ? `Confirm deleting ${l.name}` : `Delete ${l.name}`"
            :title="confirmDelete === l.id ? 'Click again to delete' : 'Delete'"
            @click="remove(l.id)"
            @blur="confirmDelete = null"
          >
            <span v-if="confirmDelete === l.id">Delete?</span>
            <Icon v-else name="trash" />
          </button>
        </li>
      </ul>
    </section>

    <footer class="library__credits">
      Icons: <a href="https://satisfactory.wiki.gg" target="_blank" rel="noopener">Satisfactory Wiki</a>
      (<a href="https://creativecommons.org/licenses/by-nc-sa/4.0/" target="_blank" rel="noopener">CC BY-NC-SA 4.0</a>).
      Data: {{ game.source }}. Satisfactory is a trademark of Coffee Stain Studios; not affiliated.
    </footer>
  </div>
</template>

<style scoped>
.library {
  display: flex;
  flex-direction: column;
  min-height: 100%;
  font-size: 0.88rem;
}

.library__section {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 16px;
  border-bottom: 1px solid var(--color-border);
}

.library__section--grow {
  flex: 1;
  border-bottom: 0;
}

.library__heading {
  font-size: 0.75rem;
  font-weight: 600;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--color-text-secondary);
}

.library__heading-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.library__link {
  padding: 0;
  border: 0;
  background: none;
  color: var(--color-accent);
  font: inherit;
  font-size: 0.8rem;
  cursor: pointer;
}

.library__link:hover {
  text-decoration: underline;
}

.library__status {
  font-size: 0.82rem;
}

.library__dirty {
  color: var(--color-content-orange);
}

.library__note {
  color: var(--color-text-secondary);
  font-size: 0.82rem;
}

.library__error {
  color: var(--color-content-red);
  font-size: 0.82rem;
}

.library__name input {
  width: 100%;
  height: 34px;
  padding: 0 10px;
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  color: var(--color-text-primary);
  font: inherit;
}

.library__name input:focus {
  outline: none;
  border-color: var(--color-accent);
}

.library__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.library__btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 34px;
  padding: 0 12px;
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  color: var(--color-text-primary);
  font: inherit;
  cursor: pointer;
}

.library__btn:hover:not(:disabled) {
  background: var(--color-surface-hover);
}

.library__btn:disabled {
  opacity: 0.5;
  cursor: default;
}

.library__btn--primary {
  background: var(--color-accent);
  border-color: var(--color-accent);
  color: var(--color-text-on-accent);
  font-weight: 600;
}

.library__btn--primary:hover:not(:disabled) {
  background: var(--color-accent-hover);
}

.library__btn :deep(svg) {
  width: 15px;
  height: 15px;
}

.library__list {
  display: flex;
  flex-direction: column;
  margin: 0;
  padding: 0;
  list-style: none;
}

.library__item {
  display: flex;
  align-items: stretch;
  border-left: 3px solid transparent;
}

.library__item.is-current {
  border-left-color: var(--color-accent);
  background: var(--color-surface-active);
}

.library__open {
  display: flex;
  flex: 1;
  min-width: 0;
  align-items: center;
  gap: 10px;
  padding: 8px;
  border: 0;
  background: transparent;
  color: var(--color-text-primary);
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.library__open:hover,
.library__delete:hover {
  background: var(--color-surface-hover);
}

.library__item-text {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.library__item-name {
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.library__item-meta {
  color: var(--color-text-secondary);
  font-size: 0.75rem;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.library__delete {
  display: inline-flex;
  align-items: center;
  padding: 0 10px;
  border: 0;
  background: transparent;
  color: var(--color-text-secondary);
  font: inherit;
  font-size: 0.78rem;
  cursor: pointer;
}

.library__delete.is-confirm {
  color: var(--color-content-red);
  font-weight: 600;
}

.library__delete :deep(svg) {
  width: 15px;
  height: 15px;
}

.library__credits {
  padding: 12px 16px;
  border-top: 1px solid var(--color-border);
  color: var(--color-text-secondary);
  font-size: 0.72rem;
  line-height: 1.5;
}

.library__credits a {
  color: inherit;
}

.visually-hidden {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
}

/* Touch: inputs under 16px make iOS zoom the page on focus; bigger hit areas. */
@media (pointer: coarse) {
  .library__name input {
    height: 40px;
    font-size: 16px;
  }

  .library__btn {
    height: 40px;
  }

  .library__link {
    padding: 8px 0;
  }
}
</style>
