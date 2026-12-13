<script setup lang="ts">
import { ref } from 'vue'
import { updateAvailable, applyUpdate } from '../../pwa/updateService'
import { t } from '../../i18n'

// "Пізніше" just hides the toast for this tab — updateAvailable itself stays
// true, and setupServiceWorker's interval keeps the SW waiting, so the app
// still updates on the next full reload even if the user never comes back.
const dismissed = ref(false)

const applying = ref(false)
async function onUpdateClick() {
  applying.value = true
  await applyUpdate()
}
</script>

<template>
  <Transition name="toast">
    <div v-if="updateAvailable && !dismissed" class="toast" role="status">
      <span class="toast-text">{{ t('common.updateAvailable') }}</span>
      <div class="toast-actions">
        <button class="btn btn-ghost" :disabled="applying" @click="dismissed = true">{{ t('common.later') }}</button>
        <button class="btn btn-primary" :disabled="applying" @click="onUpdateClick">
          {{ applying ? t('common.updating') : t('common.update') }}
        </button>
      </div>
    </div>
  </Transition>
</template>

<style lang="scss" scoped>
/* .toast / .toast-text / .toast-actions are global (styles/_content.scss);
   App.vue mounts this inside the bottom .toast-stack, which positions it. */
.toast-actions .btn {
  padding: 8px 14px;
  white-space: nowrap;
}

.toast-enter-active {
  @include transition((transform, opacity), var(--dur-base), var(--ease-spring));
}
.toast-leave-active {
  @include transition((transform, opacity), var(--dur-fast), var(--ease-exit));
}
/* .toast. in front: beats the stack's `.toast-stack .toast { transform: none }`. */
.toast.toast-enter-from,
.toast.toast-leave-to {
  opacity: 0;
  transform: translateY(12px);
}
</style>
