<script setup lang="ts">
import { ref, watch } from 'vue'
import { Icon } from '@teeetime/teaz-pro-ui'
import { iconUrl, itemName, buildingName, game } from '@/planner/gameData'

/** In-game icon of an item or building (from public/icons), a box glyph if missing. */
const props = withDefaults(defineProps<{ id: string; size?: number }>(), { size: 24 })

const failed = ref(false)
watch(
  () => props.id,
  () => (failed.value = false),
)
const label = () => (game.items[props.id] ? itemName(props.id) : buildingName(props.id))
</script>

<template>
  <span class="item-icon" :style="{ width: `${size}px`, height: `${size}px` }">
    <img
      v-if="!failed"
      :src="iconUrl(id)"
      :alt="label()"
      :width="size"
      :height="size"
      loading="lazy"
      draggable="false"
      @error="failed = true"
    />
    <Icon v-else name="box" class="item-icon__fallback" />
  </span>
</template>

<style scoped>
.item-icon {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
}

.item-icon img {
  width: 100%;
  height: 100%;
  object-fit: contain;
}

.item-icon__fallback {
  width: 70%;
  height: 70%;
  color: var(--color-text-secondary);
}
</style>
