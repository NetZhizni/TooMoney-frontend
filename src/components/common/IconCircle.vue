<script setup lang="ts">
import { computed } from 'vue'
import MdiIcon from './MdiIcon.vue'
import { withAlpha } from '../../utils/color'

const props = withDefaults(
  defineProps<{
    icon: string
    color: string
    size?: number
    muted?: boolean // greys out when the category/account has no activity yet
    square?: boolean // squared, rounded-corner shape (accounts) instead of the default circle (categories)
  }>(),
  { size: 56 },
)

// Muted follows the theme's --text-muted (it differs between light and dark);
// a colored circle always carries a white glyph (--on-accent).
const bg = computed(() => (props.muted ? 'color-mix(in srgb, var(--text-muted) 16%, transparent)' : withAlpha(props.color, 0.8)))
const iconColor = computed(() => (props.muted ? 'var(--text-muted)' : 'var(--on-accent)'))
const iconSize = computed(() => Math.round(props.size * 0.46))
</script>

<template>
  <div
    class="icon-circle"
    :class="{ square }"
    :style="{ width: `${size}px`, height: `${size}px`, background: bg }"
  >
    <MdiIcon :name="icon" :size="iconSize" :color="iconColor" />
  </div>
</template>

<style scoped>
.icon-circle {
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.icon-circle.square {
  border-radius: var(--radius-xs);
}
</style>
