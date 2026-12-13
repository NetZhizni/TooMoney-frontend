<script setup lang="ts">
  import { t } from '../../i18n'

  const props = defineProps<{ modelValue: string }>()
  const emit = defineEmits<{ 'update:modelValue': [string] }>()

  // A designer palette (Tailwind CSS colors), laid out as a matrix: each
  // column is a hue, going once around the color wheel (red -> orange ->
  // amber -> lime -> green -> teal -> sky -> blue -> indigo -> purple ->
  // fuchsia -> pink), and each row a shade, from the lightest that still
  // carries the white glyph of IconCircle (400) down to 800.
  const HUES: string[][] = [
    ['#f87171', '#fb923c', '#fbbf24', '#a3e635', '#4ade80', '#2dd4bf', '#38bdf8', '#60a5fa', '#818cf8', '#c084fc', '#e879f9', '#f472b6'],
    ['#ef4444', '#f97316', '#f59e0b', '#84cc16', '#22c55e', '#14b8a6', '#0ea5e9', '#3b82f6', '#6366f1', '#a855f7', '#d946ef', '#ec4899'],
    ['#dc2626', '#ea580c', '#d97706', '#65a30d', '#16a34a', '#0d9488', '#0284c7', '#2563eb', '#4f46e5', '#9333ea', '#c026d3', '#db2777'],
    ['#b91c1c', '#c2410c', '#b45309', '#4d7c0f', '#15803d', '#0f766e', '#0369a1', '#1d4ed8', '#4338ca', '#7e22ce', '#a21caf', '#be185d'],
    ['#991b1b', '#9a3412', '#92400e', '#3f6212', '#166534', '#115e59', '#075985', '#1e40af', '#3730a3', '#6b21a8', '#86198f', '#9d174d'],
  ]

  // Hueless tones in one row under the matrix, warm to cool, each light to
  // dark: brown, grey, slate.
  const NEUTRALS = [
    '#a1887f', '#8d6e63', '#6d4c41', '#4e342e',
    '#a3a3a3', '#737373', '#525252', '#262626',
    '#94a3b8', '#64748b', '#475569', '#1e293b',
  ]

  const PALETTE = [HUES.flat(), NEUTRALS]

  function isSelected(c: string) {
    return c.toLowerCase() === props.modelValue?.toLowerCase()
  }
</script>

<template>
  <div class="picker">
    <label class="custom">
      <span>{{ t('common.customColor') }}</span>
      <input
        type="color"
        :value="modelValue"
        @input="emit('update:modelValue', ($event.target as HTMLInputElement).value)"
      />
    </label>
    <div class="swatches scrollbar-none">
      <div v-for="(group, i) in PALETTE" :key="i" class="swatch-grid">
        <button
          v-for="c in group"
          :key="c"
          type="button"
          class="swatch"
          :style="{ background: c }"
          :class="{ selected: isSelected(c) }"
          :aria-label="c"
          :aria-pressed="isSelected(c)"
          @click="emit('update:modelValue', c)"
        />
      </div>
    </div>
  </div>
</template>

<style lang="scss" scoped>
  .picker {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  /* The hue matrix, then the neutrals row a little apart. Fills what a
     fixed-height container leaves it (IconColorPickerModal's tab), scrolling
     if that is ever too short; elsewhere (the tag form) it takes its natural
     height. The padding leaves room for the selected swatch's ring. */
  .swatches {
    flex: 1 1 auto;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: 12px;
    @include overflow(y);
    padding: 4px;
  }

  /* Twelve columns at any width: the swatches shrink with the sheet, so the
     hues always line up as the palette's columns. */
  .swatch-grid {
    display: grid;
    grid-template-columns: repeat(12, 1fr);
    gap: 6px;
  }

  .swatch {
    width: 100%;
    aspect-ratio: 1;
    padding: 0;
    border: none;
    border-radius: 50%;
    cursor: pointer;
    @include transition(transform);

    @include hover {
      transform: scale(1.12);
    }
  }

  .swatch.selected {
    box-shadow: 0 0 0 2px var(--surface), 0 0 0 4px var(--text-primary);
  }

  .custom {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: var(--fs-caption);
    color: var(--text-secondary);
  }

  .custom input {
    min-width: 30px;
    width: 30px;
    max-width: 30px;
    min-height: 30px;
    height: 30px;
    max-height: 30px;
    border: none;
    background: none;
    padding: 0;
    cursor: pointer;
  }
</style>
