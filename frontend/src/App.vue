<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { ACCOUNT_URL, Icon, TopBar, avatarUrl, useTheme } from '@teeetime/teaz-pro-ui'
import type { TopBarMenuItem } from '@teeetime/teaz-pro-ui'
import { useAuth } from '@/auth'
import ItemSearch from '@/components/ItemSearch.vue'
import TreeCanvas from '@/components/TreeCanvas.vue'
import RecipePicker from '@/components/RecipePicker.vue'
import ClockPicker from '@/components/ClockPicker.vue'
import OptionsPanel from '@/components/OptionsPanel.vue'
import LibraryPanel from '@/components/LibraryPanel.vue'
import ItemIcon from '@/components/ItemIcon.vue'
import { defaultRecipe, game, itemName } from '@/planner/gameData'
import { buildPlan, extractMaxClockOf, maxClockOf, newConfig, normalizeConfig, type PlanConfig, type PlanNode } from '@/planner/plan'
import { optimizeRecipes } from '@/planner/optimize'
import type { LineDetail } from '@/planner/library'

// Applies the persisted/system theme to <html data-theme> on first render.
useTheme()

const auth = useAuth()

function onMenuSelect(item: TopBarMenuItem) {
  if (item.label === 'Sign out') auth.logout()
  else if (item.label === 'Account') window.location.href = ACCOUNT_URL
}

// --- planner state
const STORAGE_KEY = 'satisfactory.session'

const config = ref<PlanConfig | null>(null)
const current = ref<{ id: string; name: string } | null>(null)
/** The loaded/saved line's config as JSON, to tell unsaved changes. */
const savedSnapshot = ref<string | null>(null)
/** Changing it re-fits the tree into view (new item, loaded line). */
const fitKey = ref(0)

const plan = computed(() => (config.value && game.items[config.value.item] ? buildPlan(config.value) : null))
const dirty = computed(() => !!current.value && JSON.stringify(config.value) !== savedSnapshot.value)

// Restore the last session in this browser (a convenience; the library is the real storage).
try {
  const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null')
  if (stored?.config?.item && game.items[stored.config.item]) {
    config.value = normalizeConfig(stored.config)
    current.value = stored.current ?? null
    savedSnapshot.value = stored.savedSnapshot ?? null
  }
} catch {
  // Storage unavailable or corrupt: start empty.
}
watch(
  [config, current, savedSnapshot],
  () => {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ config: config.value, current: current.value, savedSnapshot: savedSnapshot.value }),
      )
    } catch {
      // Private mode etc.: nothing to remember then.
    }
  },
  { deep: true },
)

function selectItem(item: string) {
  config.value = newConfig(item, config.value ?? undefined)
  current.value = null
  savedSnapshot.value = null
  fitKey.value++
  if (narrow.value) leftOpen.value = false
}

function update(patch: Partial<PlanConfig>) {
  if (config.value) config.value = { ...config.value, ...patch }
}

function optimize() {
  if (config.value) update({ recipes: optimizeRecipes(config.value) })
}

function resetRecipes() {
  update({ recipes: {} })
}

// --- recipe picker
const picking = ref<{ node: PlanNode; anchor: HTMLElement } | null>(null)

function chooseRecipe(recipe: string) {
  if (!config.value || !picking.value) return
  const item = picking.value.node.item
  const recipes = { ...config.value.recipes }
  if (recipe === defaultRecipe(item)) delete recipes[item]
  else recipes[item] = recipe
  update({ recipes })
  picking.value = null
}

// --- per-step clock speed
const clocking = ref<{ node: PlanNode; anchor: HTMLElement } | null>(null)

/** `null` puts the step back on the line's clock. */
function chooseClock(clock: number | null) {
  if (!config.value || !clocking.value) return
  const clocks = { ...config.value.clocks }
  if (clock === null) delete clocks[clocking.value.node.clockKey]
  else clocks[clocking.value.node.clockKey] = clock
  update({ clocks })
  clocking.value = null
}

// --- library
function onLoad(line: LineDetail) {
  config.value = normalizeConfig(line.config)
  current.value = { id: line.id, name: line.name }
  savedSnapshot.value = JSON.stringify(config.value)
  fitKey.value++
  if (narrow.value) leftOpen.value = false
}

function onSaved(line: LineDetail) {
  current.value = { id: line.id, name: line.name }
  savedSnapshot.value = JSON.stringify(config.value)
}

function onDeleted(id: string) {
  if (current.value?.id === id) {
    current.value = null
    savedSnapshot.value = null
  }
}

function onNew() {
  config.value = null
  current.value = null
  savedSnapshot.value = null
}

// --- panels: side by side when there's room, overlays on narrow screens (see CSS)
const main = ref<HTMLElement>()
const NARROW = 1000
const narrow = ref(false)
const leftOpen = ref(true)
const rightOpen = ref(true)

onMounted(() => {
  const observer = new ResizeObserver(([entry]) => {
    const isNarrow = entry!.contentRect.width < NARROW
    // Close the overlays when becoming narrow; reopen the side panels when there's room again.
    if (isNarrow !== narrow.value) {
      leftOpen.value = !isNarrow
      rightOpen.value = !isNarrow
    }
    narrow.value = isNarrow
  })
  observer.observe(main.value!)
  narrow.value = main.value!.clientWidth < NARROW
  if (narrow.value) {
    leftOpen.value = false
    rightOpen.value = false
  }
})

function toggle(side: 'left' | 'right') {
  if (side === 'left') {
    leftOpen.value = !leftOpen.value
    if (narrow.value && leftOpen.value) rightOpen.value = false
  } else {
    rightOpen.value = !rightOpen.value
    if (narrow.value && rightOpen.value) leftOpen.value = false
  }
}

/** Narrow only: the panels are overlays there, side by side they stay. */
function closeOverlays() {
  if (!narrow.value) return
  leftOpen.value = false
  rightOpen.value = false
}

const EXAMPLES = ['Desc_ModularFrame_C', 'Desc_Computer_C', 'Desc_MotorLightweight_C', 'Desc_ModularFrameHeavy_C']
</script>

<template>
  <div class="app">
    <TopBar
      app-name="Satisfactory"
      home-url="https://portal.teaz.pro"
      :user-name="auth.user.value?.name"
      :avatar-url="avatarUrl(auth.user.value?.id, 64)"
      @select="onMenuSelect"
    />

    <main
      ref="main"
      class="planner"
      @keydown.esc="closeOverlays"
      :class="{ 'is-left-open': leftOpen, 'is-right-open': rightOpen && !!plan, 'is-narrow': narrow }"
    >
      <aside id="library-panel" class="planner__panel planner__panel--left" aria-label="Saved lines">
        <div v-if="narrow" class="planner__panel-head">
          <span>Saved lines</span>
          <button type="button" class="planner__close" aria-label="Close saved lines" @click="leftOpen = false">
            <Icon name="x" />
          </button>
        </div>
        <LibraryPanel
          :config="config"
          :current="current"
          :dirty="dirty"
          @load="onLoad"
          @saved="onSaved"
          @deleted="onDeleted"
          @new="onNew"
        />
      </aside>

      <section class="planner__center">
        <div class="planner__toolbar">
          <button
            type="button"
            class="planner__toggle"
            :class="{ 'is-active': leftOpen }"
            :aria-expanded="leftOpen"
            aria-controls="library-panel"
            title="Saved lines"
            @click="toggle('left')"
          >
            <Icon name="folder-open" />
          </button>
          <ItemSearch @select="selectItem" />
          <button
            v-if="plan"
            type="button"
            class="planner__toggle planner__toggle--right"
            :class="{ 'is-active': rightOpen }"
            :aria-expanded="rightOpen"
            aria-controls="options-panel"
            title="Options"
            @click="toggle('right')"
          >
            <Icon name="gear" />
          </button>
        </div>

        <div class="planner__canvas">
          <TreeCanvas
            v-if="plan && config"
            :root="plan.root"
            :extraction="plan.extraction"
            :byproducts="plan.byproductOutputs"
            :purity="config.purity"
            :fit-key="`${fitKey}`"
            @pick-recipe="(node, anchor) => (picking = { node, anchor })"
            @pick-clock="(node, anchor) => (clocking = { node, anchor })"
          />
          <div v-else class="planner__empty">
            <h1 class="planner__empty-title">Plan a production line</h1>
            <p>
              Search an item above. You get every machine from the miners to one fully loaded final machine, and can
              set the output rate and switch recipes, clock speeds and input limits.
            </p>
            <div class="planner__examples">
              <button v-for="id in EXAMPLES" :key="id" type="button" class="planner__example" @click="selectItem(id)">
                <ItemIcon :id="id" :size="28" />
                {{ itemName(id) }}
              </button>
            </div>
          </div>
        </div>
      </section>

      <aside v-if="plan && config" id="options-panel" class="planner__panel planner__panel--right" aria-label="Options">
        <div v-if="narrow" class="planner__panel-head">
          <span>Options</span>
          <button type="button" class="planner__close" aria-label="Close options" @click="rightOpen = false">
            <Icon name="x" />
          </button>
        </div>
        <OptionsPanel :config="config" :plan="plan" @update="update" @optimize="optimize" @reset-recipes="resetRecipes" />
      </aside>

      <div
        v-if="narrow && (leftOpen || (rightOpen && plan))"
        class="planner__scrim"
        @click="closeOverlays"
      />
    </main>

    <RecipePicker
      v-if="picking && config"
      :key="picking.node.key"
      :item="picking.node.item"
      :current="config.recipes[picking.node.item] ?? defaultRecipe(picking.node.item)"
      :anchor="picking.anchor"
      @select="chooseRecipe"
      @close="picking = null"
    />

    <ClockPicker
      v-if="clocking && config"
      :key="clocking.node.clockKey"
      :node="clocking.node"
      :line-clock="clocking.node.kind === 'extract' ? extractMaxClockOf(config) : maxClockOf(config)"
      :anchor="clocking.anchor"
      @select="chooseClock"
      @close="clocking = null"
    />
  </div>
</template>

<style scoped>
.app {
  display: flex;
  flex-direction: column;
  height: 100vh;
  height: 100dvh;
  overflow: hidden;
}

.planner {
  position: relative;
  flex: 1;
  min-height: 0;
  display: flex;
  container-type: inline-size;
}

.planner__panel {
  flex: none;
  overflow-x: hidden;
  overflow-y: auto;
  background: var(--color-surface);
  display: none;
}

.planner__panel--left {
  width: 280px;
  border-right: 1px solid var(--color-border);
}

.planner__panel--right {
  width: 340px;
  border-left: 1px solid var(--color-border);
}

.is-left-open .planner__panel--left,
.is-right-open .planner__panel--right {
  display: block;
}

/* Narrow: the panels float over the canvas instead of squeezing it. They cover
   their own toggle in the toolbar, so they bring their own close button. */
.is-narrow .planner__panel {
  position: absolute;
  z-index: 20;
  top: 0;
  bottom: 0;
  max-width: calc(100% - 48px);
  box-shadow: 0 8px 32px var(--color-shadow-strong);
}

.planner__panel-head {
  position: sticky;
  z-index: 1;
  top: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: 49px;
  padding: 0 4px 0 16px;
  border-bottom: 1px solid var(--color-border);
  background: var(--color-surface);
  font-weight: 600;
}

.planner__close {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  border: 0;
  background: transparent;
  color: var(--color-text-secondary);
  cursor: pointer;
}

.planner__close:hover {
  background: var(--color-surface-hover);
  color: var(--color-text-primary);
}

.planner__close :deep(svg) {
  width: 18px;
  height: 18px;
}

.is-narrow .planner__panel--left {
  left: 0;
}

.is-narrow .planner__panel--right {
  right: 0;
}

.planner__scrim {
  position: absolute;
  inset: 0;
  z-index: 10;
  background: var(--color-shadow-strong);
}

.planner__center {
  position: relative;
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
}

.planner__toolbar {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 12px;
  border-bottom: 1px solid var(--color-border);
  background: var(--color-surface);
}

.planner__toggle {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 40px;
  height: 40px;
  border: 1px solid var(--color-border);
  background: var(--color-surface);
  color: var(--color-text-secondary);
  cursor: pointer;
}

.planner__toggle:hover {
  background: var(--color-surface-hover);
}

.planner__toggle.is-active {
  color: var(--color-accent);
  border-color: var(--color-accent);
}

.planner__toggle :deep(svg) {
  width: 18px;
  height: 18px;
}

.planner__toggle--right {
  margin-left: auto;
}

.planner__canvas {
  position: relative;
  flex: 1;
  min-height: 0;
}

.planner__empty {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 12px;
  max-width: 560px;
  margin: 0 auto;
  padding: 48px 16px;
  color: var(--color-text-secondary);
}

.planner__empty-title {
  font-size: 1.4rem;
  font-weight: 700;
  color: var(--color-text-primary);
}

.planner__examples {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.planner__example {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  height: 40px;
  padding: 0 12px 0 6px;
  border: 1px solid var(--color-border);
  background: var(--color-surface);
  color: var(--color-text-primary);
  font: inherit;
  cursor: pointer;
}

.planner__example:hover {
  border-color: var(--color-accent);
}

@container (max-width: 480px) {
  .planner__toolbar {
    padding: 8px;
    gap: 6px;
  }
}
</style>
