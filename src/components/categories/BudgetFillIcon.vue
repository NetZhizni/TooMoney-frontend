<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import MdiIcon from '../common/MdiIcon.vue'
import { withAlpha } from '../../utils/color'
import { prefersReducedMotion } from '../../utils/motion'

/**
 * A category icon whose circle fills from the BOTTOM up, like a liquid
 * gauge, to `pct` of the way to the top — used wherever a category's
 * spend-vs-budget progress shows next to its own numbers (CategoryTile.vue's
 * grid tiles, CategoryDetailModal.vue's budget section, BudgetDataView.vue's
 * rows), replacing an earlier conic-gradient ring design.
 *
 * The glyph is always white, same as the plain (no-budget) IconCircle, so a
 * grid of tiles reads consistently regardless of which ones happen to have a
 * budget set. The empty track is a fixed dark mix of the category's color
 * (not a transparency blend) so it stays dark enough for white to read on
 * top of it no matter the hue (a light color like yellow would otherwise
 * blend to a too-pale tint in light mode) or the theme's own background.
 *
 * The fill is a full-height layer slid down (transform, not height, so it
 * moves on the compositor), springing to each new level, and it pours in
 * from empty when the icon first shows. No endless wave: a page shows dozens
 * of these, and it should look calm.
 */
const props = withDefaults(
  defineProps<{
    icon: string
    color: string
    pct: number // 0..100
    over?: boolean
    size?: number
    /** Share (0..1) of the period gone by: a mark at the level spending would be at if it kept pace (see utils/budgetPace.ts). */
    pace?: number | null
  }>(),
  { size: 44, pace: null },
)

const trackBg = computed(() => `color-mix(in srgb, ${props.color} 40%, black)`)
const fillBg = computed(() => (props.over ? 'var(--expense)' : withAlpha(props.color, 0.9)))
const level = computed(() => Math.max(0, Math.min(100, props.pct)))
const iconSize = computed(() => Math.round(props.size * 0.46))

// Starts empty and gets its level two frames after mounting, so the
// transition has a first frame to run from; at once with reduced motion.
const poured = ref(prefersReducedMotion())
let raf: number | null = null
onMounted(() => {
  if (poured.value) return
  raf = requestAnimationFrame(() => {
    raf = requestAnimationFrame(() => {
      raf = null
      poured.value = true
    })
  })
})
onBeforeUnmount(() => {
  if (raf != null) cancelAnimationFrame(raf)
})

const levelStyle = computed(() => ({ '--level': `${poured.value ? level.value : 0}%`, background: fillBg.value }))
const paceStyle = computed(() => (props.pace == null ? null : { bottom: `${Math.max(0, Math.min(1, props.pace)) * 100}%` }))
</script>

<template>
  <div class="fill-icon" :style="{ width: `${size}px`, height: `${size}px`, background: trackBg }">
    <div class="fill-icon-level" :style="levelStyle" />
    <div v-if="paceStyle" class="fill-icon-pace" :style="paceStyle" />
    <MdiIcon :name="icon" :size="iconSize" color="var(--on-accent)" class="fill-icon-glyph" />
  </div>
</template>

<style lang="scss" scoped>
.fill-icon {
  position: relative;
  border-radius: 50%;
  overflow: hidden;
  flex-shrink: 0;
}

.fill-icon-level {
  position: absolute;
  inset: 0;
  transform: translateY(calc(100% - var(--level, 0%)));
  transition: transform var(--dur-emphasis) var(--ease-spring);
}

/* Where spending would be if it kept pace with the days gone by. */
.fill-icon-pace {
  position: absolute;
  left: 0;
  right: 0;
  height: 2px;
  background: var(--on-accent);
  opacity: 0.7;
  pointer-events: none;
}

.fill-icon-glyph {
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
}
</style>
