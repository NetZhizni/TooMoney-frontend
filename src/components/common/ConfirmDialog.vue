<script setup lang="ts">
import Modal from './Modal.vue'
import { t } from '../../i18n'

// `secondaryLabel` adds a second action next to the confirm one (see
// stores/popups.ts's choiceDialog); `hideConfirm` leaves only Cancel, for a
// dialog that just explains why nothing can be done. `busy`: the confirmed
// action is running — every button is disabled, so it can't be started
// twice (see stores/popups.ts's runConfirm). `error`: what it failed with.
const props = withDefaults(
  defineProps<{
    open: boolean
    title: string
    message: string
    confirmLabel?: string
    danger?: boolean
    secondaryLabel?: string
    hideConfirm?: boolean
    busy?: boolean
    error?: string
  }>(),
  { danger: false, hideConfirm: false, busy: false, error: '' },
)
const emit = defineEmits<{ confirm: []; secondary: []; close: [] }>()
</script>

<template>
  <Modal :open="open" :title="title" top @close="emit('close')">
    <p class="message">{{ message }}</p>
    <p v-if="error" class="field-error error" role="alert">{{ error }}</p>
    <div :class="['btn-row', 'actions', { stacked: secondaryLabel }]" :aria-busy="busy">
      <button class="btn btn-ghost" :disabled="busy" @click="emit('close')">{{ t('common.cancel') }}</button>
      <button v-if="secondaryLabel" class="btn btn-secondary" :disabled="busy" @click="emit('secondary')">{{ secondaryLabel }}</button>
      <button v-if="!hideConfirm" :class="['btn', danger ? 'btn-danger' : 'btn-primary']" :disabled="busy" @click="emit('confirm')">
        {{ props.confirmLabel ?? t('common.confirm') }}
      </button>
    </div>
  </Modal>
</template>

<style scoped>
.message {
  color: var(--text-secondary);
  font-size: var(--fs-body);
  line-height: 1.5;
  margin: 0 0 20px;
}
.error {
  margin: -8px 0 16px;
}
/* Global .btn-row: labels never wrap inside a pill. When Cancel and a long
   confirm label ("Очистити й підключити") don't fit on one line, the row
   wraps — `wrap-reverse` puts the main action on top and Cancel underneath,
   the same order as the stacked three-button variant below. */
.actions {
  flex-wrap: wrap-reverse;
}
/* Three buttons don't fit side by side on a phone — stack them, the main
   action on top and Cancel at the bottom (the reverse of the DOM order). */
.actions.stacked {
  flex-direction: column-reverse;
}
</style>
